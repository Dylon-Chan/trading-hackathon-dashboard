/**
 * Every reader in `core/` is total. It never throws on bad input. It returns what it could read
 * plus a list of what it absorbed, dropped or could not reconcile. The list is published and shown,
 * because "what failed and why" covers the evidence itself.
 */

import type { DataIssue } from "../contract/vocabulary";

/**
 * The one list of defects the boundary knows about. Each was seen in real data unless marked.
 * Adding a tolerance to a reader means adding its code here, so the count shows up on the page.
 */
export const ISSUE_CODES = {
  // journal
  "journal.unparseable-line": "dropped", // each file is read on its own and split on newlines. No file holds two objects on a line.
  "journal.unknown-action": "dropped", // not seen
  "journal.unreadable-timestamp": "dropped", // not seen
  "journal.agent-alias": "absorbed", // "executor" and "trader-executor"
  "journal.unknown-agent": "dropped",
  "journal.placeholder-symbol": "absorbed", // "NONE", "ALL", "ACCOUNT", "-", "none", bare "SPY"
  "journal.placeholder-leg": "absorbed", // "watchdog", "stop-watch", "none", "-"
  "journal.legacy-file-name": "absorbed", // no .HHMM part before 18 Nov 11:30 ET
  "journal.setup-check": "absorbed",
  "journal.duplicate-exit": "absorbed", // one closing order logged by two Watchdog runs
  "journal.fill-fields-missing": "dropped", // ENTER or EXIT without qty or fill price
  // broker payloads
  "broker.order-envelope-variant": "absorbed", // five shapes of orders.json
  "broker.unprefixed-symbol": "absorbed", // "TTWO" for "US.TTWO"
  "broker.unknown-order-status": "absorbed",
  "broker.unreadable-order": "dropped", // not seen
  "broker.unreadable-payload": "dropped",
  "broker.setup-check-order": "absorbed",
  // memory store
  "store.unknown-path": "dropped",
  "store.unreadable-file": "dropped",
  // runs
  "runs.unreadable-session": "dropped", // not seen
  "runs.unknown-template": "dropped", // not seen
  "runs.unknown-event-type": "absorbed",
  "runs.no-cycle-for-run": "mismatch",
  // books
  "books.exit-without-entry": "mismatch",
  "books.second-entry-same-day": "mismatch", // not seen
  "books.entry-without-leg": "dropped", // not seen
  "books.risk-recomputed": "absorbed", // the EXIT line's risk_usd is missing or differs from qty × |fill − stop|
  "books.journal-pnl-differs-from-fills": "mismatch",
  "books.broker-differs-from-journal": "mismatch",
} as const satisfies Record<string, DataIssue["effect"]>;

export type IssueCode = keyof typeof ISSUE_CODES;

export interface Issue {
  readonly code: IssueCode;
  /** Memory path, optionally with `#line`, or a run id. Never content. */
  readonly where: string;
}

export interface Parsed<T> {
  readonly value: T;
  readonly issues: readonly Issue[];
}

const MAX_EXAMPLES = 5;

/** Groups by code, counts, keeps a few `where` values as examples, attaches the effect from `ISSUE_CODES`. */
export function tallyIssues(issues: readonly Issue[]): readonly DataIssue[] {
  const byCode = new Map<IssueCode, { count: number; examples: string[] }>();
  for (const { code, where } of issues) {
    const entry = byCode.get(code) ?? { count: 0, examples: [] };
    entry.count += 1;
    if (entry.examples.length < MAX_EXAMPLES && !entry.examples.includes(where)) entry.examples.push(where);
    byCode.set(code, entry);
  }
  return [...byCode.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([code, { count, examples }]) => ({ code, effect: ISSUE_CODES[code], count, examples }));
}
