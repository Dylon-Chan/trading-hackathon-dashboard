/**
 * Owns everything known about Qoder sessions, threads, events and schedules: the wire shapes,
 * which sessions are setup checks, what counts as a run's end, how a run is tied to a cycle,
 * and which sessions are worth an event log.
 *
 * Wire objects come in as `unknown` and stop here. `Run`, `RunTrace` and `Schedule` go out.
 */

import type { Instant, TradingCalendar } from "../contract/time";
import type { MilestoneTimes } from "../contract/dashboard";
import type { AgentRole, Run, RunId, RunKind, UntrustedText } from "../contract/vocabulary";
import type { BrokerObservation } from "./broker";
import type { TradingConfig } from "./config";
import type { Parsed } from "./issues";
import type { Journal, SetupCheckWindow } from "./journal";

/** The four Forward API collections, as mirrored. Structural, so `core/` does not import the mirror. */
export interface RawRuns {
  /** `GET /sessions` items. */
  readonly sessions: readonly unknown[];
  /** `GET /sessions/{id}/threads` bodies, by session id. */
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

export interface RunBook {
  /** Start order. Setup checks included, marked by `provenance`. */
  readonly runs: readonly Run[];
  readonly traces: ReadonlyMap<RunId, RunTrace>;
  readonly schedules: readonly Schedule[];
}

export function readRuns(
  raw: RawRuns,
  context: { readonly config: TradingConfig; readonly journal: Journal },
): Parsed<RunBook> {
  // per session item:
  //   template   = config.agentNames[item.template.name]
  //   trigger    = item.source_type
  //   schedule   = config.schedules.find(name === item.title) when trigger is "schedule"
  //   kind       = schedule.kind, else from the first `user.message` ("Cycle type: entries."), else by template
  //   provenance = "setup-check" when trigger is "api" and the title matches /^(check|diag)/i, else "trading"
  //                (an api-triggered run of a real cycle, e.g. cycle 11:26 on 18 Nov, stays "trading").
  //                Decided here once. No feature filters runs by hand.
  //   startedAt  = item.created_at
  //   endedAt    = last event's processed_at, else latest thread updated_at, else null. Never duration_seconds.
  //   agents     = threads → AgentThread[]
  //   cycleId    = linkCycle(run, journal)
  //   outcome    = terminated → { terminated, stopReason }
  //                running    → { running }
  //                any trading entry with halt "failure" by this run's agents inside [startedAt, endedAt] → { halted, halts }
  //                else       → { ok }   (a routine or risk halt is the Watchdog doing its job)
  // per session with events: traceRun
  throw new Error("not implemented");
}

/**
 * The windows of setup-check sessions, read from the session list and threads alone. `openBooks`
 * calls this before the journal is read, so journal lines can inherit setup-check provenance,
 * and `readRuns` after it. Uses the same session rule as `readRuns` (api-triggered, title `check…` or `diag…`).
 */
export function setupCheckWindows(raw: RawRuns, config: TradingConfig): readonly SetupCheckWindow[] {
  throw new Error("not implemented");
}

export interface DetailNeed {
  readonly threads: boolean;
  /** The coordinator's events. */
  readonly events: boolean;
  /** The Executor thread's own events, where the order call is. Only for sessions that have an Executor thread. */
  readonly threadEvents: boolean;
  /** Idle or terminated. Detail fetched for a settled session is final and is never fetched again. */
  readonly settled: boolean;
}

/**
 * Which sessions the mirror should fetch detail for. The mirror calls this with the raw session
 * list and knows nothing else about sessions.
 *
 *   threads       every session (agents, per-agent credits)
 *   events        Orchestrator sessions (hop latency, and the cycle type of api-triggered runs)
 *                 the latest Watchdog session of each exchange date (live account, the day's full order list)
 *                 every terminated session (the stop reason)
 *   threadEvents  sessions with an Executor thread (the order-sent instant)
 *
 * A backfill of a past day fetches about 25 event logs instead of 85. While the dashboard runs
 * through a session, each new Watchdog run is the latest for five minutes and gets mirrored, at
 * one request per run. Logs already mirrored are kept and used.
 */
export function detailNeeds(sessions: readonly unknown[], calendar: TradingCalendar): ReadonlyMap<string, DetailNeed> {
  throw new Error("not implemented");
}

// ── helpers, exported so tests reach them ─────────────────────────────────────────────────────────────

/**
 * A run's cycle is the cycle id that the Orchestrator and its children wrote in journal lines
 * between the run's start and end. Cycle ids are not on the cron grid (10:37, 11:26, 11:36 exist),
 * so the slot time is never used. No match gives null and a "runs.no-cycle-for-run" issue.
 */
export function linkCycle(run: Pick<Run, "startedAt" | "endedAt" | "template">, journal: Journal): Run["cycleId"] {
  throw new Error("not implemented");
}

/**
 * milestones (coordinator stream unless noted):
 *   session-start        `session.status_running`
 *   <child>-start        `session.thread_created`, matched to the thread's name through `/threads`
 *   <child>-end          `session.thread_status_idle` for that thread
 *   order-sent           the Executor thread's first `agent.mcp_tool_use` named `sim_trade_input_order`
 * account (the newest Watchdog session's coordinator stream):
 *   pair each `agent.mcp_tool_use` with its `agent.mcp_tool_result` by id, JSON.parse `content[].text`,
 *   hand the payload to `readCashInfo` / `readPositionList` / `readOrderList`. asOf is the result's `processed_at`.
 */
export function traceRun(run: Run, events: readonly unknown[], calendar: TradingCalendar): Parsed<RunTrace> {
  throw new Error("not implemented");
}
