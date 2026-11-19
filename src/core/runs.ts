/**
 * Owns everything known about Qoder sessions, threads, events and schedules: the wire shapes,
 * which sessions are setup checks, what counts as a run's end, how a run is tied to a cycle,
 * and which sessions are worth an event log.
 *
 * Wire objects come in as `unknown` and stop here. `Run`, `RunTrace` and `Schedule` go out.
 */

import { z } from "zod";
import type { MilestoneTimes } from "../contract/dashboard";
import { instantFromIso, sessionDateOf, type Instant, type TradingCalendar } from "../contract/time";
import type { AgentRole, AgentThread, BrokerOrder, CycleId, DecisionId, Run, RunId, RunKind, RunOutcome, UntrustedText } from "../contract/vocabulary";
import { readCashInfo, readOrderList, readPositionList, type BrokerObservation, type HeldPosition } from "./broker";
import { runKindOf, type TradingConfig } from "./config";
import type { Issue, Parsed } from "./issues";
import type { Journal, SetupCheckWindow } from "./journal";
import { itemsOf, parseJson } from "./wire";

/** The four Forward API collections, as mirrored. Structural, so `core/` does not import the mirror. */
export interface RawRuns {
  /** `GET /sessions` items. */
  readonly sessions: readonly unknown[];
  /** `GET /sessions/{id}/threads` items (or a `{ data }` body), by session id. */
  readonly threads: ReadonlyMap<string, unknown>;
  /** `GET /sessions/{id}/events` items in order, by session id. Coordinator thread plus thread lifecycle events. Present only where `detailNeeds` asked. */
  readonly events: ReadonlyMap<string, readonly unknown[]>;
  /** `GET /sessions/{id}/threads/{thread_id}/events` items in order, by session id then thread id. Present only for Executor threads. */
  readonly threadEvents: ReadonlyMap<string, ReadonlyMap<string, readonly unknown[]>>;
  /** `GET /schedules` items. */
  readonly schedules: readonly unknown[];
}

export interface Schedule {
  readonly name: string;
  readonly template: AgentRole;
  readonly kind: RunKind;
  readonly active: boolean;
  readonly timeoutSeconds: number;
  readonly lastRunAt: Instant | null;
  /** `trigger_policy.upcoming_runs_at`. Drives the heartbeat's "next due" and the sync cadence. */
  readonly upcomingRunsAt: readonly Instant[];
}

/** What one session's event log yields. */
export interface RunTrace {
  readonly runId: RunId;
  readonly reached: MilestoneTimes;
  /** Built from `sim_trade_cash_info`, `sim_trade_position_list` and `sim_trade_history_order_list` results, when the run made those calls. */
  readonly account: BrokerObservation | null;
  readonly toolErrors: number;
  readonly stopReason: UntrustedText | null;
}

/** A run that counts toward trading figures. Only `RunBook.trading` hands these out. */
export type TradingRun = Run & { readonly provenance: "trading" };

export interface RunBook {
  /** Start order. Setup checks included, marked by `provenance`. */
  readonly runs: readonly Run[];
  /** `runs` without setup checks. Every trading figure reads this one. */
  readonly trading: readonly TradingRun[];
  readonly traces: ReadonlyMap<RunId, RunTrace>;
  readonly schedules: readonly Schedule[];
}

const sessionSchema = z.object({
  id: z.string().min(1),
  source_type: z.string(),
  template: z.object({ name: z.string() }),
  status: z.string(),
  title: z.string().nullish(),
  stats: z.object({ active_seconds: z.number().nullish() }).nullish(),
  usage: z.object({ total_credits: z.number().nullish() }).nullish(),
  created_at: z.string(),
});

const threadSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(["coordinator", "child"]),
  status: z.string().nullish(),
  stats: z.object({ active_seconds: z.number().nullish() }).nullish(),
  usage: z.object({ total_credits: z.number().nullish() }).nullish(),
  created_at: z.string(),
  updated_at: z.string().nullish(),
});

const eventSchema = z.object({
  id: z.string(),
  type: z.string(),
  processed_at: z.string(),
  session_thread_id: z.string().nullish(),
  name: z.string().nullish(),
  mcp_tool_use_id: z.string().nullish(),
  is_error: z.boolean().nullish(),
  content: z.unknown().optional(),
  stop_reason: z.unknown().optional(),
});

const scheduleSchema = z.object({
  name: z.string(),
  status: z.string(),
  template_id: z.string().nullish(),
  execution: z.object({ timeout_ms: z.number().nullish() }).nullish(),
  trigger_policy: z.object({ upcoming_runs_at: z.array(z.string()).nullish(), last_run_at: z.string().nullish() }).nullish(),
  initial_events: z.array(z.object({ content: z.unknown().optional() })).nullish(),
});

const textContent = z.union([z.string(), z.array(z.object({ text: z.string() }))]);
const stopReasonSchema = z.object({ type: z.string() });

type SessionItem = z.infer<typeof sessionSchema>;
type ThreadItem = z.infer<typeof threadSchema>;
type EventItem = z.infer<typeof eventSchema> & { readonly at: Instant };

const KNOWN_EVENT_TYPES = new Set([
  "session.status_running",
  "session.status_idle",
  "session.status_terminated",
  "session.updated",
  "session.thread_created",
  "session.thread_status_running",
  "session.thread_status_idle",
  "session.usage",
  "user.message",
  "agent.message",
  "agent.thinking",
  "agent.tool_use",
  "agent.tool_result",
  "agent.mcp_tool_use",
  "agent.mcp_tool_result",
  "agent.thread_message_sent",
  "agent.thread_message_received",
  "span.model_request_start",
  "span.model_request_end",
]);

const ORDER_TOOL = "sim_trade_input_order";
const SETUP_TITLE = /^(check|diag)/i;
const SETTLED = new Set(["idle", "terminated"]);

function textOf(content: unknown): string | null {
  const parsed = textContent.safeParse(content);
  if (!parsed.success) return null;
  return typeof parsed.data === "string" ? parsed.data : parsed.data.map((part) => part.text).join("");
}

function parseItems<T>(body: unknown, schema: z.ZodType<T>): T[] {
  return itemsOf(body).flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

function parseEvents(items: readonly unknown[] | undefined): EventItem[] {
  return (items ?? []).flatMap((item) => {
    const parsed = eventSchema.safeParse(item);
    const at = parsed.success ? instantFromIso(parsed.data.processed_at) : null;
    return parsed.success && at !== null ? [{ ...parsed.data, at }] : [];
  });
}

function templateOf(item: SessionItem, config: TradingConfig): AgentRole | undefined {
  return config.agentNames[item.template.name];
}

function isSetupSession(item: SessionItem): boolean {
  return item.source_type === "api" && SETUP_TITLE.test(item.title ?? "");
}

function scheduleKind(title: string | null | undefined, config: TradingConfig, schedules: readonly Schedule[]): RunKind | null {
  if (title === null || title === undefined) return null;
  return schedules.find((schedule) => schedule.name === title)?.kind ?? config.schedules.find((schedule) => schedule.name === title)?.kind ?? null;
}

/** When the session's own record ends: the last event, else the last thread update, else start plus active seconds. Never `duration_seconds`. */
function endOf(item: SessionItem, start: Instant, threads: readonly ThreadItem[], events: readonly EventItem[]): Instant | null {
  if (!SETTLED.has(item.status)) return null;
  const candidates = [
    ...events.map((event) => event.at),
    ...threads.flatMap((thread) => {
      const updated = thread.updated_at === null || thread.updated_at === undefined ? null : instantFromIso(thread.updated_at);
      return updated === null ? [] : [updated];
    }),
  ];
  if (candidates.length > 0) return Math.max(...candidates) as Instant;
  return (start + (item.stats?.active_seconds ?? 0) * 1000) as Instant;
}

export function readSchedules(raw: readonly unknown[], config: TradingConfig): Parsed<readonly Schedule[]> {
  const roleByTemplateId = new Map<string, AgentRole>(Object.entries(config.qoder.templates).map(([role, id]) => [id, role as AgentRole]));
  const schedules: Schedule[] = [];
  for (const item of parseItems(raw, scheduleSchema)) {
    const pinned = config.schedules.find((schedule) => schedule.name === item.name);
    const template = (item.template_id === null || item.template_id === undefined ? undefined : roleByTemplateId.get(item.template_id)) ?? pinned?.template;
    if (template === undefined) continue;
    const message = item.initial_events?.map((event) => textOf(event.content) ?? "").join(" ") ?? null;
    schedules.push({
      name: item.name,
      template,
      kind: runKindOf(template, message),
      active: item.status === "active",
      timeoutSeconds: (item.execution?.timeout_ms ?? (pinned?.timeoutSeconds ?? 0) * 1000) / 1000,
      lastRunAt: item.trigger_policy?.last_run_at === null || item.trigger_policy?.last_run_at === undefined ? null : instantFromIso(item.trigger_policy.last_run_at),
      upcomingRunsAt: (item.trigger_policy?.upcoming_runs_at ?? []).flatMap((text) => {
        const at = instantFromIso(text);
        return at === null ? [] : [at];
      }),
    });
  }
  return { value: schedules.sort((a, b) => (a.name < b.name ? -1 : 1)), issues: [] };
}

export function readRuns(raw: RawRuns, context: { readonly config: TradingConfig; readonly journal: Journal }): Parsed<RunBook> {
  const { config, journal } = context;
  const calendar = config.calendar;
  const issues: Issue[] = [];
  const schedules = readSchedules(raw.schedules, config).value;
  const failureHalts = journal.trading.filter((entry) => entry.decision.action === "HALT" && entry.decision.halt === "failure");
  const runs: Run[] = [];
  const traces = new Map<RunId, RunTrace>();

  for (const rawItem of raw.sessions) {
    const parsed = sessionSchema.safeParse(rawItem);
    const startedAt = parsed.success ? instantFromIso(parsed.data.created_at) : null;
    if (!parsed.success || startedAt === null) {
      issues.push({ code: "runs.unreadable-session", where: parsed.success ? parsed.data.id : "sessions" });
      continue;
    }
    const item = parsed.data;
    const template = templateOf(item, config);
    if (template === undefined) {
      issues.push({ code: "runs.unknown-template", where: item.id });
      continue;
    }
    const id = item.id as RunId;
    const threads = parseItems(raw.threads.get(item.id), threadSchema);
    const events = parseEvents(raw.events.get(item.id));
    for (const event of events) {
      if (!KNOWN_EVENT_TYPES.has(event.type)) issues.push({ code: "runs.unknown-event-type", where: item.id });
    }
    const trigger = item.source_type === "schedule" ? "schedule" : "api";
    const firstMessage = textOf(events.find((event) => event.type === "user.message")?.content);
    const kind = (trigger === "schedule" ? scheduleKind(item.title, config, schedules) : null) ?? runKindOf(template, firstMessage);
    const endedAt = endOf(item, startedAt, threads, events);
    const agents = readAgents(threads, config);
    const roles = new Set<AgentRole>([template, ...agents.map((agent) => agent.agent)]);

    let trace: RunTrace | null = null;
    if (events.length > 0) {
      const traced = traceRun(id, events, raw.threadEvents.get(item.id), threads, config, calendar);
      issues.push(...traced.issues);
      trace = traced.value;
      traces.set(id, trace);
    }

    const cycleId = template === "orchestrator" ? linkCycle({ startedAt, endedAt, template }, journal) : null;
    if (template === "orchestrator" && cycleId === null && (kind === "entries" || kind === "spy_close")) {
      issues.push({ code: "runs.no-cycle-for-run", where: item.id });
    }

    runs.push({
      id,
      date: sessionDateOf(startedAt, calendar),
      startedAt,
      endedAt,
      kind,
      template,
      schedule: trigger === "schedule" ? (item.title ?? null) : null,
      trigger,
      provenance: isSetupSession(item) ? "setup-check" : "trading",
      title: { untrusted: item.title ?? "" },
      outcome: outcomeOf(item, startedAt, endedAt, roles, trace, failureHalts),
      activeSeconds: item.stats?.active_seconds ?? 0,
      credits: item.usage?.total_credits ?? 0,
      agents,
      cycleId,
    });
  }

  runs.sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1));
  return {
    value: { runs, trading: runs.filter((run): run is TradingRun => run.provenance === "trading"), traces, schedules },
    issues,
  };
}

function readAgents(threads: readonly ThreadItem[], config: TradingConfig): AgentThread[] {
  return threads.flatMap((thread) => {
    const agent = config.agentNames[thread.name];
    const startedAt = instantFromIso(thread.created_at);
    if (agent === undefined || startedAt === null) return [];
    const settled = thread.status !== null && thread.status !== undefined && SETTLED.has(thread.status);
    const updated = thread.updated_at === null || thread.updated_at === undefined ? null : instantFromIso(thread.updated_at);
    return [
      {
        agent,
        role: thread.role,
        startedAt,
        endedAt: settled ? updated : null,
        activeSeconds: thread.stats?.active_seconds ?? 0,
        credits: thread.usage?.total_credits ?? 0,
      },
    ];
  });
}

function outcomeOf(
  item: SessionItem,
  startedAt: Instant,
  endedAt: Instant | null,
  roles: ReadonlySet<AgentRole>,
  trace: RunTrace | null,
  failureHalts: Journal["trading"],
): RunOutcome {
  if (item.status === "terminated") return { kind: "terminated", stopReason: trace?.stopReason ?? null };
  if (endedAt === null) return { kind: "running" };
  const halts: DecisionId[] = failureHalts
    .filter(({ decision }) => decision.at >= startedAt && decision.at <= endedAt && roles.has(decision.agent))
    .map(({ decision }) => decision.id);
  return halts.length > 0 ? { kind: "halted", halts } : { kind: "ok" };
}

/**
 * The windows of setup-check sessions, read from the session list and threads alone. `openBooks`
 * calls this before the journal is read, so journal lines can inherit setup-check provenance,
 * and `readRuns` after it. Uses the same session rule as `readRuns` (api-triggered, title `check…` or `diag…`).
 * A window ends at the last thread update, else at start plus active seconds: `duration_seconds` keeps
 * growing on an idle session and would swallow a whole day.
 */
export function setupCheckWindows(raw: RawRuns, config: TradingConfig): readonly SetupCheckWindow[] {
  const windows: SetupCheckWindow[] = [];
  for (const rawItem of raw.sessions) {
    const parsed = sessionSchema.safeParse(rawItem);
    if (!parsed.success || !isSetupSession(parsed.data)) continue;
    const item = parsed.data;
    const from = instantFromIso(item.created_at);
    const template = templateOf(item, config);
    if (from === null || template === undefined) continue;
    const threads = parseItems(raw.threads.get(item.id), threadSchema);
    const updates = threads.flatMap((thread) => {
      const updated = thread.updated_at === null || thread.updated_at === undefined ? null : instantFromIso(thread.updated_at);
      return updated === null ? [] : [updated];
    });
    const to = (updates.length > 0 ? Math.max(...updates) : from + (item.stats?.active_seconds ?? 0) * 1000) as Instant;
    const agents = new Set<AgentRole>([template]);
    for (const thread of threads) {
      const agent = config.agentNames[thread.name];
      if (agent !== undefined) agents.add(agent);
    }
    windows.push({ from, to, agents: [...agents] });
  }
  return windows;
}

export interface DetailNeed {
  readonly threads: boolean;
  /** The coordinator's events. */
  readonly events: boolean;
  /** The Executor thread's own events, where the order call is. The mirror asks `executorThreadIds` which threads those are. */
  readonly threadEvents: boolean;
  /** Idle or terminated. Detail fetched for a settled session is final and is never fetched again. */
  readonly settled: boolean;
}

/**
 * Which sessions the mirror should fetch detail for. The mirror calls this with the raw session
 * list and knows nothing else about sessions.
 *
 *   threads       every session (agents, per-agent credits, setup-check windows)
 *   events        Orchestrator entry and SPY-close runs, and api-triggered Orchestrator runs (hop latency, cycle type)
 *                 the latest Watchdog sessions of each exchange date, all of them when two start together
 *                 (live account, the day's full order list)
 *                 every terminated session (the stop reason)
 *   threadEvents  the same Orchestrator runs (the Executor's order-sent instant)
 *
 * While the dashboard runs through a session, each new Watchdog run is the latest for five minutes
 * and gets mirrored. Logs already mirrored are kept and used.
 */
export function detailNeeds(sessions: readonly unknown[], config: TradingConfig): ReadonlyMap<string, DetailNeed> {
  const parsed = sessions.flatMap((item) => {
    const session = sessionSchema.safeParse(item);
    const at = session.success ? instantFromIso(session.data.created_at) : null;
    return session.success && at !== null ? [{ item: session.data, at, template: templateOf(session.data, config) }] : [];
  });
  const latestWatchdog = new Map<string, { ids: string[]; at: Instant }>();
  for (const { item, at, template } of parsed) {
    if (template !== "watchdog" || isSetupSession(item)) continue;
    const date = sessionDateOf(at, config.calendar);
    const current = latestWatchdog.get(date);
    if (current === undefined || at > current.at) latestWatchdog.set(date, { ids: [item.id], at });
    else if (at === current.at) current.ids.push(item.id);
  }
  const latestIds = new Set([...latestWatchdog.values()].flatMap(({ ids }) => ids));
  const needs = new Map<string, DetailNeed>();
  for (const { item, template } of parsed) {
    const kind = item.source_type === "schedule" ? scheduleKind(item.title, config, []) : null;
    const cycleRun = template === "orchestrator" && (kind === "entries" || kind === "spy_close" || item.source_type !== "schedule");
    needs.set(item.id, {
      threads: true,
      events: cycleRun || latestIds.has(item.id) || item.status === "terminated",
      threadEvents: cycleRun,
      settled: SETTLED.has(item.status),
    });
  }
  return needs;
}

/** The ids of a session's Executor threads, from its `/threads` body. The mirror fetches their events. */
export function executorThreadIds(threadsBody: unknown, config: TradingConfig): readonly string[] {
  return parseItems(threadsBody, threadSchema)
    .filter((thread) => thread.role === "child" && config.agentNames[thread.name] === "executor")
    .map((thread) => thread.id);
}

/**
 * A run's cycle is the cycle id that the Orchestrator and its children wrote in journal lines
 * between the run's start and end. Cycle ids are not on the cron grid (10:37, 11:26, 11:36 exist),
 * so the slot time is never used. No match gives null.
 */
export function linkCycle(run: Pick<Run, "startedAt" | "endedAt" | "template">, journal: Journal): CycleId | null {
  if (run.template !== "orchestrator") return null;
  const end = run.endedAt ?? Number.POSITIVE_INFINITY;
  const counts = new Map<CycleId, number>();
  for (const { decision } of journal.entries) {
    if (decision.cycleId === null || decision.at < run.startedAt || decision.at > end) continue;
    if (decision.agent === "watchdog" || decision.agent === "reporter") continue;
    counts.set(decision.cycleId, (counts.get(decision.cycleId) ?? 0) + 1);
  }
  let best: CycleId | null = null;
  let bestCount = 0;
  for (const [cycleId, count] of counts) {
    if (count > bestCount) {
      best = cycleId;
      bestCount = count;
    }
  }
  return best;
}

/**
 * milestones (coordinator stream unless noted):
 *   session-start        `session.status_running`
 *   <child>-start        `session.thread_created`, matched to the thread's name through `/threads`
 *   <child>-end          the first `session.thread_status_idle` for that thread after it started
 *   order-sent           the Executor thread's first `agent.mcp_tool_use` named `sim_trade_input_order`
 * account (a Watchdog session's coordinator stream):
 *   pair each `agent.mcp_tool_use` with its `agent.mcp_tool_result` by id, JSON.parse `content[].text`,
 *   hand the payload to `readCashInfo` / `readPositionList` / `readOrderList`. asOf is the cash result's `processed_at`.
 *   Order lists from every call are merged by order id, the later sighting winning, because an agent's
 *   call with a wrong time window returns an empty list that says nothing about the account.
 */
export function traceRun(
  runId: RunId,
  events: readonly EventItem[],
  threadEvents: ReadonlyMap<string, readonly unknown[]> | undefined,
  threads: readonly ThreadItem[],
  config: TradingConfig,
  calendar: TradingCalendar,
): Parsed<RunTrace> {
  const issues: Issue[] = [];
  const threadRole = new Map<string, AgentRole>();
  for (const thread of threads) {
    const agent = config.agentNames[thread.name];
    if (agent !== undefined) threadRole.set(thread.id, agent);
  }
  const childStart = (agent: AgentRole): Instant | null => {
    const created = events.find((event) => event.type === "session.thread_created" && threadRole.get(event.session_thread_id ?? "") === agent);
    return created?.at ?? null;
  };
  const childEnd = (agent: AgentRole, start: Instant | null): Instant | null => {
    if (start === null) return null;
    const idle = events.find(
      (event) => event.type === "session.thread_status_idle" && event.at >= start && threadRole.get(event.session_thread_id ?? "") === agent,
    );
    return idle?.at ?? null;
  };
  const executorEvents = threads
    .filter((thread) => threadRole.get(thread.id) === "executor")
    .flatMap((thread) => parseEvents(threadEvents?.get(thread.id)));
  const orderSent = executorEvents.find((event) => event.type === "agent.mcp_tool_use" && event.name === ORDER_TOOL)?.at ?? null;

  const strategistStart = childStart("strategist");
  const riskStart = childStart("risk-manager");
  const reached: MilestoneTimes = [
    events.find((event) => event.type === "session.status_running")?.at ?? null,
    strategistStart,
    childEnd("strategist", strategistStart),
    riskStart,
    childEnd("risk-manager", riskStart),
    childStart("executor"),
    orderSent,
  ];

  const account = brokerObservation(runId, events, calendar, issues);
  const toolErrors = [...events, ...executorEvents].filter(
    (event) => (event.type === "agent.tool_result" || event.type === "agent.mcp_tool_result") && event.is_error === true,
  ).length;
  const stop = [...events].reverse().find((event) => event.type.startsWith("session.status_") && event.type !== "session.status_running");
  const stopReason = stopReasonSchema.safeParse(stop?.stop_reason);
  return {
    value: {
      runId,
      reached,
      account,
      toolErrors,
      stopReason: stopReason.success && stopReason.data.type !== "end_turn" ? { untrusted: stopReason.data.type } : null,
    },
    issues,
  };
}

function brokerObservation(runId: RunId, events: readonly EventItem[], calendar: TradingCalendar, issues: Issue[]): BrokerObservation | null {
  const calls = new Map<string, string>();
  for (const event of events) {
    if (event.type === "agent.mcp_tool_use" && event.name !== null && event.name !== undefined) calls.set(event.id, event.name);
  }
  let cash: { at: Instant; value: { equity: number; cash: number; longMv: number; shortMv: number } } | null = null;
  let positions: readonly HeldPosition[] | null = null;
  const orders = new Map<string, BrokerOrder>();
  for (const event of events) {
    if (event.type !== "agent.mcp_tool_result" || event.is_error === true) continue;
    const tool = calls.get(event.mcp_tool_use_id ?? "");
    if (tool === undefined) continue;
    const where = `${runId}#${event.id}`;
    const payload = (): unknown => parseJson(textOf(event.content) ?? "");
    if (tool === "sim_trade_cash_info") {
      const read = readCashInfo(payload(), where);
      issues.push(...read.issues);
      if (read.value !== null) cash = { at: event.at, value: read.value };
    } else if (tool === "sim_trade_position_list") {
      const read = readPositionList(payload(), where);
      issues.push(...read.issues);
      positions = read.value;
    } else if (tool === "sim_trade_history_order_list") {
      const read = readOrderList(payload(), where);
      issues.push(...read.issues);
      for (const order of read.value) orders.set(order.id, order);
    }
  }
  if (cash === null) return null;
  return {
    fidelity: "broker",
    asOf: cash.at,
    date: sessionDateOf(cash.at, calendar),
    runId,
    ...cash.value,
    positions: positions ?? [],
    orders: [...orders.values()].sort((a, b) => a.createdAt - b.createdAt),
  };
}
