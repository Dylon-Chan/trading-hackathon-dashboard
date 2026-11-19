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

import { z } from "zod";
import type { LimitsVersionRef } from "../contract/dashboard";
import { instantFromIso, parseSessionDate, type Instant, type SessionDate, type TradingCalendar } from "../contract/time";
import { AGENT_ROLES, LEGS, type AgentRole, type Leg, type Ratio, type RunKind, type Usd } from "../contract/vocabulary";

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

const limitsFileSchema = z.object({
  competition: z.object({
    max_single_stock_pct: z.number(),
    max_executed_orders_per_day: z.number(),
    max_positions: z.number(),
    min_distinct_tickers: z.number(),
  }),
  design: z.object({
    risk_per_trade_pct: z.number(),
    max_position_pct: z.number(),
    max_open_positions: z.number(),
    max_gross_exposure_pct: z.number(),
    daily_loss_stop_pct: z.number(),
    kill_switch_drawdown_pct: z.number(),
    max_orders_per_day: z.number(),
    entry_windows_et: z.record(z.string(), z.tuple([z.string(), z.string()])),
  }),
});

const pinSchema = z.object({
  schema: z.literal(1),
  owner: z.object({ repo: z.string(), commit: z.string(), pinnedAt: z.string() }),
  startEquity: z.number().positive(),
  calendar: z.object({ timezone: z.string(), sessions: z.array(z.string()).min(1), half_days: z.array(z.string()) }),
  limits: z.array(z.object({ commit: z.string(), committedAt: z.string(), limits: limitsFileSchema })).min(1),
  schedules: z.array(z.object({ name: z.string(), template: z.string(), timeout_ms: z.number(), message: z.string() })),
  agentNames: z.record(z.string(), z.string()),
  qoder: z.object({
    memoryStoreId: z.string().min(1),
    templates: z.record(z.string(), z.string()),
    schedules: z.record(z.string(), z.string()),
  }),
});

function fail(message: string): never {
  throw new Error(`trading-config.pin.json: ${message}`);
}

function role(name: string): AgentRole {
  return AGENT_ROLES.find((candidate) => candidate === name) ?? fail(`unknown agent ${name}`);
}

function sessionDate(text: string): SessionDate {
  return parseSessionDate(text) ?? fail(`not a date: ${text}`);
}

function instant(text: string): Instant {
  return instantFromIso(text) ?? fail(`not an instant: ${text}`);
}

/** "Cycle type: entries." is how the trading repo's schedules tell the Orchestrator what to run. */
const CYCLE_TYPE = /cycle type:\s*([a-z_]+)/i;

const KIND_BY_CYCLE_TYPE: Readonly<Record<string, RunKind>> = {
  scout: "scout",
  prepare: "prepare",
  entries: "entries",
  spy_close: "spy_close",
};

const KIND_BY_TEMPLATE: Readonly<Record<AgentRole, RunKind>> = {
  orchestrator: "unknown",
  analyst: "unknown",
  strategist: "unknown",
  "risk-manager": "unknown",
  executor: "unknown",
  watchdog: "watchdog",
  reporter: "report",
};

/** The kind a schedule message or a session's first user message names, else the template's kind. */
export function runKindOf(template: AgentRole, message: string | null): RunKind {
  const cycleType = message === null ? undefined : CYCLE_TYPE.exec(message)?.[1]?.toLowerCase();
  return (cycleType === undefined ? undefined : KIND_BY_CYCLE_TYPE[cycleType]) ?? KIND_BY_TEMPLATE[template];
}

function readLimits(file: z.infer<typeof limitsFileSchema>): Limits {
  return {
    design: {
      riskPerTrade: file.design.risk_per_trade_pct,
      maxPosition: file.design.max_position_pct,
      maxOpenPositions: file.design.max_open_positions,
      maxGrossExposure: file.design.max_gross_exposure_pct,
      dailyLossStop: file.design.daily_loss_stop_pct,
      killSwitchDrawdown: file.design.kill_switch_drawdown_pct,
      maxOrdersPerDay: file.design.max_orders_per_day,
    },
    competition: {
      maxSingleStock: file.competition.max_single_stock_pct,
      maxExecutedOrdersPerDay: file.competition.max_executed_orders_per_day,
      maxPositions: file.competition.max_positions,
      minDistinctTickers: file.competition.min_distinct_tickers,
    },
  };
}

/** Validates the pinned file. Throws at start-up, since a bad pin is a build defect, not a data defect. */
export function readTradingConfig(pin: unknown): TradingConfig {
  const parsed = pinSchema.safeParse(pin);
  if (!parsed.success) fail(parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "));
  const file = parsed.data;

  const limitsHistory = file.limits
    .map((version) => ({ ref: { commit: version.commit, committedAt: instant(version.committedAt) }, limits: readLimits(version.limits) }))
    .sort((a, b) => a.ref.committedAt - b.ref.committedAt);
  const latest = file.limits[file.limits.length - 1] ?? fail("no limits version");
  const legs = Object.keys(latest.limits.design.entry_windows_et).map(
    (key) => LEGS.find((leg) => leg === key) ?? fail(`entry window ${key} is not a known leg`),
  );

  const agentNames: Record<string, AgentRole> = {};
  for (const [name, folder] of Object.entries(file.agentNames)) agentNames[name] = role(folder);

  const templates = Object.fromEntries(AGENT_ROLES.map((agent) => [agent, file.qoder.templates[agent] ?? fail(`no template id for ${agent}`)]));

  return {
    owner: { repo: file.owner.repo, commit: file.owner.commit === "" ? null : file.owner.commit, pinnedAt: instant(file.owner.pinnedAt) },
    startEquity: file.startEquity,
    calendar: {
      timezone: file.calendar.timezone,
      sessions: file.calendar.sessions.map(sessionDate).sort(),
      halfDays: file.calendar.half_days.map(sessionDate).sort(),
    },
    limitsHistory,
    agentNames,
    schedules: file.schedules.map((schedule) => {
      const template = agentNames[schedule.template] ?? role(schedule.template);
      return { name: schedule.name, template, kind: runKindOf(template, schedule.message), timeoutSeconds: schedule.timeout_ms / 1000 };
    }),
    legs,
    qoder: {
      memoryStoreId: file.qoder.memoryStoreId,
      templates: templates as Record<AgentRole, string>,
      scheduleIds: file.qoder.schedules,
    },
  };
}

/**
 * The limits in force at `at`: the newest version committed at or before it, else the oldest.
 * Every figure drawn against a limit goes through this, so a past session is judged by the limits it ran under.
 */
export function limitsInForce(config: TradingConfig, at: Instant): LimitsVersion {
  let inForce = config.limitsHistory[0] ?? fail("no limits version");
  for (const version of config.limitsHistory) {
    if (version.ref.committedAt <= at) inForce = version;
  }
  return inForce;
}
