/**
 * The published document. This file is the whole contract between the server and the browser.
 *
 * The browser fetches two kinds of resource, by relative URL, and nothing else:
 *
 *   data/dashboard.json            every feature's view, already derived
 *   data/decisions/<date>.json     one session's journal lines
 *
 * A running server answers those URLs from memory. `pnpm export` writes the same bytes to disk.
 * The browser cannot tell which one it is talking to.
 *
 * Views carry instants, never ages. The browser computes "4 min ago" against its own clock,
 * so a cached or exported document does not lie about freshness.
 */

import type { Exact } from "./assert";
import type { Instant, SessionDate, TradingCalendar } from "./time";
import type {
  Action,
  AgentRole,
  BrokerOrder,
  CycleId,
  DataIssue,
  Decision,
  DecisionId,
  HaltKind,
  Leg,
  Ratio,
  Run,
  RunId,
  Ticker,
  Trade,
  TradeId,
  UntrustedText,
  Usd,
} from "./vocabulary";

// ── The feature list ────────────────────────────────────────────────────────────────────────────
// The one list of what the dashboard shows. `FeatureViews`, the server's derive table,
// the browser's panel table and the page layouts are all typed by `FeatureId`, so adding a
// feature here fails the build until each of them has it.

export const FEATURES = {
  equity: { title: "Equity" },
  funnel: { title: "Decision funnel" },
  decisions: { title: "Decision log" },
  limits: { title: "Limits" },
  risk: { title: "Risk state" },
  metrics: { title: "Metrics" },
  trades: { title: "Trades" },
  pipeline: { title: "Agent pipeline" },
  live: { title: "Positions" },
  latency: { title: "Hop latency" },
  legs: { title: "Leg invalidation" },
  credits: { title: "Credits" },
} as const satisfies Record<string, { readonly title: string }>;

export type FeatureId = keyof typeof FEATURES;

/**
 * How one feature is published. `deriveDashboard` decides the state once, from source health and
 * from whether the view has anything to show:
 *   data    the view is complete
 *   empty   the source answered and holds nothing for this feature ("No trades yet")
 *   error   a source this feature reads has failed. `view` is the last good copy, if there is one
 * Staleness is not a state. The browser judges it from `Dashboard.sources[].syncedAt` against its own clock.
 */
export type Panel<View> =
  | { readonly state: "data"; readonly view: View }
  | { readonly state: "empty" }
  | { readonly state: "error"; readonly source: SourceStatus["source"]; readonly view: View | null };

/** The views as derived, before the state wrapper. The server's derive table returns these. */
export interface FeatureViews {
  readonly equity: EquityView;
  readonly funnel: FunnelView;
  readonly decisions: DecisionsView;
  readonly limits: LimitsView;
  readonly risk: RiskView;
  readonly metrics: MetricsView;
  readonly trades: TradesView;
  readonly pipeline: PipelineView;
  readonly live: LiveView;
  readonly latency: LatencyView;
  readonly legs: LegsView;
  readonly credits: CreditsView;
}

/** Fails to compile when `FeatureViews` and `FEATURES` disagree. */
export const featureViewsMatchFeatureList: Exact<keyof FeatureViews, FeatureId> = true;

/** What the document carries: every view inside its `Panel` wrapper. */
export type FeaturePanels = { readonly [Id in FeatureId]: Panel<FeatureViews[Id]> };

/**
 * The sources each feature reads. A feature's panel is `error` when any listed source has an error
 * and the feature cannot be built without it, and `source` names the first failing one.
 */
export const FEATURE_SOURCES = {
  equity: ["memory-store"],
  funnel: ["memory-store"],
  decisions: ["memory-store"],
  limits: ["memory-store", "sessions"],
  risk: ["memory-store", "sessions"],
  metrics: ["memory-store"],
  trades: ["memory-store"],
  pipeline: ["sessions"],
  live: ["sessions"],
  latency: ["sessions"],
  legs: ["memory-store"],
  credits: ["sessions"],
} as const satisfies Record<FeatureId, readonly SourceStatus["source"][]>;

// ── Resources ───────────────────────────────────────────────────────────────────────────────────

export type ResourcePath = "dashboard.json" | `decisions/${string}.json`;

export function decisionsPath(date: SessionDate): ResourcePath {
  return `decisions/${date}.json`;
}

export interface Dashboard {
  readonly schema: 1;
  readonly generatedAt: Instant;
  /** The session "today" figures refer to. Null before the first session. */
  readonly focus: SessionDate | null;
  readonly calendar: TradingCalendar;
  /** `label` is already masked, e.g. "Paper ••16". The account id itself is never in the document. */
  readonly account: { readonly label: string; readonly startEquity: Usd };
  readonly sources: readonly SourceStatus[];
  /** Who owns the limits, calendar and schedules shown here, and which commit they were pinned from. */
  readonly configOwner: {
    readonly repo: string;
    readonly commit: string | null;
    readonly pinnedAt: Instant;
    /** Every version of `limits.json` in the pin, oldest first. */
    readonly limitsVersions: readonly LimitsVersionRef[];
  };
  readonly issues: readonly DataIssue[];
  readonly features: FeaturePanels;
}

/**
 * One version of the trading repo's `config/limits.json`, named by the commit that wrote it.
 * A version is in force from `committedAt` until the next version's. The limits changed between
 * 17 and 18 Nov, so any figure drawn against a limit says which version it used.
 */
export interface LimitsVersionRef {
  readonly commit: string;
  readonly committedAt: Instant;
}

export interface SourceStatus {
  readonly source: "memory-store" | "sessions";
  /** Last successful sync. Null when the cache has never been filled. */
  readonly syncedAt: Instant | null;
  /** A fixed code, never a message from the wire, so a token or header cannot ride along. */
  readonly error: "unauthorised" | "rate-limited" | "unreachable" | "no-credentials" | null;
}

export interface DecisionPage {
  readonly schema: 1;
  readonly date: SessionDate;
  /** Time order. Includes setup checks and duplicates, each marked. */
  readonly rows: readonly Decision[];
}

// ── 1. Equity curve ─────────────────────────────────────────────────────────────────────────────

export interface EquityView {
  readonly startEquity: Usd;
  /** One per session up to the focus session, oldest first. */
  readonly days: readonly EquityDay[];
}

export interface EquityDay {
  readonly date: SessionDate;
  /** `day/<date>.json`, else the previous close, else start equity. */
  readonly open: Usd;
  /** `equity.csv`. Null until the Reporter has written the row. */
  readonly close: Usd | null;
  /** The limits in force on this session. */
  readonly limitsVersion: LimitsVersionRef;
  /** open × (1 − daily_loss_stop_pct). */
  readonly dailyStopLine: Usd;
  /** startEquity × (1 − kill_switch_drawdown_pct). Drawn per day because the limit changed between sessions. */
  readonly killLine: Usd;
  readonly halfDay: boolean;
  /** Any Watchdog line with a numeric `total_asset`: NOTE, SKIP and HALT all carry one. */
  readonly samples: readonly EquitySample[];
}

export interface EquitySample {
  readonly at: Instant;
  readonly equity: Usd;
  /** 1 − equity / running peak, over the whole series from start equity. Zero or positive. The shaded area. */
  readonly drawdownFromPeak: Ratio;
}

// ── 2. Decision funnel ──────────────────────────────────────────────────────────────────────────

export const FUNNEL_STAGES = ["scouted", "proposed", "approved", "filled", "exited"] as const;
export type FunnelStageId = (typeof FUNNEL_STAGES)[number];

export interface FunnelView {
  readonly days: readonly FunnelDay[];
}

export interface FunnelDay {
  readonly date: SessionDate;
  /** In `FUNNEL_STAGES` order. */
  readonly stages: readonly FunnelStage[];
}

export interface FunnelStage {
  readonly stage: FunnelStageId;
  /** Journal lines (or watchlist candidates for `scouted`). MDLN proposed in six cycles counts six. */
  readonly records: number;
  /** Distinct ticker and leg. MDLN proposed in six cycles counts one. */
  readonly distinct: number;
  /**
   * Why candidates did not reach this stage, largest first:
   *   scouted   watchlist `dropped` reasons
   *   proposed  Strategist SKIP reasons
   *   approved  Risk Manager REJECT reasons
   *   filled    CANCEL reasons
   *   exited    empty (the gap to `filled` is open positions)
   */
  readonly lostBefore: readonly ReasonCount[];
}

export interface ReasonCount {
  readonly reason: UntrustedText;
  readonly leg: Leg | null;
  readonly count: number;
}

// ── 3. Decision log ─────────────────────────────────────────────────────────────────────────────

export interface DecisionsView {
  /** Newest first. The rows live in `decisions/<date>.json`; this is the index and the counts. */
  readonly days: readonly DecisionDayIndex[];
}

export interface DecisionDayIndex {
  readonly date: SessionDate;
  readonly resource: ResourcePath;
  readonly total: number;
  readonly byAction: Readonly<Record<Action, number>>;
  readonly setupChecks: number;
}

/** The decision log's filter. Lives in the URL, so a link to one decision can be pasted into the write-up. */
export interface DecisionFilter {
  readonly date: SessionDate;
  readonly agent: AgentRole | null;
  readonly action: Action | null;
  readonly ticker: Ticker | null;
  readonly includeSetupChecks: boolean;
}

/** Pure. Shared so the browser and the tests filter the same way. */
export function filterDecisions(page: DecisionPage, filter: DecisionFilter): readonly Decision[] {
  if (page.date !== filter.date) return [];
  return page.rows.filter(
    (row) =>
      (filter.includeSetupChecks || row.provenance !== "setup-check") &&
      (filter.agent === null || row.agent === filter.agent) &&
      (filter.action === null || row.action === filter.action) &&
      (filter.ticker === null || row.ticker === filter.ticker),
  );
}

// ── 4. Limits versus usage ──────────────────────────────────────────────────────────────────────

/** `orders-today` counts executed (filled or partly filled) orders, the figure the competition's cap is about. */
export const LIMIT_IDS = [
  "largest-position",
  "gross-exposure",
  "open-positions",
  "orders-today",
  "distinct-tickers",
  "risk-per-trade",
] as const;
export type LimitId = (typeof LIMIT_IDS)[number];

export interface LimitsView {
  /** Time of the account observation the usage was read from. */
  readonly asOf: Instant | null;
  /** The session the gauges describe, `Dashboard.focus`. */
  readonly date: SessionDate;
  /** One per `LIMIT_IDS`, in that order. */
  readonly gauges: readonly LimitGauge[];
}

export interface LimitGauge {
  readonly id: LimitId;
  /** The `limits.json` version whose bounds are in `bounds`. */
  readonly limitsVersion: LimitsVersionRef;
  readonly unit: "ratio-of-equity" | "count";
  readonly usage: number | null;
  /** Highest usage seen in the focus session, from every account observation that day. */
  readonly peak: number | null;
  /** "at-least" only for distinct tickers. */
  readonly sense: "at-most" | "at-least";
  readonly bounds: readonly LimitBound[];
  readonly status: "ok" | "near" | "breached" | "unknown";
}

export interface LimitBound {
  readonly owner: "design" | "competition";
  /** As written in `limits.json`, e.g. 0.4. */
  readonly nominal: number;
  /**
   * In the gauge's unit. Differs from `nominal` for the competition's single-stock cap,
   * which is 40% of the starting balance, not of current equity.
   */
  readonly value: number;
}

// ── 5. Risk state ───────────────────────────────────────────────────────────────────────────────

export interface RiskView {
  /** The `limits.json` version in force on the focus session, behind `stopAt` and `killAt`. */
  readonly limitsVersion: LimitsVersionRef;
  readonly killSwitch: {
    readonly active: boolean;
    readonly reason: UntrustedText;
    readonly setAt: Instant | null;
    readonly setBy: UntrustedText;
  } | null;
  readonly day: {
    readonly date: SessionDate;
    readonly open: Usd;
    readonly equity: Usd;
    readonly asOf: Instant;
    readonly pnl: Usd;
    readonly pnlRatio: Ratio;
    /** `daily_loss_stop_pct`, e.g. 0.03. */
    readonly stopAt: Ratio;
  } | null;
  readonly drawdown: {
    /** 1 − equity / startEquity, floored at zero. What the kill switch measures. */
    readonly fromStart: Ratio;
    /** `kill_switch_drawdown_pct`, e.g. 0.1. */
    readonly killAt: Ratio;
    readonly fromPeak: Ratio;
  };
  /** Every HALT and KILL_SWITCH line with provenance `trading`, newest first. `kind` separates a 15:50 flatten from a failure. */
  readonly halts: readonly HaltRow[];
  readonly heartbeat: Heartbeat;
}

export interface HaltRow {
  readonly decisionId: DecisionId;
  readonly kind: HaltKind;
  readonly at: Instant;
  readonly date: SessionDate;
  readonly agent: AgentRole;
  readonly reason: UntrustedText;
  readonly cycleId: CycleId | null;
  readonly runId: RunId | null;
}

export interface Heartbeat {
  readonly lastRunId: RunId | null;
  /** End of the latest Watchdog session. */
  readonly lastBeatAt: Instant | null;
  readonly lastOutcome: Run["outcome"]["kind"] | null;
  /** Earliest `upcoming_runs_at` across the Watchdog schedules. Qoder owns the grid; no market hours are hard-coded. */
  readonly nextDueAt: Instant | null;
  /** The Watchdog schedule's `timeout_ms`. A beat is late once `now > nextDueAt + graceSeconds` with no newer run. */
  readonly graceSeconds: number;
  /**
   * When the session list was last synced. Only a sync made after a run was due can say the run
   * is missing. Without one the state is `unknown`, so a stale or exported document never
   * reports a late Watchdog when it is the dashboard that stopped looking.
   */
  readonly observedAt: Instant | null;
}

export type HeartbeatState = "ok" | "late" | "idle" | "unknown";

/** A watchdog run due further ahead than this reads as `idle` (overnight, weekend, holiday). */
export const HEARTBEAT_IDLE_HORIZON_SECONDS = 3600;

/**
 * Pure. The browser calls it on a timer with its own clock. Checked in this order:
 *   unknown  no beat has been seen
 *   idle     no watchdog run is scheduled
 *   ok       the last beat is at or after `nextDueAt`
 *   idle     `now` is more than `HEARTBEAT_IDLE_HORIZON_SECONDS` before `nextDueAt`
 *   ok       `now` is no later than `nextDueAt + graceSeconds`
 *   late     later than that, and `observedAt` is also past that deadline, so a sync looked after it and saw no newer run
 *   unknown  later than that, and no sync has looked since the deadline
 */
export function heartbeatState(heartbeat: Heartbeat, now: Instant): HeartbeatState {
  const { lastBeatAt, nextDueAt, graceSeconds, observedAt } = heartbeat;
  if (lastBeatAt === null) return "unknown";
  if (nextDueAt === null) return "idle";
  if (lastBeatAt >= nextDueAt) return "ok";
  const deadline = nextDueAt + graceSeconds * 1000;
  if (now <= deadline) return nextDueAt - now > HEARTBEAT_IDLE_HORIZON_SECONDS * 1000 ? "idle" : "ok";
  return observedAt !== null && observedAt >= deadline ? "late" : "unknown";
}

// ── 6. Metrics ──────────────────────────────────────────────────────────────────────────────────

export interface MetricsView {
  /** Sessions with a closing equity. The n behind every return figure. */
  readonly sessions: number;
  readonly cumulativeReturn: Ratio;
  /** The newest account observation. The overview's hero figure sits beside the return. */
  readonly latestEquity: { readonly equity: Usd; readonly asOf: Instant } | null;
  /** Both, because a close-only figure hides an intraday dip. */
  readonly maxDrawdown: { readonly closes: Ratio; readonly intraday: Ratio };
  readonly worstDay: { readonly date: SessionDate; readonly dayReturn: Ratio } | null;
  readonly trades: TradeStats;
  readonly sharpe: SharpeEstimate;
  readonly byLeg: readonly ({ readonly leg: Leg } & TradeStats)[];
  /** The Reporter's own figures for the latest report, and where this page disagrees with them. */
  readonly reporter: ReporterCrossCheck | null;
}

/** All money figures are net of fees. */
export interface TradeStats {
  readonly closed: number;
  readonly hitRate: Ratio | null;
  readonly averageWinUsd: Usd | null;
  readonly averageLossUsd: Usd | null;
  readonly expectancyUsd: Usd | null;
  readonly expectancyR: number | null;
  readonly profitFactor: number | null;
  readonly netPnlUsd: Usd;
  readonly feesUsd: Usd;
}

export interface SharpeEstimate {
  /** Null with fewer than two daily returns or zero variance. */
  readonly annualised: number | null;
  /** Number of daily returns. */
  readonly n: number;
  /** sqrt((1 + S_d² / 2) / n) × sqrt(252), S_d the daily Sharpe. */
  readonly standardError: number | null;
}

export interface ReporterCrossCheck {
  readonly date: SessionDate;
  readonly differences: readonly {
    readonly figure: "closed-trades" | "hit-rate" | "expectancy" | "profit-factor" | "cumulative-return" | "max-drawdown" | "sharpe";
    readonly reporter: number | null;
    readonly dashboard: number | null;
    readonly cause: "duplicate-exit" | "gross-vs-net" | "unexplained";
  }[];
}

// ── 7. Trade table ──────────────────────────────────────────────────────────────────────────────

export interface TradesView {
  /** Newest first. Open positions included, with `exit: null`. */
  readonly rows: readonly Trade[];
  /** Σ gross P&L − Δ equity per closed session, the reconciled fee total. */
  readonly reconciliation: readonly {
    readonly date: SessionDate;
    readonly grossPnlUsd: Usd;
    readonly equityChangeUsd: Usd;
    readonly feesUsd: Usd;
    readonly filledOrders: number;
  }[];
}

// ── 8. Agent pipeline ───────────────────────────────────────────────────────────────────────────

export interface PipelineView {
  /** Newest day first, runs in start order within a day. Setup checks are included and marked by `provenance`. */
  readonly days: readonly {
    readonly date: SessionDate;
    readonly runs: readonly Run[];
    readonly failed: number;
    readonly credits: number;
    readonly activeSeconds: number;
  }[];
}

// ── 9. Live positions and open orders ───────────────────────────────────────────────────────────

export interface LiveView {
  /** Time of the Moomoo results inside the latest Watchdog session. Null when none has been mirrored. */
  readonly asOf: Instant | null;
  readonly runId: RunId | null;
  readonly equity: Usd | null;
  readonly positions: readonly LivePosition[];
  /** Orders in phase `working`. */
  readonly openOrders: readonly BrokerOrder[];
}

export interface LivePosition {
  readonly ticker: Ticker;
  /** Negative for a short. */
  readonly qty: number;
  readonly costPrice: number;
  readonly price: number;
  readonly unrealisedPnlUsd: Usd;
  readonly weight: Ratio;
  /** The plan file wins. Order text fills a gap, the same rule as the trading repo's `stops_from_orders.py`. */
  readonly stop: { readonly price: number; readonly source: "plan" | "order-text" } | null;
  /** (price − stop) / price for a long, mirrored for a short. Negative means through the stop. */
  readonly distanceToStop: Ratio | null;
  readonly tradeId: TradeId | null;
}

// ── 10. Per-hop latency ─────────────────────────────────────────────────────────────────────────

/**
 * Milestones of an entry cycle in order. A hop is the interval between two neighbours,
 * so the hop list is derived from this one list.
 */
export const MILESTONES = [
  "session-start",
  "strategist-start",
  "strategist-end",
  "risk-manager-start",
  "risk-manager-end",
  "executor-start",
  "order-sent",
] as const;
export type Milestone = (typeof MILESTONES)[number];

type Each<Tuple, Value> = { readonly [Index in keyof Tuple]: Value };
/** One slot per `MILESTONES` entry, same order. Null for a milestone the run never reached (no proposal, no approval). */
export type MilestoneTimes = Each<typeof MILESTONES, Instant | null>;

export interface Hop {
  readonly from: Milestone;
  readonly to: Milestone;
}

export interface LatencyView {
  /** One per entry or SPY-close run that has a mirrored event log. */
  readonly cycles: readonly {
    readonly runId: RunId;
    readonly cycleId: CycleId | null;
    readonly startedAt: Instant;
    readonly reached: MilestoneTimes;
  }[];
  /** One per hop. `n` is the number of cycles that completed that hop. */
  readonly medians: readonly ({ readonly medianSeconds: number | null; readonly n: number } & Hop)[];
  /** session-start to order-sent, over cycles that sent an order. */
  readonly endToEnd: { readonly medianSeconds: number | null; readonly n: number };
}

// ── 11. Leg invalidation ────────────────────────────────────────────────────────────────────────

export interface LegsView {
  readonly legs: readonly LegState[];
}

export interface LegState {
  readonly leg: Leg;
  readonly closed: number;
  readonly cumulativeR: number;
  readonly expectancyUsd: Usd | null;
  /** Running cumulative R after each closed trade, in exit order. */
  readonly curve: readonly { readonly tradeId: TradeId; readonly cumulativeR: number }[];
  /** `docs/strategy.md`: negative expectancy after fees over at least 20 closed trades. */
  readonly documented: RuleEvaluation;
  /** Cumulative R at or below −3 after at least 5 closed trades. Eight sessions cannot reach 20 trades. */
  readonly reachable: RuleEvaluation;
  /** `invalidated` when either rule fires. `watch` when a rule's sample threshold is unmet but its value test already fails. */
  readonly state: "ok" | "watch" | "invalidated";
}

export interface RuleEvaluation {
  readonly minTrades: number;
  /** The reachable rule's cumulative-R trigger, −3. Null when the rule tests expectancy instead (the documented rule). */
  readonly cumulativeRAtOrBelow: number | null;
  readonly tradesShort: number;
  readonly valueTestFails: boolean;
  readonly fired: boolean;
}

// ── 12. Credit usage ────────────────────────────────────────────────────────────────────────────

export interface CreditsView {
  readonly total: number;
  /** Credits spent by setup-check sessions, included in `total`. */
  readonly setupChecks: number;
  readonly byDay: readonly {
    readonly date: SessionDate;
    readonly credits: number;
    readonly runningTotal: number;
    /** Keyed by the session's coordinator template. */
    readonly byTemplate: Readonly<Partial<Record<AgentRole, number>>>;
  }[];
  /** Keyed by the agent that spent them, from session threads. */
  readonly byAgent: Readonly<Partial<Record<AgentRole, number>>>;
  /** Trading credits ÷ closed trades. */
  readonly perClosedTrade: number | null;
}
