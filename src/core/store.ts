/**
 * Owns the Memory Store's layout under `trader/`: which path holds what, which paths the
 * dashboard has no use for, and the shape of every state file that is not the journal.
 *
 * `classifyStorePath` is the single statement of the path grammar. The mirror asks it what to
 * download, and `readStore` asks it how to read what was downloaded.
 *
 * Paths are as the Forward API lists them, under the `trader/` prefix: `trader/equity.csv`,
 * `trader/journal/2026-11-18/executor.1200.jsonl`. The test fixtures keep the same layout.
 */

import type { ExchangeClock, Instant, SessionDate, TradingCalendar } from "../contract/time";
import type { AgentRole, BrokerOrder, CycleId, Leg, Provenance, Ratio, Side, Ticker, UntrustedText, Usd } from "../contract/vocabulary";
import type { ReasonCount } from "../contract/dashboard";
import type { AccountObservation, StopPlan } from "./broker";
import type { Parsed } from "./issues";
import type { Journal, SetupCheckWindow } from "./journal";

export type StorePath =
  /** `part` is null for files written before 18 Nov 11:30 ET. */
  | { readonly kind: "journal"; readonly date: SessionDate; readonly part: ExchangeClock | null }
  | { readonly kind: "equity" }
  | { readonly kind: "kill-switch" }
  | { readonly kind: "day-open"; readonly date: SessionDate }
  | { readonly kind: "plan"; readonly date: SessionDate }
  | { readonly kind: "watchlist"; readonly date: SessionDate }
  | { readonly kind: "watchlist-notes"; readonly date: SessionDate }
  | { readonly kind: "report"; readonly date: SessionDate; readonly format: "json" | "md" }
  | { readonly kind: "cycle"; readonly cycleId: CycleId; readonly file: "signals" | "tickets" | "verify" }
  | {
      readonly kind: "watchdog-check";
      readonly date: SessionDate;
      readonly clock: ExchangeClock;
      readonly file: "account" | "orders" | "actions" | "plan";
    }
  /**
   * Never downloaded: `cycles/<date>.static.json`, `market*.json`, `quotes.json`,
   * `watchlist/snapshots.json` (bulk prices), cycle `account*.json` (the Watchdog's are used instead),
   * and anything unrecognised.
   */
  | { readonly kind: "not-needed"; readonly why: "bulk-prices" | "superseded" | "unknown" };

export function classifyStorePath(path: string): StorePath {
  throw new Error("not implemented");
}

/**
 * Whether the mirror downloads a path: false for `not-needed`. The Memory Store's list carries each
 * file's `content_sha256`, so everything wanted is fetched once and again only when its hash changes.
 */
export function isMirrored(path: string): boolean {
  throw new Error("not implemented");
}

export interface StoreFile {
  readonly path: string;
  readonly content: string;
}

export interface Watchlist {
  readonly date: SessionDate;
  readonly candidates: readonly {
    readonly ticker: Ticker;
    readonly preMarketChange: Ratio;
    readonly preMarketDollarVolume: Usd;
    readonly marketCap: Usd;
    readonly score: number;
  }[];
  /** `dropped`, counted by reason. The 379 individual rows are not kept. */
  readonly dropped: readonly ReasonCount[];
  /** `<date>.notes.json` catalyst per ticker. News text. */
  readonly catalysts: ReadonlyMap<Ticker, UntrustedText>;
}

/** What `signals.json`, `tickets.json` and `verify.json` say about one cycle. Detail for a run or a trade, never the source of a count. */
export interface CycleRecord {
  readonly cycleId: CycleId;
  readonly date: SessionDate;
  readonly provenance: Provenance;
  readonly proposals: readonly { readonly ticker: Ticker; readonly leg: Leg; readonly side: Side; readonly stopPrice: number }[];
  readonly skipped: number;
  readonly approved: readonly {
    readonly ticker: Ticker;
    readonly leg: Leg;
    readonly qty: number;
    readonly limitPrice: number;
    readonly stopPrice: number;
    /** The order `text` key, which links the ticket to a Moomoo order. */
    readonly orderKey: string | null;
  }[];
  readonly rejected: readonly { readonly ticker: Ticker; readonly reason: UntrustedText }[];
  /** True when the Executor's own gate (`verify.json`) approved the same tickets. Null when it did not run. */
  readonly secondGateAgrees: boolean | null;
}

export interface WatchdogCheck {
  readonly at: Instant;
  readonly account: Extract<AccountObservation, { readonly fidelity: "watchdog-file" }> | null;
  readonly orders: readonly BrokerOrder[];
  readonly plan: StopPlan;
  readonly actions: {
    readonly halt: UntrustedText | null;
    readonly setKillSwitch: boolean;
    readonly closes: readonly { readonly ticker: Ticker; readonly reason: UntrustedText }[];
  } | null;
}

/** `reports/<date>.json`, the output of the trading repo's `journal.py metrics`. Shown as a cross-check only. */
export interface ReporterReport {
  readonly date: SessionDate;
  readonly figures: {
    readonly sessions: number;
    readonly cumulativeReturn: Ratio;
    readonly maxDrawdown: Ratio;
    readonly sharpeAnnualised: number | null;
    readonly closedTrades: number;
    readonly hitRate: Ratio | null;
    readonly expectancyUsd: Usd | null;
    readonly profitFactor: number | null;
  } | null;
  /** `reports/<date>.md`, kept as text. It is never run through a Markdown renderer. */
  readonly prose: UntrustedText | null;
}

export interface StoreState {
  /** `equity.csv`, date order. */
  readonly closes: readonly { readonly date: SessionDate; readonly equity: Usd }[];
  readonly killSwitch: {
    readonly active: boolean;
    readonly reason: UntrustedText;
    readonly setAt: Instant | null;
    readonly setBy: UntrustedText;
  } | null;
  readonly dayOpen: ReadonlyMap<SessionDate, Usd>;
  readonly plans: ReadonlyMap<SessionDate, StopPlan>;
  readonly watchlists: ReadonlyMap<SessionDate, Watchlist>;
  readonly cycles: ReadonlyMap<CycleId, CycleRecord>;
  /** Time order. */
  readonly watchdogChecks: readonly WatchdogCheck[];
  readonly reports: ReadonlyMap<SessionDate, ReporterReport>;
}

/**
 * Reads every mirrored Memory Store file. Journal files are handed to `readJournal`.
 * A file that fails to parse is dropped with an issue. The rest still loads.
 */
export function readStore(
  files: readonly StoreFile[],
  context: {
    readonly calendar: TradingCalendar;
    readonly agentNames: Readonly<Record<string, AgentRole>>;
    readonly setupChecks: readonly SetupCheckWindow[];
  },
): Parsed<{ readonly journal: Journal; readonly state: StoreState }> {
  throw new Error("not implemented");
}
