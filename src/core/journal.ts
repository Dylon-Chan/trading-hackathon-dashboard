/**
 * Owns everything known about the decision journal (`journal/<date>/<agent>[.<HHMM>].jsonl`):
 * the line format, who signs with which name, which lines are setup checks, and which EXIT
 * lines repeat an earlier one. Other modules get `Journal` and never look at a raw line.
 *
 * Entry point: `readJournal`. The helpers below it are helpers, exported so tests reach them.
 *
 * Each file is read on its own and split on newlines. No file holds two objects on a line (the
 * "concatenated lines" seen earlier came from joining files that lack a trailing newline). A line
 * that does not parse is dropped with a "journal.unparseable-line" issue.
 */

import type { Instant, SessionDate, TradingCalendar } from "../contract/time";
import type { AgentRole, Decision, HaltKind, Usd } from "../contract/vocabulary";
import type { Parsed } from "./issues";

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

export function readJournal(
  files: readonly JournalFile[],
  context: {
    readonly calendar: TradingCalendar;
    readonly agentNames: Readonly<Record<string, AgentRole>>;
    readonly setupChecks: readonly SetupCheckWindow[];
  },
): Parsed<Journal> {
  // for each file, for each physical line n:
  //   object = JSON.parse(line)                         → issue "journal.unparseable-line" and skip when it fails
  //   id = `${path}#${n}.0`
  //     agent  = context.agentNames[raw.agent]          → alias issue, or drop with "journal.unknown-agent"
  //     at     = instantFromIso(raw.ts_et); date = file.date
  //     ticker = readTicker(raw.symbol); leg = readLeg(raw.leg); cycleId = data.cycle_id if it parses
  //     provenance = classifyProvenance(raw, agent, at, context.setupChecks)
  //     halt       = classifyHalt(action, agent, data)       → HaltDecision.halt
  //     reason, data → UntrustedText / UntrustedJson (data pretty-printed, not interpreted further)
  //     fill / proposal / halt per action variant, account = readAccountFact(agent, data)
  // sort by `at`, then by id for a stable order
  // markDuplicateExits
  // trading = entries where provenance is "trading" and duplicateOf is null
  throw new Error("not implemented");
}

// ── file-private in the real module ─────────────────────────────────────────────────────────────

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
  raw: { readonly leg: unknown; readonly data: unknown },
  agent: AgentRole,
  at: Instant,
  setupChecks: readonly SetupCheckWindow[],
): Decision["provenance"] {
  throw new Error("not implemented");
}

/**
 * Null unless the action is HALT or KILL_SWITCH.
 * Watchdog: `data.halt` (else the reason's opening words) against the fixed strings in the
 * trading repo's `stop_check.py`. "end-of-day flatten" and "market closed today" are routine.
 * "daily loss stop", "kill switch: …" and anything unrecognised are risk.
 * KILL_SWITCH from any agent is risk. A HALT from any other agent is a failure.
 */
export function classifyHalt(action: Decision["action"], agent: AgentRole, data: unknown): HaltKind | null {
  throw new Error("not implemented");
}

/**
 * Two EXIT lines with the same `order_id` are one close. The earlier line stays. The later one gets
 * `duplicateOf`. Their P&L may differ in rounding (62.99 and 62.992), which is why P&L is
 * recomputed from fills in `books.ts` and neither journaled value is trusted.
 * EXIT lines without an order id are never merged.
 */
export function markDuplicateExits(entries: readonly JournalEntry[]): Parsed<readonly JournalEntry[]> {
  throw new Error("not implemented");
}
