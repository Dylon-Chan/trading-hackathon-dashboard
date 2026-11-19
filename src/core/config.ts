/**
 * The trading repo's configuration, as this dashboard needs it.
 *
 * Owner: the trading repo (`config/limits.json`, `config/calendar.json`, `config/strategy.json`,
 * `config/agents.json`, `schedules/schedules.json`, `.qoder-ids.json`, and `START_EQUITY` in
 * `skills/journal/scripts/journal.py`). This repo holds one pinned copy, `trading-config.pin.json`,
 * written by `pnpm config:pin` with the owner's remote URL and commit recorded inside it. That file is
 * the only configuration the running dashboard reads. It is bundled at build time, so a hosted build
 * needs no sibling checkout. `pnpm config:check` fails when a sibling checkout exists and differs from the pin.
 *
 * Not pinned, on purpose: `config/account.json`. The account id is a value to mask, so the engine
 * reads it from the trading repo at start and keeps it out of every committed file.
 */

import type { LimitsVersionRef } from "../contract/dashboard";
import type { Instant, TradingCalendar } from "../contract/time";
import type { AgentRole, Leg, Ratio, RunKind, Usd } from "../contract/vocabulary";

// ── The pin file: wire shapes, copied verbatim from the owner's files ───────────────────────────

/** `config/limits.json`. */
export interface LimitsFile {
  readonly competition: {
    readonly max_single_stock_pct: number;
    readonly max_executed_orders_per_day: number;
    readonly max_positions: number;
    readonly min_price: number;
    readonly min_market_cap: number;
    readonly min_distinct_tickers: number;
    readonly maintenance_margin_long: number;
    readonly maintenance_margin_short: number;
  };
  readonly design: {
    readonly risk_per_trade_pct: number;
    readonly max_position_pct: number;
    readonly max_open_positions: number;
    readonly max_gross_exposure_pct: number;
    readonly daily_loss_stop_pct: number;
    readonly kill_switch_drawdown_pct: number;
    readonly max_orders_per_day: number;
    readonly min_price: number;
    readonly min_stop_distance_pct: number;
    readonly entry_slippage_pct: number;
    readonly flatten_et: string;
    readonly flatten_half_day_et: string;
    readonly entry_window_close_half_day_et?: Readonly<Record<string, string>>;
    readonly min_liquidity_buffer_pct: number;
    readonly entry_windows_et: Readonly<Record<string, readonly [string, string]>>;
  };
}

/** `config/calendar.json`. */
export interface CalendarFile {
  readonly timezone: string;
  readonly sessions: readonly string[];
  readonly half_days: readonly string[];
  readonly closed: readonly string[];
  readonly source?: string;
}

/** One entry of `schedules/schedules.json`. */
export interface ScheduleFile {
  readonly name: string;
  readonly template: string;
  readonly cron: string;
  readonly timeout_ms: number;
  readonly message: string;
}

export interface PinFile {
  readonly schema: 1;
  readonly owner: {
    /** `git remote get-url origin` of the trading repo. */
    readonly repo: string;
    /** HEAD of the trading repo when pinned. Informational: `config:check` compares content, not this. */
    readonly commit: string;
    readonly pinnedAt: string;
  };
  /** `START_EQUITY` in the owner's `journal.py`. */
  readonly startEquity: number;
  readonly calendar: CalendarFile;
  /** Every version of `config/limits.json` from `git log`, oldest first. The last is the version in force now. */
  readonly limits: readonly {
    readonly commit: string;
    /** The commit's committer date, ISO 8601 with the committer's offset. */
    readonly committedAt: string;
    readonly limits: LimitsFile;
  }[];
  /** `config/strategy.json`, verbatim. No feature reads it yet. It is pinned so the strategy shown beside the evidence is the one that ran. */
  readonly strategy: Readonly<Record<string, unknown>>;
  readonly schedules: readonly ScheduleFile[];
  /** `config/agents.json`: the folder is the role, the name is what a template is called in Qoder. */
  readonly agents: readonly { readonly folder: string; readonly name: string }[];
  /** Every spelling an agent may sign with, `name` and `folder` of each agent, mapped to its folder. */
  readonly agentNames: Readonly<Record<string, string>>;
  /** From the owner's git-ignored `.qoder-ids.json`. Ids only, no secret. */
  readonly qoder: {
    readonly memoryStoreId: string;
    readonly templates: Readonly<Record<string, string>>;
    readonly schedules: Readonly<Record<string, string>>;
  };
}

// ── The parsed configuration ────────────────────────────────────────────────────────────────────

export interface Limits {
  readonly design: {
    readonly riskPerTrade: Ratio;
    readonly maxPosition: Ratio;
    readonly maxOpenPositions: number;
    readonly maxGrossExposure: Ratio;
    readonly dailyLossStop: Ratio;
    readonly killSwitchDrawdown: Ratio;
    readonly maxOrdersPerDay: number;
  };
  readonly competition: {
    /** Of the starting balance, not of current equity. */
    readonly maxSingleStock: Ratio;
    readonly maxExecutedOrdersPerDay: number;
    readonly maxPositions: number;
    readonly minDistinctTickers: number;
  };
}

export interface LimitsVersion {
  readonly ref: LimitsVersionRef;
  readonly limits: Limits;
}

export interface TradingConfig {
  readonly owner: { readonly repo: string; readonly commit: string | null; readonly pinnedAt: Instant };
  readonly startEquity: Usd;
  readonly calendar: TradingCalendar;
  /** Oldest first, never empty. */
  readonly limitsHistory: readonly LimitsVersion[];
  /** Every spelling an agent may sign the journal with, mapped to one role. */
  readonly agentNames: Readonly<Record<string, AgentRole>>;
  /** `kind` is parsed from the schedule's message ("Cycle type: entries."). */
  readonly schedules: readonly {
    readonly name: string;
    readonly template: AgentRole;
    readonly kind: RunKind;
    readonly timeoutSeconds: number;
  }[];
  /** Keys of `limits.design.entry_windows_et`. Pinning fails if they differ from `LEGS`. */
  readonly legs: readonly Leg[];
  readonly qoder: {
    readonly memoryStoreId: string;
    readonly templates: Readonly<Record<AgentRole, string>>;
    readonly scheduleIds: Readonly<Record<string, string>>;
  };
}

/** Validates the pinned file. Throws at start-up, since a bad pin is a build defect, not a data defect. */
export function readTradingConfig(pin: unknown): TradingConfig {
  throw new Error("not implemented");
}

/**
 * The limits in force at `at`: the newest version committed at or before it, else the oldest.
 * 17 Nov ran under different limits than 18 Nov, so every figure drawn against a limit goes through this.
 */
export function limitsInForce(config: TradingConfig, at: Instant): LimitsVersion {
  throw new Error("not implemented");
}
