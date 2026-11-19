/**
 * Owns everything known about the decision journal (`journal/<date>/<agent>[.<HHMM>].jsonl`):
 * the line format, who signs with which name, which lines are setup checks, and which EXIT
 * lines repeat an earlier one. Other modules get `Journal` and never look at a raw line.
 *
 * Entry point: `readJournal`. The helpers below it are exported so tests reach them.
 *
 * Each file is read on its own and split on newlines. No file holds two objects on a line (the
 * "concatenated lines" seen earlier came from joining files that lack a trailing newline). A line
 * that does not parse is dropped with a "journal.unparseable-line" issue.
 */

import { z } from "zod";
import { instantFromIso, sessionDateOf, type Instant, type SessionDate, type TradingCalendar } from "../contract/time";
import {
  ACTIONS,
  LEGS,
  type Action,
  type AgentRole,
  type CycleId,
  type Decision,
  type DecisionId,
  type EntryFill,
  type ExitFill,
  type HaltKind,
  type OrderId,
  type Proposal,
  type Provenance,
  type Side,
  type Usd,
} from "../contract/vocabulary";
import { assertNever } from "../contract/assert";
import { readOrderText, readTicker } from "./broker";
import type { Issue, Parsed } from "./issues";
import { idText, isRecord, numeric, parseJson } from "./wire";

/** What a Watchdog line says about the account. Any Watchdog line (NOTE, SKIP or HALT) with a numeric `total_asset`. */
export interface AccountFact {
  readonly equity: Usd;
  readonly openPositions: number | null;
  readonly ordersToday: number | null;
}

export interface JournalEntry {
  /** ENTER and EXIT fills, PROPOSE inputs and HALT kinds are on the decision itself. */
  readonly decision: Decision;
  readonly account: AccountFact | null;
}

/**
 * When a setup-check session ran and which agents it ran. Produced by `runs.ts` from the session
 * list. A journal line carries no session id, so time and agent are the only join there is.
 */
export interface SetupCheckWindow {
  readonly from: Instant;
  readonly to: Instant;
  readonly agents: readonly AgentRole[];
}

/**
 * An entry that counts toward trading figures. The only way to get one is `Journal.trading`,
 * and every function that computes a trading figure takes `TradingEntry`, so a setup-check
 * line or a duplicate EXIT cannot reach a metric by a missed filter.
 */
export type TradingEntry = JournalEntry & {
  readonly decision: Decision & { readonly provenance: "trading"; readonly duplicateOf: null };
};

export interface Journal {
  /** Every line, time order. What the decision log shows. */
  readonly entries: readonly JournalEntry[];
  /** `entries` minus setup checks and minus the later copy of each duplicated EXIT. */
  readonly trading: readonly TradingEntry[];
  readonly dates: readonly SessionDate[];
}

export interface JournalFile {
  /** Memory path. The date comes from the folder, the agent from each line (17 Nov's `watchdog.jsonl` holds a Risk Manager line). */
  readonly path: string;
  readonly date: SessionDate;
  readonly content: string;
}

const lineSchema = z.object({
  ts_et: z.string(),
  agent: z.string(),
  action: z.string(),
  symbol: z.unknown().optional(),
  leg: z.unknown().optional(),
  reason: z.unknown().optional(),
  data: z.unknown().optional(),
});

const sideSchema = z.enum(["long", "short"]).nullish().catch(null);
const optionalNumber = numeric.nullish().catch(null);

const entryDataSchema = z.object({
  order_id: idText.nullish().catch(null),
  qty: numeric,
  avg_fill_price: numeric,
  limit_price: optionalNumber,
  stop_price: optionalNumber,
  side: sideSchema,
});

const exitDataSchema = z.object({
  order_id: idText.nullish().catch(null),
  qty: numeric,
  avg_fill_price: numeric,
  pnl: optionalNumber,
  risk_usd: optionalNumber,
});

const proposalFields = z.object({ side: sideSchema, entry_ref_price: optionalNumber, stop_price: optionalNumber });
const proposeDataSchema = proposalFields.extend({ proposal: proposalFields.nullish().catch(null) });

const accountDataSchema = z.object({
  total_asset: numeric,
  positions: z.union([z.number(), z.array(z.unknown())]).nullish().catch(null),
  orders_today: optionalNumber,
});

const markerSchema = z.object({
  cycle_id: z.string().nullish().catch(null),
  scratch: z.unknown().optional(),
  requested_date: z.string().nullish().catch(null),
  key: z.string().nullish().catch(null),
  proposal: z.object({ cycle_id: z.string().nullish().catch(null) }).nullish().catch(null),
  halt: z.string().nullish().catch(null),
});

type Markers = z.infer<typeof markerSchema>;

function markersOf(data: unknown): Markers {
  const parsed = markerSchema.safeParse(isRecord(data) ? data : {});
  return parsed.success ? parsed.data : { cycle_id: null, scratch: undefined, requested_date: null, key: null, proposal: null, halt: null };
}

interface Located {
  readonly entry: JournalEntry;
  readonly path: string;
  readonly line: number;
}

export function readJournal(
  files: readonly JournalFile[],
  context: {
    readonly calendar: TradingCalendar;
    readonly agentNames: Readonly<Record<string, AgentRole>>;
    readonly setupChecks: readonly SetupCheckWindow[];
  },
): Parsed<Journal> {
  const issues: Issue[] = [];
  const located: Located[] = [];
  for (const file of files) {
    file.content.split("\n").forEach((text, index) => {
      if (text.trim() === "") return;
      const where = `${file.path}#${index + 1}`;
      const parsed = lineSchema.safeParse(parseJson(text));
      if (!parsed.success) {
        issues.push({ code: "journal.unparseable-line", where });
        return;
      }
      const entry = readLine(parsed.data, `${where}.0` as DecisionId, file.date, context, issues, where);
      if (entry !== null) located.push({ entry, path: file.path, line: index + 1 });
    });
  }
  located.sort(
    (a, b) => a.entry.decision.at - b.entry.decision.at || (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line),
  );
  const marked = markDuplicateExits(located.map(({ entry }) => entry));
  const entries = marked.value;
  return {
    value: {
      entries,
      trading: entries.filter(isTrading),
      dates: [...new Set(files.map((file) => file.date))].sort(),
    },
    issues: [...issues, ...marked.issues],
  };
}

function isTrading(entry: JournalEntry): entry is TradingEntry {
  return entry.decision.provenance === "trading" && entry.decision.duplicateOf === null;
}

function readLine(
  raw: z.infer<typeof lineSchema>,
  id: DecisionId,
  date: SessionDate,
  context: Parameters<typeof readJournal>[1],
  issues: Issue[],
  where: string,
): JournalEntry | null {
  const action = ACTIONS.find((candidate) => candidate === raw.action);
  if (action === undefined) {
    issues.push({ code: "journal.unknown-action", where });
    return null;
  }
  const agent = context.agentNames[raw.agent];
  if (agent === undefined) {
    issues.push({ code: "journal.unknown-agent", where });
    return null;
  }
  if (raw.agent !== agent) issues.push({ code: "journal.agent-alias", where });
  const at = instantFromIso(raw.ts_et);
  if (at === null) {
    issues.push({ code: "journal.unreadable-timestamp", where });
    return null;
  }

  const ticker = readTicker(raw.symbol);
  if (raw.symbol !== null && raw.symbol !== undefined && !(typeof raw.symbol === "string" && raw.symbol.startsWith("US.") && ticker !== null)) {
    issues.push({ code: "journal.placeholder-symbol", where });
  }
  const leg = LEGS.find((candidate) => candidate === raw.leg) ?? null;
  if (leg === null && typeof raw.leg === "string" && !raw.leg.startsWith("test-")) issues.push({ code: "journal.placeholder-leg", where });

  const markers = markersOf(raw.data);
  const provenance = classifyProvenance({ action, leg: raw.leg, markers }, agent, at, sessionDateOf(at, context.calendar), context.setupChecks);
  if (provenance === "setup-check") issues.push({ code: "journal.setup-check", where });

  const common = {
    id,
    at,
    date,
    agent,
    ticker,
    leg,
    cycleId: cycleIdOf(markers),
    reason: { untrusted: typeof raw.reason === "string" ? raw.reason : JSON.stringify(raw.reason ?? "") },
    data: { untrustedJson: JSON.stringify(raw.data ?? null, null, 2) },
    provenance,
    duplicateOf: null,
  };
  const account = agent === "watchdog" ? readAccountFact(raw.data) : null;
  const decision = decisionOf(action, common, raw.data, markers, agent, raw.reason);
  if ((action === "ENTER" || action === "EXIT") && "fill" in decision && decision.fill === null) {
    issues.push({ code: "journal.fill-fields-missing", where });
  }
  return { decision, account };
}

type Common = Omit<Decision, "action">;

function decisionOf(action: Action, common: Common, data: unknown, markers: Markers, agent: AgentRole, reason: unknown): Decision {
  switch (action) {
    case "ENTER":
      return { ...common, action, fill: readEntryFill(data) };
    case "EXIT":
      return { ...common, action, fill: readExitFill(data) };
    case "PROPOSE":
      return { ...common, action, proposal: readProposal(data) };
    case "HALT":
    case "KILL_SWITCH":
      return { ...common, action, halt: classifyHalt(action, agent, markers.halt ?? (typeof reason === "string" ? reason : null)) };
    case "SCOUT":
    case "SKIP":
    case "APPROVE":
    case "REJECT":
    case "CANCEL":
    case "NOTE":
      return { ...common, action };
    default:
      return assertNever(action);
  }
}

function readEntryFill(data: unknown): EntryFill | null {
  const parsed = entryDataSchema.safeParse(data);
  if (!parsed.success || parsed.data.qty <= 0) return null;
  const fill = parsed.data;
  return {
    orderId: (fill.order_id ?? null) as OrderId | null,
    qty: fill.qty,
    price: fill.avg_fill_price,
    limitPrice: fill.limit_price ?? null,
    stopPrice: fill.stop_price ?? null,
    side: fill.side ?? null,
  };
}

function readExitFill(data: unknown): ExitFill | null {
  const parsed = exitDataSchema.safeParse(data);
  if (!parsed.success || parsed.data.qty <= 0) return null;
  const fill = parsed.data;
  return {
    orderId: (fill.order_id ?? null) as OrderId | null,
    qty: fill.qty,
    price: fill.avg_fill_price,
    journaledPnlUsd: fill.pnl ?? null,
    journaledRiskUsd: fill.risk_usd ?? null,
  };
}

function readProposal(data: unknown): Proposal | null {
  const parsed = proposeDataSchema.safeParse(isRecord(data) ? data : {});
  if (!parsed.success) return null;
  const { proposal } = parsed.data;
  const side: Side | null = parsed.data.side ?? proposal?.side ?? null;
  const entryRefPrice = parsed.data.entry_ref_price ?? proposal?.entry_ref_price ?? null;
  const stopPrice = parsed.data.stop_price ?? proposal?.stop_price ?? null;
  return side === null && entryRefPrice === null && stopPrice === null ? null : { side, entryRefPrice, stopPrice };
}

function readAccountFact(data: unknown): AccountFact | null {
  const parsed = accountDataSchema.safeParse(data);
  if (!parsed.success) return null;
  const { total_asset, positions, orders_today } = parsed.data;
  return {
    equity: total_asset,
    openPositions: typeof positions === "number" ? positions : Array.isArray(positions) ? positions.length : null,
    ordersToday: orders_today ?? null,
  };
}

/** `data.cycle_id`, else the nested proposal's, else the cycle named by an order key ("2026-11-17T10:45-US.SHAZ-orb"). */
function cycleIdOf(markers: Markers): CycleId | null {
  const written = markers.cycle_id ?? markers.proposal?.cycle_id ?? null;
  if (written !== null && written.trim() !== "") return written as CycleId;
  const tag = readOrderText(markers.key ?? null);
  return tag.kind === "entry" ? tag.cycleId : null;
}

/**
 * setup-check when any of:
 *   - leg starts with "test-"                      (400 lines on 17 Nov)
 *   - data.cycle_id starts with "test-"            ("test-1148", "test-spy-1158")
 *   - data.scratch === true
 *   - a HALT whose data.requested_date differs from the line's own ET date (two Analyst HALTs on 17 Nov
 *     at 11:34 and 11:37 carry only this marker, so the rule does not wait for sessions to sync)
 *   - the line falls inside a setup-check session's window and that session ran the line's agent
 * Everything else is trading. One function, so the rule cannot drift between features.
 *
 * The window rule catches setup lines that carry no marker of their own. The Watchdog was running real
 * checks in the same minutes, which is why the window also names agents.
 */
export function classifyProvenance(
  raw: { readonly action: Action; readonly leg: unknown; readonly markers: Pick<Markers, "cycle_id" | "scratch" | "requested_date"> },
  agent: AgentRole,
  at: Instant,
  lineDate: SessionDate,
  setupChecks: readonly SetupCheckWindow[],
): Provenance {
  const { cycle_id, scratch, requested_date } = raw.markers;
  const marked =
    (typeof raw.leg === "string" && raw.leg.startsWith("test-")) ||
    (typeof cycle_id === "string" && cycle_id.startsWith("test-")) ||
    scratch === true ||
    (raw.action === "HALT" && typeof requested_date === "string" && requested_date !== lineDate);
  if (marked) return "setup-check";
  const inWindow = setupChecks.some((window) => at >= window.from && at <= window.to && window.agents.includes(agent));
  return inWindow ? "setup-check" : "trading";
}

const ROUTINE_HALTS = ["end-of-day flatten", "market closed today"];

/**
 * Null unless the action is HALT or KILL_SWITCH.
 * Watchdog: `data.halt` (else the reason's opening words) against the fixed strings in the
 * trading repo's `stop_check.py`. "end-of-day flatten" and "market closed today" are routine.
 * "daily loss stop", "kill switch: …" and anything unrecognised are risk.
 * KILL_SWITCH from any agent is risk. A HALT from any other agent is a failure.
 */
export function classifyHalt(action: "HALT" | "KILL_SWITCH", agent: AgentRole, haltText: string | null): HaltKind {
  if (action === "KILL_SWITCH") return "risk";
  if (agent !== "watchdog") return "failure";
  const text = (haltText ?? "").trim().toLowerCase();
  return ROUTINE_HALTS.some((routine) => text.startsWith(routine)) ? "routine" : "risk";
}

/**
 * Two EXIT lines with the same `order_id` are one close. The earlier line stays. The later one gets
 * `duplicateOf`. Their P&L may differ in rounding (62.99 and 62.992), which is why P&L is
 * recomputed from fills in `books.ts` and neither journaled value is trusted.
 * EXIT lines without an order id are never merged. Expects entries in time order.
 */
export function markDuplicateExits(entries: readonly JournalEntry[]): Parsed<readonly JournalEntry[]> {
  const firstByOrder = new Map<OrderId, DecisionId>();
  const issues: Issue[] = [];
  const marked = entries.map((entry) => {
    const { decision } = entry;
    const orderId = decision.action === "EXIT" ? (decision.fill?.orderId ?? null) : null;
    if (orderId === null) return entry;
    const first = firstByOrder.get(orderId);
    if (first === undefined) {
      firstByOrder.set(orderId, decision.id);
      return entry;
    }
    issues.push({ code: "journal.duplicate-exit", where: decision.id });
    return { ...entry, decision: { ...decision, duplicateOf: first } };
  });
  return { value: marked, issues };
}
