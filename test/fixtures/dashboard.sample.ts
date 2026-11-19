/**
 * A complete, contract-typed `Dashboard` and its `DecisionPage`s, built from the real numbers of the 17 and 18 Nov
 * sessions: closes 100,345.186 and 100,251.442, three closed trades (SHAZ, TTWO, MDLN), 164 runs and 1,405.9 credits,
 * 709 skips. Intraday equity paths, run timings and decision rows are synthetic but anchored to those figures.
 *
 * `sampleScenario(name)` returns one scenario. Served by the dev server at `/?sample` or `/?sample=<name>`.
 * Typed by `src/web/tsconfig.json`, which includes this file, so a contract change breaks the build here.
 */

import type {
  CreditsView,
  Dashboard,
  DecisionDayIndex,
  DecisionPage,
  EquityDay,
  EquitySample,
  FeaturePanels,
  FunnelDay,
  FunnelStage,
  LatencyView,
  LegState,
  LimitBound,
  LimitGauge,
  LimitsVersionRef,
  LiveView,
  MetricsView,
  MilestoneTimes,
  Panel,
  PipelineView,
  ReasonCount,
  RiskView,
  TradeStats,
  TradesView,
} from "../../src/contract/dashboard";
import { FUNNEL_STAGES, LIMIT_IDS, MILESTONES, decisionsPath } from "../../src/contract/dashboard";
import { instantFromIso, type Instant, type SessionDate, type TradingCalendar } from "../../src/contract/time";
import {
  ACTIONS,
  type Action,
  type AgentRole,
  type AgentThread,
  type CycleId,
  type Decision,
  type DecisionId,
  type Fill,
  type HaltKind,
  type Leg,
  type OrderId,
  type Provenance,
  type Run,
  type RunId,
  type RunKind,
  type RunOutcome,
  type Ticker,
  type Trade,
  type UntrustedJson,
  type UntrustedText,
} from "../../src/contract/vocabulary";

export const SAMPLE_NAMES = ["closed", "live", "stale", "error", "empty"] as const;
export type SampleName = (typeof SAMPLE_NAMES)[number];

export interface SampleScenario {
  readonly dashboard: Dashboard;
  readonly decisionPages: readonly DecisionPage[];
  /** The clock the page should believe it is. The dev data layer offsets the browser clock to this instant. */
  readonly now: Instant;
}

// ── constructors ────────────────────────────────────────────────────────────────────────────────

function at(iso: string): Instant {
  const instant = instantFromIso(iso);
  if (instant === null) throw new Error(`not an instant: ${iso}`);
  return instant;
}

/** An exchange wall time on a session, EST (UTC−5): DST ended on 1 Nov 2026. */
function et(date: string, clock: string): Instant {
  return at(`${date}T${clock.length === 5 ? `${clock}:00` : clock}-05:00`);
}

const day = (value: string): SessionDate => value as SessionDate;
const tk = (value: string): Ticker => `US.${value}` as Ticker;
const text = (value: string): UntrustedText => ({ untrusted: value });
const json = (value: unknown): UntrustedJson => ({ untrustedJson: JSON.stringify(value, null, 2) });
const orderId = (value: string): OrderId => value as OrderId;

function rngFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MINUTE = 60_000;
const round = (value: number, places: number): number => {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
};

// ── fixed facts ─────────────────────────────────────────────────────────────────────────────────

const START_EQUITY = 100_000;
const D17 = day("2026-11-17");
const D18 = day("2026-11-18");
const SESSION_DAYS = [D17, D18] as const;

const calendar: TradingCalendar = {
  timezone: "America/New_York",
  sessions: ["2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-27"].map(day),
  halfDays: [day("2026-11-27")],
};

const LIMITS_V1: LimitsVersionRef = { commit: "50726f53eec12a8c70db6516928f2fe3b556089a", committedAt: at("2026-11-17T11:24:03+08:00") };
const LIMITS_V2: LimitsVersionRef = { commit: "956e0bffb1cd75a0a35a6c4e4643e72f5f4b4b1e", committedAt: et("2026-11-18", "08:04:46") };
const LIMITS_FOR: Readonly<Record<string, { readonly version: LimitsVersionRef; readonly dailyStop: number; readonly kill: number }>> = {
  [D17]: { version: LIMITS_V1, dailyStop: 0.01, kill: 0.04 },
  [D18]: { version: LIMITS_V2, dailyStop: 0.03, kill: 0.1 },
};

const CLOSE: Readonly<Record<string, number>> = { [D17]: 100_345.186, [D18]: 100_251.442 };
const OPEN: Readonly<Record<string, number>> = { [D17]: START_EQUITY, [D18]: 100_345.186 };
/** Σ gross − Δ equity per session, from the order fills. */
const FEES: Readonly<Record<string, number>> = { [D17]: 2.004, [D18]: 4.011 };

// ── trades ──────────────────────────────────────────────────────────────────────────────────────

interface TradeSpec {
  readonly date: SessionDate;
  readonly symbol: string;
  readonly leg: Leg;
  readonly qty: number;
  readonly entryAt: Instant;
  readonly entryPrice: number;
  readonly exitAt: Instant;
  readonly exitPrice: number;
  readonly stop: number;
  readonly entryOrder: string;
  readonly exitOrder: string;
  readonly cycleId: string;
  readonly exitReason: string;
  /** Per-share noise of the synthetic mark-to-market path. */
  readonly vol: number;
}

const TRADE_SPECS: readonly TradeSpec[] = [
  {
    date: D17, symbol: "SHAZ", leg: "orb", qty: 142, entryAt: et("2026-11-17", "10:52:13"), entryPrice: 20.545,
    exitAt: et("2026-11-17", "15:51:47"), exitPrice: 22.99, stop: 19.13, entryOrder: "3296638", exitOrder: "3297248",
    cycleId: "2026-11-17T10:45", exitReason: "end-of-day flatten per stop_check", vol: 0.004,
  },
  {
    date: D18, symbol: "TTWO", leg: "orb", qty: 41, entryAt: et("2026-11-18", "11:14:20"), entryPrice: 221.4,
    exitAt: et("2026-11-18", "13:35:02"), exitPrice: 217.675, stop: 215.39, entryOrder: "3299411", exitOrder: "3299702",
    cycleId: "2026-11-18T11:00", exitReason: "price closed below VWAP; exited per stop_check", vol: 0.0014,
  },
  {
    date: D18, symbol: "MDLN", leg: "orb", qty: 248, entryAt: et("2026-11-18", "12:05:33"), entryPrice: 38.766,
    exitAt: et("2026-11-18", "15:52:09"), exitPrice: 39.02, stop: 37.83, entryOrder: "3299525", exitOrder: "3299903",
    cycleId: "2026-11-18T12:00", exitReason: "end-of-day flatten per stop_check; closed 248 at 39.02", vol: 0.003,
  },
];

function buildTrades(asOf: Instant): readonly Trade[] {
  const feeShare = (date: SessionDate): number => {
    const count = TRADE_SPECS.filter((spec) => spec.date === date).length * 2;
    return FEES[date]! / count;
  };
  return TRADE_SPECS.filter((spec) => spec.entryAt <= asOf)
    .map((spec): Trade => {
      const closed = spec.exitAt <= asOf;
      const risk = round(spec.qty * (spec.entryPrice - spec.stop), 3);
      const gross = round((spec.exitPrice - spec.entryPrice) * spec.qty, 3);
      const fees = round(feeShare(spec.date) * 2, 4);
      const net = round(gross - fees, 4);
      const confirmedAt = (orderAt: Instant, price: number, order: string, decisionId: string): Fill => ({
        at: orderAt, price, orderId: orderId(order), decisionId: decisionId as DecisionId, broker: "confirmed",
      });
      return {
        id: `${spec.date}:${tk(spec.symbol)}` as Trade["id"],
        date: spec.date,
        ticker: tk(spec.symbol),
        leg: spec.leg,
        side: "long",
        qty: spec.qty,
        cycleId: spec.cycleId as CycleId,
        entry: confirmedAt(spec.entryAt, spec.entryPrice, spec.entryOrder, `${spec.date}:enter:${spec.symbol}`),
        exit: closed ? confirmedAt(spec.exitAt, spec.exitPrice, spec.exitOrder, `${spec.date}:exit:${spec.symbol}`) : null,
        stopPrice: spec.stop,
        riskUsd: risk,
        grossPnlUsd: closed ? gross : null,
        feesUsd: closed ? fees : null,
        netPnlUsd: closed ? net : null,
        r: closed ? round(net / risk, 4) : null,
        exitReason: closed ? text(spec.exitReason) : null,
        checks: spec.symbol === "MDLN" && closed ? ["exit-logged-twice"] : [],
      };
    })
    .sort((a, b) => b.entry.at - a.entry.at);
}

function statsOf(trades: readonly Trade[]): TradeStats {
  const closed = trades.filter((trade) => trade.netPnlUsd !== null);
  const nets = closed.map((trade) => trade.netPnlUsd ?? 0);
  const wins = nets.filter((value) => value > 0);
  const losses = nets.filter((value) => value < 0);
  const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
  const rs = closed.map((trade) => trade.r ?? 0);
  return {
    closed: closed.length,
    hitRate: closed.length === 0 ? null : wins.length / closed.length,
    averageWinUsd: wins.length === 0 ? null : sum(wins) / wins.length,
    averageLossUsd: losses.length === 0 ? null : sum(losses) / losses.length,
    expectancyUsd: closed.length === 0 ? null : sum(nets) / closed.length,
    expectancyR: closed.length === 0 ? null : sum(rs) / closed.length,
    profitFactor: losses.length === 0 ? null : sum(wins) / -sum(losses),
    netPnlUsd: sum(nets),
    feesUsd: sum(closed.map((trade) => trade.feesUsd ?? 0)),
  };
}

// ── equity ──────────────────────────────────────────────────────────────────────────────────────

/** A random walk pinned at both ends. */
function bridge(from: number, to: number, steps: number, volatility: number, random: () => number): number[] {
  const walk: number[] = [0];
  for (let index = 1; index <= steps; index += 1) walk.push((walk[index - 1] ?? 0) + (random() - 0.5) * 2 * volatility * from);
  const end = walk[steps] ?? 0;
  return walk.map((value, index) => from + (to - from) * (index / steps) + value - end * (index / steps));
}

function buildSamples(date: SessionDate, asOf: Instant): readonly { readonly at: Instant; readonly equity: number }[] {
  const random = rngFrom(date === D17 ? 17 : 18);
  const specs = TRADE_SPECS.filter((spec) => spec.date === date);
  const paths = specs.map((spec) => {
    const steps = Math.max(1, Math.round((spec.exitAt - spec.entryAt) / (5 * MINUTE)));
    return { spec, steps, prices: bridge(spec.entryPrice, spec.exitPrice, steps, spec.vol, random) };
  });
  const orderFee = FEES[date]! / (specs.length * 2);
  const samples: { at: Instant; equity: number }[] = [];
  const first = et(date, "09:35");
  for (let t = first; t <= et(date, "15:55"); t = (t + 5 * MINUTE) as Instant) {
    if (t > asOf) break;
    let equity = OPEN[date]!;
    for (const { spec, steps, prices } of paths) {
      if (t < spec.entryAt) continue;
      equity -= orderFee;
      if (t >= spec.exitAt) {
        equity += (spec.exitPrice - spec.entryPrice) * spec.qty - orderFee;
      } else {
        const index = Math.min(steps, Math.max(0, Math.round((t - spec.entryAt) / (5 * MINUTE))));
        equity += ((prices[index] ?? spec.entryPrice) - spec.entryPrice) * spec.qty;
      }
    }
    samples.push({ at: t, equity: round(equity, 3) });
  }
  return samples;
}

interface EquityBuild {
  readonly days: readonly EquityDay[];
  readonly maxDrawdownIntraday: number;
}

function buildEquity(asOf: Instant): EquityBuild {
  let peak = START_EQUITY;
  let maxDrawdown = 0;
  const days: EquityDay[] = [];
  for (const date of SESSION_DAYS) {
    if (et(date, "09:30") > asOf) break;
    const limits = LIMITS_FOR[date]!;
    const samples: EquitySample[] = buildSamples(date, asOf).map((sample) => {
      peak = Math.max(peak, sample.equity);
      const drawdown = 1 - sample.equity / peak;
      maxDrawdown = Math.max(maxDrawdown, drawdown);
      return { at: sample.at, equity: sample.equity, drawdownFromPeak: round(drawdown, 6) };
    });
    const reported = et(date, "16:20") <= asOf;
    days.push({
      date,
      open: OPEN[date]!,
      close: reported ? CLOSE[date]! : null,
      limitsVersion: limits.version,
      dailyStopLine: round(OPEN[date]! * (1 - limits.dailyStop), 3),
      killLine: round(START_EQUITY * (1 - limits.kill), 3),
      halfDay: false,
      samples,
    });
    if (reported) peak = Math.max(peak, CLOSE[date]!);
  }
  return { days, maxDrawdownIntraday: round(maxDrawdown, 6) };
}

// ── decisions ───────────────────────────────────────────────────────────────────────────────────

interface RowDraft {
  readonly at: Instant;
  readonly agent: AgentRole;
  readonly action: Action;
  readonly ticker: Ticker | null;
  readonly leg: Leg | null;
  readonly cycleId?: string;
  readonly reason: string;
  readonly data?: Readonly<Record<string, unknown>>;
  readonly provenance?: Provenance;
  readonly halt?: HaltKind;
  readonly duplicateOf?: number;
  readonly fill?: { readonly order: string; readonly qty: number; readonly price: number; readonly stop?: number };
  readonly proposal?: { readonly entry: number; readonly stop: number };
}

const AGENT_FILE: Readonly<Record<AgentRole, string>> = {
  orchestrator: "trader-orchestrator", analyst: "trader-analyst", strategist: "trader-strategist",
  "risk-manager": "trader-risk-manager", executor: "trader-executor", watchdog: "watchdog", reporter: "trader-reporter",
};

function rowsFor(date: SessionDate, drafts: readonly RowDraft[]): readonly Decision[] {
  const ordered = drafts.map((draft, index) => ({ draft, index })).sort((a, b) => a.draft.at - b.draft.at || a.index - b.index);
  const ids = new Map<number, DecisionId>();
  const lineOf = new Map<string, number>();
  for (const { draft, index } of ordered) {
    const file = `trader/journal/${date}/${AGENT_FILE[draft.agent]}.jsonl`;
    const line = (lineOf.get(file) ?? 0) + 1;
    lineOf.set(file, line);
    ids.set(index, `${file}#${line}.0` as DecisionId);
  }
  return ordered.map(({ draft, index }): Decision => {
    const common = {
      id: ids.get(index)!,
      at: draft.at,
      date,
      agent: draft.agent,
      ticker: draft.ticker,
      leg: draft.leg,
      cycleId: (draft.cycleId ?? null) as CycleId | null,
      reason: text(draft.reason),
      data: json({ ...(draft.cycleId === undefined ? {} : { cycle_id: draft.cycleId }), ...draft.data }),
      provenance: draft.provenance ?? "trading",
      duplicateOf: draft.duplicateOf === undefined ? null : (ids.get(draft.duplicateOf) ?? null),
    } as const;
    switch (draft.action) {
      case "ENTER":
        return { ...common, action: "ENTER", fill: draft.fill === undefined ? null : { orderId: orderId(draft.fill.order), qty: draft.fill.qty, price: draft.fill.price, limitPrice: round(draft.fill.price * 1.003, 2), stopPrice: draft.fill.stop ?? null, side: "long" } };
      case "EXIT":
        return { ...common, action: "EXIT", fill: draft.fill === undefined ? null : { orderId: orderId(draft.fill.order), qty: draft.fill.qty, price: draft.fill.price, journaledPnlUsd: null, journaledRiskUsd: null } };
      case "PROPOSE":
        return { ...common, action: "PROPOSE", proposal: draft.proposal === undefined ? null : { side: "long", entryRefPrice: draft.proposal.entry, stopPrice: draft.proposal.stop } };
      case "HALT":
      case "KILL_SWITCH":
        return { ...common, action: draft.action, halt: draft.halt ?? "failure" };
      case "SCOUT":
      case "SKIP":
      case "APPROVE":
      case "REJECT":
      case "CANCEL":
      case "NOTE":
        return { ...common, action: draft.action };
    }
  });
}

const ENTRY_CYCLES_18 = ["09:47", "10:00", "10:15", "10:30", "10:45", "11:00", "11:15", "11:30", "11:45", "12:00", "12:15", "12:30", "12:45", "13:00", "13:15", "13:30", "13:45"] as const;
const SKIPS_18: readonly (readonly [string, number])[] = [
  ["outside the top by pre-market activity", 245], ["relative volume below the threshold", 241], ["no pre-market volume", 127],
  ["no breakout yet", 51], ["price already too far past the range", 18], ["ATR too low", 14], ["market cap below USD 500M", 7],
  ["already entered today", 4], ["price below the minimum", 1],
];
const WATCHLIST_18 = ["NVDA", "MU", "NBIS", "AAOI", "TTWO", "MDLN", "AMD", "SNDK", "LLY", "SKHY", "BE", "TJX", "WDC", "SPCX", "CRWV", "AES", "TSM", "COHR", "AVGO", "LITE"];
const WATCHLIST_17 = ["SKHY", "SPCX", "CBRS", "TELWY", "MRSH", "SHAZ", "FPS", "QNT", "AADX", "PURR"];

function skipDrafts(date: SessionDate, cycles: readonly string[], table: readonly (readonly [string, number])[], symbols: readonly string[], leg: Leg): RowDraft[] {
  const drafts: RowDraft[] = [];
  table.forEach(([reason, total], reasonIndex) => {
    const base = Math.floor(total / cycles.length);
    let remainder = total - base * cycles.length;
    cycles.forEach((cycle, cycleIndex) => {
      const extra = remainder > 0 && (cycleIndex + reasonIndex) % 2 === 0 ? 1 : 0;
      remainder -= extra;
      const count = base + extra;
      for (let index = 0; index < count; index += 1) {
        drafts.push({
          at: (et(date, `${cycle}:20`) + ((reasonIndex * 7 + index) % 40) * 1000) as Instant, agent: "strategist", action: "SKIP",
          ticker: tk(symbols[(index + reasonIndex * 3 + cycleIndex) % symbols.length]!), leg, cycleId: `${date}T${cycle}`, reason,
          data: { skip: true },
        });
      }
    });
    // leftover from the alternating rule goes to the last cycle so the table's count is exact
    for (let index = 0; index < remainder; index += 1) {
      drafts.push({
        at: et(date, `${cycles[cycles.length - 1]!}:40`), agent: "strategist", action: "SKIP",
        ticker: tk(symbols[index % symbols.length]!), leg, cycleId: `${date}T${cycles[cycles.length - 1]!}`, reason, data: { skip: true },
      });
    }
  });
  return drafts;
}

function noteDrafts(date: SessionDate, equity: readonly EquitySample[], positions: (time: Instant) => number): RowDraft[] {
  return equity.map((sample) => ({
    at: (sample.at + 40_000) as Instant, agent: "watchdog" as const, action: "NOTE" as const, ticker: null, leg: null,
    reason: positions(sample.at) === 0 ? "Watchdog run: no positions, no open orders, no halt; nothing to close or cancel" : "Watchdog check: no halt, no closes; positions above stop and VWAP",
    data: { total_asset: sample.equity, positions: positions(sample.at), halt: null },
  }));
}

function buildDecisionPages(equity: readonly EquityDay[]): readonly DecisionPage[] {
  const pagesByDate = new Map<SessionDate, RowDraft[]>();

  const d17: RowDraft[] = [
    ...WATCHLIST_17.map((symbol, index): RowDraft => ({
      at: (et(D17, "09:32:10") + index * 400) as Instant, agent: "analyst", action: "SCOUT", ticker: tk(symbol), leg: null,
      reason: `Pre-market candidate ranked ${index + 1} by dollar volume.`, data: { rank: index + 1 },
    })),
    { at: et(D17, "10:01:31"), agent: "orchestrator", action: "HALT", ticker: null, leg: "orb", halt: "failure", reason: "Strategist halted: 15-minute bars missing 09:30 ET opening bar for all candidates; signals.json not produced, cycle stopped without retry." },
    { at: et(D17, "10:16:53"), agent: "orchestrator", action: "HALT", ticker: tk("SPY"), leg: "orb", halt: "failure", reason: "Strategist halted cycle 2026-11-17T10:15: required 09:30 ET opening bars absent (history starts 09:45 ET); signals.json not written." },
    { at: et(D17, "10:47:19"), agent: "strategist", action: "PROPOSE", ticker: tk("SHAZ"), leg: "orb", cycleId: "2026-11-17T10:45", reason: "Stock in play (relative volume 1.81x) broke above its opening range with VWAP confirming.", proposal: { entry: 20.9, stop: 19.13 } },
    { at: et(D17, "10:49:50"), agent: "risk-manager", action: "APPROVE", ticker: tk("SHAZ"), leg: "orb", cycleId: "2026-11-17T10:45", reason: "Script approved orb-US.SHAZ long: qty 142 @ limit 20.9, stop 19.13, risk $248.50, notional $2964.96; all risk and competition limits passed.", data: { qty: 142, limit_price: 20.9, stop_price: 19.13 } },
    { at: et(D17, "10:52:13"), agent: "executor", action: "ENTER", ticker: tk("SHAZ"), leg: "orb", cycleId: "2026-11-17T10:45", reason: "Limit buy fully filled within two minutes.", fill: { order: "3296638", qty: 142, price: 20.545, stop: 19.13 }, data: { order_id: "3296638", qty: 142, avg_fill_price: 20.545, stop_price: 19.13 } },
    { at: et(D17, "12:04:49"), agent: "strategist", action: "PROPOSE", ticker: tk("SPY"), leg: "spy_close", cycleId: "2026-11-17T12:00", reason: "First half hour and rest-of-day returns agree, so the last half hour tends to continue the move.", proposal: { entry: 671.4, stop: 667.9 } },
    { at: et(D17, "15:30:45"), agent: "strategist", action: "HALT", ticker: tk("SPY"), leg: "spy_close", halt: "failure", reason: "Required saved price_1000 missing: no 2026-11-17T10:00 cycle files and no price_1000 in cycle JSON inputs." },
    { at: et(D17, "15:51:47"), agent: "watchdog", action: "EXIT", ticker: tk("SHAZ"), leg: "orb", reason: "end-of-day flatten per stop_check", fill: { order: "3297248", qty: 142, price: 22.99 }, data: { qty: 142, avg_fill_price: 22.99, order_id: "3297248", pnl: 347.19, risk_usd: 200.93 } },
    { at: et(D17, "15:56:02"), agent: "watchdog", action: "HALT", ticker: null, leg: null, halt: "routine", reason: "watchdog end-of-day flatten; no open positions or live orders, nothing to cancel or close" },
    { at: et(D17, "16:20:30"), agent: "reporter", action: "HALT", ticker: null, leg: null, halt: "failure", reason: "Watchdog journal mismatch: the watchdog file holds a risk-manager APPROVE record, not a Watchdog record." },
    { at: et(D17, "11:34:36"), agent: "analyst", action: "HALT", ticker: null, leg: null, halt: "failure", provenance: "setup-check", reason: "Requested scratch output destination is unavailable for this scout run; no screening or watchlist writes performed." },
    { at: et(D17, "11:37:51"), agent: "analyst", action: "HALT", ticker: null, leg: null, halt: "failure", provenance: "setup-check", reason: "Requested scout date 2026-11-18 does not match the market date 2026-11-17; scratch scout stopped before screening." },
    { at: et(D17, "11:48:47"), agent: "strategist", action: "HALT", ticker: null, leg: "orb", halt: "failure", provenance: "setup-check", reason: "Scratch watchlist source is not permitted for this run" },
    ...skipDrafts(D17, ["12:00"], [["first half hour and rest of day disagree", 1]], ["SPY"], "spy_close"),
    ...noteDrafts(D17, equity.find((entry) => entry.date === D17)?.samples.filter((_, index) => index % 2 === 0) ?? [], (time) => (time >= et(D17, "10:52:13") && time < et(D17, "15:51:47") ? 1 : 0)),
  ];
  pagesByDate.set(D17, d17);

  const d18: RowDraft[] = [
    ...WATCHLIST_18.map((symbol, index): RowDraft => ({
      at: (et(D18, "09:21:00") + index * 500) as Instant, agent: "analyst", action: "SCOUT", ticker: tk(symbol), leg: null,
      reason: `Pre-market candidate ranked ${index + 1} by dollar volume.`, data: { rank: index + 1 },
    })),
    { at: et(D18, "09:00:44"), agent: "analyst", action: "HALT", ticker: null, leg: null, halt: "failure", reason: "Required screener cumulative_property sort is unavailable in the registered tool schema; scout stopped before screening." },
    { at: et(D18, "09:01:07"), agent: "orchestrator", action: "HALT", ticker: null, leg: "orb", halt: "failure", cycleId: "2026-11-18T09:00", reason: "Scout cycle 2026-11-18T09:00 halted: analyst reports required screener sort.cumulative_property missing from quote_stock_screen tool schema." },
    { at: et(D18, "10:17:22"), agent: "analyst", action: "HALT", ticker: null, leg: null, halt: "failure", reason: "Market-state feed reports AFTERNOON and 22572 traded seconds, inconsistent with the 10:15 ET cycle; no watchlist written." },
    { at: et(D18, "10:23:52"), agent: "analyst", action: "HALT", ticker: null, leg: null, halt: "failure", reason: "Persisted watchlist differs from ranking output: one dropped symbol US.NVO was omitted; scout incomplete." },
    { at: et(D18, "10:42:21"), agent: "strategist", action: "HALT", ticker: null, leg: "orb", halt: "failure", reason: "Cache persistence symbol mismatch detected; original extracted volume files restored; no further signal processing." },
    { at: et(D18, "11:08:01"), agent: "strategist", action: "PROPOSE", ticker: tk("TTWO"), leg: "orb", cycleId: "2026-11-18T11:00", reason: "Stock in play (relative volume 3.07x) broke above its opening range with VWAP confirming.", proposal: { entry: 221.62, stop: 215.39 } },
    { at: et(D18, "11:11:45"), agent: "risk-manager", action: "APPROVE", ticker: tk("TTWO"), leg: "orb", cycleId: "2026-11-18T11:00", reason: "risk_check approved: qty 41, limit 221.62, stop 215.39, risk 246.41 USD within all limits", data: { qty: 41, limit_price: 221.62, stop_price: 215.39, risk_usd: 246.41 } },
    { at: et(D18, "11:14:20"), agent: "executor", action: "ENTER", ticker: tk("TTWO"), leg: "orb", cycleId: "2026-11-18T11:00", reason: "Verified ticket filled: limit buy 41 @ 221.62, avg fill 221.40, stop 215.39 published before order", fill: { order: "3299411", qty: 41, price: 221.4, stop: 215.39 }, data: { order_id: "3299411", qty: 41, avg_fill_price: 221.4, stop_price: 215.39 } },
    { at: et(D18, "13:35:02"), agent: "watchdog", action: "EXIT", ticker: tk("TTWO"), leg: "orb", reason: "price closed below VWAP; exited per stop_check", fill: { order: "3299702", qty: 41, price: 217.675 }, data: { qty: 41, avg_fill_price: 217.675, order_id: "3299702", pnl: -152.725 } },
    ...["12:00", "12:15", "12:30", "12:45", "13:00", "13:15"].map((cycle): RowDraft => ({
      at: et(D18, `${cycle}:${cycle === "12:00" ? "01" : "20"}`), agent: "strategist", action: "PROPOSE", ticker: tk("MDLN"), leg: "orb", cycleId: `2026-11-18T${cycle}`,
      reason: "Stock in play (relative volume 20.02x) broke above its opening range with VWAP confirming.", proposal: { entry: 38.88, stop: 37.83 },
    })),
    { at: et(D18, "12:03:12"), agent: "risk-manager", action: "APPROVE", ticker: tk("MDLN"), leg: "orb", cycleId: "2026-11-18T12:00", reason: "risk_check approved orb-US.MDLN: qty 248 at limit 38.88, stop 37.83, risk 250.48 USD, within all limits", data: { qty: 248, limit_price: 38.88, stop_price: 37.83, risk_usd: 250.48 } },
    { at: et(D18, "12:05:33"), agent: "executor", action: "ENTER", ticker: tk("MDLN"), leg: "orb", cycleId: "2026-11-18T12:00", reason: "Verified ticket filled: limit buy 248 @ 38.88, avg fill 38.766, stop 37.83 published before order", fill: { order: "3299525", qty: 248, price: 38.766, stop: 37.83 }, data: { order_id: "3299525", qty: 248, avg_fill_price: 38.766, stop_price: 37.83 } },
    ...[["12:17:52", "12:15"], ["12:33:42", "12:30"], ["12:48:15", "12:45"], ["13:02:57", "13:00"], ["13:17:58", "13:15"]].map(([clock, cycle]): RowDraft => ({
      at: et(D18, clock!), agent: "risk-manager", action: "REJECT", ticker: tk("MDLN"), leg: "orb", cycleId: `2026-11-18T${cycle!}`, reason: "already holding this symbol",
    })),
    { at: et(D18, "15:52:09"), agent: "watchdog", action: "EXIT", ticker: tk("MDLN"), leg: "orb", reason: "end-of-day flatten per stop_check; closed 248 at 39.02", fill: { order: "3299903", qty: 248, price: 39.02 }, data: { qty: 248, avg_fill_price: 39.02, order_id: "3299903", pnl: 62.992, risk_usd: 232.128 } },
    { at: et(D18, "15:55:41"), agent: "watchdog", action: "EXIT", ticker: tk("MDLN"), leg: "orb", reason: "end-of-day flatten per stop_check; closed 248 at 39.02", fill: { order: "3299903", qty: 248, price: 39.02 }, duplicateOf: -1, data: { qty: 248, avg_fill_price: 39.02, order_id: "3299903" } },
    { at: et(D18, "15:56:05"), agent: "watchdog", action: "HALT", ticker: null, leg: null, halt: "routine", reason: "end-of-day flatten: flat account, no open orders, nothing to close" },
    ...skipDrafts(D18, ENTRY_CYCLES_18, SKIPS_18, WATCHLIST_18, "orb"),
    ...noteDrafts(D18, equity.find((entry) => entry.date === D18)?.samples ?? [], (time) => (time < et(D18, "11:14:20") || time >= et(D18, "15:52:09") ? 0 : time < et(D18, "12:05:33") ? 1 : time < et(D18, "13:35:02") ? 2 : 1)),
  ];
  pagesByDate.set(D18, d18);

  return [...pagesByDate].map(([date, drafts]) => {
    const linked = drafts.map((draft, index) =>
      draft.duplicateOf === -1 ? { ...draft, duplicateOf: drafts.findIndex((other, otherIndex) => otherIndex !== index && other.action === "EXIT" && other.ticker === draft.ticker && other.at < draft.at) } : draft,
    );
    return { schema: 1, date, rows: rowsFor(date, linked) } satisfies DecisionPage;
  });
}

function indexOf(pages: readonly DecisionPage[]): readonly DecisionDayIndex[] {
  return [...pages]
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .map((page) => {
      const byAction = Object.fromEntries(ACTIONS.map((action) => [action, 0])) as Record<Action, number>;
      for (const row of page.rows) byAction[row.action] += 1;
      return { date: page.date, resource: decisionsPath(page.date), total: page.rows.length, byAction, setupChecks: page.rows.filter((row) => row.provenance === "setup-check").length };
    });
}

// ── runs ────────────────────────────────────────────────────────────────────────────────────────

interface RunDraft {
  readonly date: SessionDate;
  readonly clock: string;
  readonly kind: RunKind;
  readonly schedule: string;
  readonly template: AgentRole;
  readonly weight: number;
  readonly provenance?: Provenance;
  readonly outcome?: "ok" | "halted" | "terminated";
  readonly children?: readonly AgentRole[];
  readonly seconds: number;
  readonly cycle?: string;
}

function watchdogDrafts(date: SessionDate, from: string, to: string, stepMinutes: number, extra: readonly string[] = []): RunDraft[] {
  const [fromHour, fromMinute] = from.split(":").map(Number) as [number, number];
  const [toHour, toMinute] = to.split(":").map(Number) as [number, number];
  const clocks: string[] = [];
  for (let minutes = fromHour * 60 + fromMinute; minutes <= toHour * 60 + toMinute; minutes += stepMinutes) {
    clocks.push(`${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`);
  }
  return [...clocks, ...extra].map((clock) => ({
    date, clock, kind: "watchdog", schedule: clock >= "15:50" ? "trader-watchdog-flatten" : clock < "11:30" ? "trader-watchdog-morning" : "trader-watchdog",
    template: "watchdog", weight: 3.2, seconds: 38 + (Number(clock.slice(3)) % 7) * 6,
  }));
}

/** Cycles that ended in an order. Their runs reach the Executor. */
const ORDER_CYCLES: ReadonlySet<string> = new Set(["2026-11-17T10:45", "2026-11-18T11:00", "2026-11-18T12:00"]);
/** Cycles whose Strategist or Analyst logged a failure HALT. */
const HALTED_CYCLES: ReadonlySet<string> = new Set(["2026-11-17T10:00", "2026-11-17T10:15", "2026-11-18T10:15", "2026-11-18T10:30"]);

function entriesDrafts(date: SessionDate, clocks: readonly string[]): RunDraft[] {
  const proposals = new Set(date === D18 ? ["11:00", "12:00", "12:15", "12:30", "12:45", "13:00", "13:15"] : ["10:45", "12:00"]);
  return clocks.map((clock): RunDraft => {
    const ordered = ORDER_CYCLES.has(`${date}T${clock}`);
    return {
      date, clock, kind: "entries", template: "orchestrator", weight: ordered ? 14 : proposals.has(clock) ? 10 : 6.5,
      schedule: clock === "09:47" ? "trader-entries-open" : clock < "11:00" ? "trader-entries-10" : clock < "12:00" ? (clock === "11:30" || clock === "11:45" ? "trader-entries-1130" : "trader-entries-11") : "trader-entries-12",
      children: ordered ? ["strategist", "risk-manager", "executor"] : proposals.has(clock) ? ["strategist", "risk-manager"] : ["strategist"],
      ...(HALTED_CYCLES.has(`${date}T${clock}`) ? { outcome: "halted" as const } : {}),
      seconds: ordered ? 188 : proposals.has(clock) ? 142 : 96, cycle: `${date}T${clock}`,
    };
  });
}

function runDrafts(): readonly RunDraft[] {
  const setup = (clock: string, template: AgentRole, title: string): RunDraft => ({ date: D17, clock, kind: "unknown", schedule: title, template, weight: 7, provenance: "setup-check", outcome: "terminated", seconds: 70 });
  return [
    { date: D17, clock: "09:00", kind: "scout", schedule: "trader-scout", template: "orchestrator", weight: 36, outcome: "terminated", children: ["analyst"], seconds: 1180 },
    { date: D17, clock: "09:30", kind: "prepare", schedule: "trader-prepare", template: "orchestrator", weight: 22, children: ["analyst"], seconds: 540 },
    ...entriesDrafts(D17, ["09:47", "10:00", "10:15", "10:30", "10:45", "11:00", "11:15", "11:30", "11:45", "12:00", "12:15"]),
    { date: D17, clock: "15:30", kind: "spy_close", schedule: "trader-spy-close", template: "orchestrator", weight: 12, outcome: "halted", children: ["strategist"], seconds: 150, cycle: "2026-11-17T15:30" },
    ...watchdogDrafts(D17, "09:35", "15:55", 10, ["15:51", "15:56"]),
    { date: D17, clock: "16:20", kind: "report", schedule: "trader-eod-report", template: "reporter", weight: 6, seconds: 108 },
    setup("11:30", "reporter", "check1-reporter-visibility"), setup("11:34", "analyst", "check2-scout-alone"), setup("11:37", "analyst", "check2 scout alone (retry)"),
    setup("11:44", "strategist", "check3-tool-isolation"), setup("11:48", "executor", "check1-write-persistence"), setup("11:52", "executor", "diag-write-persistence"),
    setup("12:01", "reporter", "check1-memory-timing-reporter"), setup("12:08", "executor", "check1-memory-timing-executor"), setup("12:14", "watchdog", "check5 watchdog"),
    { date: D18, clock: "09:00", kind: "scout", schedule: "trader-scout", template: "orchestrator", weight: 36, outcome: "halted", children: ["analyst"], seconds: 160 },
    { date: D18, clock: "09:20", kind: "scout", schedule: "trader-scout-retry", template: "orchestrator", weight: 34, children: ["analyst"], seconds: 610 },
    { date: D18, clock: "09:30", kind: "prepare", schedule: "trader-prepare", template: "orchestrator", weight: 22, children: ["analyst"], seconds: 480 },
    ...entriesDrafts(D18, ENTRY_CYCLES_18),
    { date: D18, clock: "15:30", kind: "spy_close", schedule: "trader-spy-close", template: "orchestrator", weight: 12, children: ["strategist"], seconds: 140, cycle: "2026-11-18T15:30" },
    ...watchdogDrafts(D18, "09:35", "15:55", 5),
    { date: D18, clock: "16:20", kind: "report", schedule: "trader-eod-report", template: "reporter", weight: 6, seconds: 108 },
  ];
}

const TOTAL_RUNS = 164;
const TOTAL_CREDITS = 1405.9;

function buildRuns(): readonly Run[] {
  const drafts = runDrafts();
  const weightTotal = drafts.reduce((total, draft) => total + draft.weight, 0);
  const scale = TOTAL_CREDITS / weightTotal;
  const credits = drafts.map((draft) => round(draft.weight * scale, 1));
  const drift = round(TOTAL_CREDITS - credits.reduce((total, value) => total + value, 0), 1);
  credits[0] = round((credits[0] ?? 0) + drift, 1);
  const random = rngFrom(164);

  return drafts.map((draft, index): Run => {
    const startedAt = et(draft.date, `${draft.clock}:${String(Math.floor(random() * 20)).padStart(2, "0")}`);
    const endedAt = (startedAt + draft.seconds * 1000) as Instant;
    const runCredits = credits[index] ?? 0;
    const roles: readonly AgentRole[] = [draft.template, ...(draft.children ?? [])];
    let offset = 0;
    const agents = roles.map((agent, position): AgentThread => {
      const coordinator = position === 0;
      const active = coordinator ? Math.round(draft.seconds * 0.35) : Math.round((draft.seconds * 0.65) / Math.max(1, roles.length - 1));
      const threadStart = coordinator ? startedAt : ((startedAt + (8 + offset) * 1000) as Instant);
      if (!coordinator) offset += active + 3;
      return {
        agent, role: coordinator ? "coordinator" : "child", startedAt: threadStart,
        endedAt: coordinator ? endedAt : ((threadStart + active * 1000) as Instant), activeSeconds: active,
        credits: round(runCredits / roles.length, 2),
      };
    });
    const halted = draft.outcome === "halted";
    const outcome: RunOutcome =
      draft.outcome === "terminated"
        ? { kind: "terminated", stopReason: text(draft.provenance === "setup-check" ? "stopped after the setup check completed" : "session timed out after 1200 s") }
        : halted
          ? { kind: "halted", halts: [] }
          : { kind: "ok" };
    return {
      id: `sess_${draft.date.slice(5).replace("-", "")}${String(index).padStart(3, "0")}${draft.kind.slice(0, 2)}` as RunId,
      date: draft.date, startedAt, endedAt, kind: draft.kind, template: draft.template, schedule: draft.provenance === "setup-check" ? null : draft.schedule,
      trigger: draft.provenance === "setup-check" ? "api" : "schedule", provenance: draft.provenance ?? "trading",
      title: text(draft.schedule), outcome, activeSeconds: draft.seconds, credits: runCredits, agents,
      cycleId: (draft.cycle ?? null) as CycleId | null,
    };
  });
}

// ── features ────────────────────────────────────────────────────────────────────────────────────

function funnelDays(): readonly FunnelDay[] {
  const stage = (id: FunnelStage["stage"], records: number, distinct: number, lost: readonly ReasonCount[] = []): FunnelStage => ({ stage: id, records, distinct, lostBefore: lost });
  const reason = (value: string, count: number, leg: Leg | null = "orb"): ReasonCount => ({ reason: text(value), leg, count });
  const stagesOf = (items: readonly FunnelStage[]): readonly FunnelStage[] => FUNNEL_STAGES.map((id) => items.find((item) => item.stage === id)!);
  return [
    {
      date: D18,
      stages: stagesOf([
        stage("scouted", 20, 20, [reason("outside the top by pre-market activity", 379, null)]),
        stage("proposed", 7, 2, SKIPS_18.map(([value, count]) => reason(value, count))),
        stage("approved", 2, 2, [reason("already holding this symbol", 5)]),
        stage("filled", 2, 2),
        stage("exited", 2, 2),
      ]),
    },
    {
      date: D17,
      stages: stagesOf([
        stage("scouted", 10, 10, [reason("outside the top by pre-market activity", 121, null), reason("no pre-market volume", 66, null), reason("market cap below USD 500M", 3, null)]),
        stage("proposed", 2, 2, [reason("first half hour and rest of day disagree", 1, "spy_close")]),
        stage("approved", 1, 1),
        stage("filled", 1, 1),
        stage("exited", 1, 1),
      ]),
    },
  ];
}

function limitGauges(trades: readonly Trade[], focus: SessionDate, peaks: { readonly largest: number; readonly gross: number; readonly count: number }, equity: number): readonly LimitGauge[] {
  const today = trades.filter((trade) => trade.date === focus);
  const held = today.filter((trade) => trade.exit === null);
  const weightOf = (trade: Trade): number => (trade.qty * trade.entry.price) / equity;
  const largest = held.length === 0 ? 0 : Math.max(...held.map(weightOf));
  const gross = held.reduce((total, trade) => total + weightOf(trade), 0);
  const ordersToday = today.reduce((total, trade) => total + (trade.exit === null ? 1 : 2), 0);
  const bound = (owner: LimitBound["owner"], nominal: number, value = nominal): LimitBound => ({ owner, nominal, value });
  const base = { limitsVersion: LIMITS_V2 } as const;
  const status = (usage: number, cap: number): LimitGauge["status"] => (usage >= cap ? "breached" : usage >= cap * 0.8 ? "near" : "ok");
  const byId: Record<(typeof LIMIT_IDS)[number], LimitGauge> = {
    "largest-position": { ...base, id: "largest-position", unit: "ratio-of-equity", usage: round(largest, 4), peak: peaks.largest, sense: "at-most", bounds: [bound("design", 0.38), bound("competition", 0.4, round((0.4 * START_EQUITY) / equity, 4))], status: status(largest, 0.38) },
    "gross-exposure": { ...base, id: "gross-exposure", unit: "ratio-of-equity", usage: round(gross, 4), peak: peaks.gross, sense: "at-most", bounds: [bound("design", 1.4)], status: status(gross, 1.4) },
    "open-positions": { ...base, id: "open-positions", unit: "count", usage: held.length, peak: peaks.count, sense: "at-most", bounds: [bound("design", 8)], status: status(held.length, 8) },
    "orders-today": { ...base, id: "orders-today", unit: "count", usage: ordersToday, peak: ordersToday, sense: "at-most", bounds: [bound("design", 60), bound("competition", 200)], status: status(ordersToday, 60) },
    "distinct-tickers": { ...base, id: "distinct-tickers", unit: "count", usage: new Set(trades.map((trade) => trade.ticker)).size, peak: null, sense: "at-least", bounds: [bound("competition", 3)], status: "ok" },
    "risk-per-trade": { ...base, id: "risk-per-trade", unit: "ratio-of-equity", usage: round(Math.max(0, ...today.map((trade) => (trade.riskUsd ?? 0) / equity)), 5), peak: round(246.41 / 100_345.186, 5), sense: "at-most", bounds: [bound("design", 0.01)], status: "ok" },
  };
  return LIMIT_IDS.map((id) => byId[id]);
}

function medianOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function latencyView(runs: readonly Run[]): LatencyView {
  const random = rngFrom(99);
  const cycles = runs
    .filter((run) => (run.kind === "entries" || run.kind === "spy_close") && run.provenance === "trading")
    .map((run) => {
      const has = (role: AgentRole): boolean => run.agents.some((agent) => agent.agent === role);
      const second = 1000;
      const strategistStart = run.startedAt + Math.round(7 + random() * 5) * second;
      const strategistEnd = strategistStart + Math.round(52 + random() * 40) * second;
      const riskStart = strategistEnd + Math.round(2 + random() * 3) * second;
      const riskEnd = riskStart + Math.round(24 + random() * 18) * second;
      const executorStart = riskEnd + Math.round(2 + random() * 3) * second;
      const orderSent = executorStart + Math.round(20 + random() * 12) * second;
      const sent = has("executor");
      const reached: MilestoneTimes = [
        run.startedAt, has("strategist") ? (strategistStart as Instant) : null, has("strategist") ? (strategistEnd as Instant) : null,
        has("risk-manager") ? (riskStart as Instant) : null, has("risk-manager") ? (riskEnd as Instant) : null,
        has("executor") ? (executorStart as Instant) : null, sent ? (orderSent as Instant) : null,
      ];
      return { runId: run.id, cycleId: run.cycleId, startedAt: run.startedAt, reached };
    });
  const medians = MILESTONES.slice(1).map((to, index) => {
    const from = MILESTONES[index]!;
    const durations = cycles.flatMap((cycle) => {
      const start = cycle.reached[index];
      const end = cycle.reached[index + 1];
      return start === null || start === undefined || end === null || end === undefined ? [] : [(end - start) / 1000];
    });
    return { from, to, medianSeconds: medianOf(durations), n: durations.length };
  });
  const whole = cycles.flatMap((cycle) => (cycle.reached[6] === null || cycle.reached[6] === undefined || cycle.reached[0] === null ? [] : [(cycle.reached[6] - cycle.reached[0]) / 1000]));
  return { cycles, medians, endToEnd: { medianSeconds: medianOf(whole), n: whole.length } };
}

function creditsView(runs: readonly Run[], closedTrades: number): CreditsView {
  const byAgent: Partial<Record<AgentRole, number>> = {};
  for (const run of runs) for (const agent of run.agents) byAgent[agent.agent] = round((byAgent[agent.agent] ?? 0) + agent.credits, 2);
  let running = 0;
  const byDay = SESSION_DAYS.map((date) => {
    const dayRuns = runs.filter((run) => run.date === date);
    const byTemplate: Partial<Record<AgentRole, number>> = {};
    for (const run of dayRuns) byTemplate[run.template] = round((byTemplate[run.template] ?? 0) + run.credits, 1);
    const total = round(dayRuns.reduce((sum, run) => sum + run.credits, 0), 1);
    running = round(running + total, 1);
    return { date, credits: total, runningTotal: running, byTemplate };
  });
  const setup = round(runs.filter((run) => run.provenance === "setup-check").reduce((sum, run) => sum + run.credits, 0), 1);
  const total = round(runs.reduce((sum, run) => sum + run.credits, 0), 1);
  return { total, setupChecks: setup, byDay, byAgent, perClosedTrade: closedTrades === 0 ? null : round((total - setup) / closedTrades, 1) };
}

function pipelineView(runs: readonly Run[]): PipelineView {
  return {
    days: [D18, D17].map((date) => {
      const dayRuns = runs.filter((run) => run.date === date).sort((a, b) => a.startedAt - b.startedAt);
      return {
        date, runs: dayRuns, failed: dayRuns.filter((run) => run.provenance === "trading" && (run.outcome.kind === "terminated" || run.outcome.kind === "halted")).length,
        credits: round(dayRuns.reduce((sum, run) => sum + run.credits, 0), 1), activeSeconds: dayRuns.reduce((sum, run) => sum + run.activeSeconds, 0),
      };
    }),
  };
}

function legState(leg: Leg, trades: readonly Trade[]): LegState {
  const closed = trades.filter((trade) => trade.leg === leg && trade.exit !== null).sort((a, b) => (a.exit?.at ?? 0) - (b.exit?.at ?? 0));
  let cumulative = 0;
  const curve = closed.map((trade) => {
    cumulative = round(cumulative + (trade.r ?? 0), 4);
    return { tradeId: trade.id, cumulativeR: cumulative };
  });
  const expectancy = statsOf(closed).expectancyUsd;
  return {
    leg, closed: closed.length, cumulativeR: cumulative, expectancyUsd: expectancy, curve,
    documented: { minTrades: 20, cumulativeRAtOrBelow: null, tradesShort: Math.max(0, 20 - closed.length), valueTestFails: expectancy !== null && expectancy < 0, fired: false },
    reachable: { minTrades: 5, cumulativeRAtOrBelow: -3, tradesShort: Math.max(0, 5 - closed.length), valueTestFails: closed.length > 0 && cumulative <= -3, fired: closed.length >= 5 && cumulative <= -3 },
    state: "ok",
  };
}

// ── the document ────────────────────────────────────────────────────────────────────────────────

function dataPanel<View>(view: View): Panel<View> {
  return { state: "data", view };
}

interface Build {
  readonly asOf: Instant;
  readonly now: Instant;
  /** When the two sources last synced successfully. */
  readonly syncedAt: Instant;
  readonly sessionsError: "unreachable" | null;
}

function buildDashboard(build: Build): { readonly dashboard: Dashboard; readonly pages: readonly DecisionPage[] } {
  const { asOf } = build;
  const trades = buildTrades(asOf);
  const closed = trades.filter((trade) => trade.exit !== null);
  const equity = buildEquity(asOf);
  const runs = buildRuns().filter((run) => run.startedAt <= asOf);
  const pages = buildDecisionPages(equity.days).map((page) => ({ ...page, rows: page.rows.filter((row) => row.at <= asOf) }));
  const focus = equity.days[equity.days.length - 1]!;
  const focusOpen = focus.open;
  const lastSample = focus.samples[focus.samples.length - 1];
  const equityNow = focus.close ?? lastSample?.equity ?? focusOpen;
  const reported = SESSION_DAYS.filter((date) => equity.days.find((entry) => entry.date === date)?.close != null);
  const returns = reported.map((date) => CLOSE[date]! / OPEN[date]! - 1);
  const meanReturn = returns.reduce((total, value) => total + value, 0) / Math.max(1, returns.length);
  const deviation = returns.length < 2 ? 0 : Math.sqrt(returns.reduce((total, value) => total + (value - meanReturn) ** 2, 0) / (returns.length - 1));
  const dailySharpe = deviation === 0 ? null : meanReturn / deviation;
  const lastClose = reported.length === 0 ? START_EQUITY : CLOSE[reported[reported.length - 1]!]!;
  const closes = [START_EQUITY, ...reported.map((date) => CLOSE[date]!)];
  const closePeak = Math.max(...closes);
  const stats = statsOf(closed);
  const open = trades.filter((trade) => trade.exit === null);
  const held = open[0];

  const halts = pages
    .flatMap((page) => page.rows)
    .filter((row): row is Extract<Decision, { readonly action: "HALT" | "KILL_SWITCH" }> => (row.action === "HALT" || row.action === "KILL_SWITCH") && row.provenance === "trading")
    .sort((a, b) => b.at - a.at)
    .map((row) => ({ decisionId: row.id, kind: row.halt, at: row.at, date: row.date, agent: row.agent, reason: row.reason, cycleId: row.cycleId, runId: null }));

  const watchdog = runs.filter((run) => run.kind === "watchdog" && run.provenance === "trading");
  const lastBeat = watchdog[watchdog.length - 1];
  const nextGrid = ((Math.floor(build.now / (5 * MINUTE)) + 1) * 5 * MINUTE) as Instant;
  const nextDue = build.now < et(D18, "15:55") ? nextGrid : et("2026-11-19", "09:05");
  const pnl = round(equityNow - focusOpen, 3);

  const risk: RiskView = {
    limitsVersion: LIMITS_V2,
    killSwitch: { active: false, reason: text("checks passed"), setAt: at("2026-11-17T14:56:30Z"), setBy: text("setup-checks") },
    day: { date: focus.date, open: focusOpen, equity: equityNow, asOf: lastSample?.at ?? asOf, pnl, pnlRatio: round(pnl / focusOpen, 6), stopAt: 0.03 },
    drawdown: { fromStart: Math.max(0, round(1 - equityNow / START_EQUITY, 6)), killAt: 0.1, fromPeak: round(1 - equityNow / Math.max(closePeak, ...equity.days.flatMap((entry) => entry.samples.map((sample) => sample.equity))), 6) },
    halts,
    heartbeat: {
      lastRunId: lastBeat?.id ?? null, lastBeatAt: lastBeat?.endedAt ?? null, lastOutcome: lastBeat?.outcome.kind ?? null, nextDueAt: nextDue, graceSeconds: 240,
      observedAt: build.syncedAt,
    },
  };

  const metrics: MetricsView = {
    sessions: reported.length,
    cumulativeReturn: round(lastClose / START_EQUITY - 1, 8),
    latestEquity: { equity: equityNow, asOf: lastSample?.at ?? asOf },
    maxDrawdown: { closes: round(Math.max(0, ...closes.map((value, index) => 1 - value / Math.max(...closes.slice(0, index + 1)))), 6), intraday: equity.maxDrawdownIntraday },
    worstDay: reported.map((date) => ({ date, dayReturn: round(CLOSE[date]! / OPEN[date]! - 1, 6) })).sort((a, b) => a.dayReturn - b.dayReturn)[0] ?? null,
    trades: stats,
    sharpe: {
      annualised: dailySharpe === null ? null : round(dailySharpe * Math.sqrt(252), 3),
      n: returns.length,
      standardError: dailySharpe === null ? null : round(Math.sqrt((1 + (dailySharpe ** 2) / 2) / returns.length) * Math.sqrt(252), 3),
    },
    byLeg: [{ leg: "orb", ...statsOf(closed.filter((trade) => trade.leg === "orb")) }, { leg: "spy_close", ...statsOf(closed.filter((trade) => trade.leg === "spy_close")) }],
    reporter: reported.includes(D18)
      ? { date: D18, differences: [
          { figure: "closed-trades", reporter: 4, dashboard: 3, cause: "duplicate-exit" },
          { figure: "hit-rate", reporter: 0.75, dashboard: round(stats.hitRate ?? 0, 4), cause: "duplicate-exit" },
          { figure: "profit-factor", reporter: 3.098, dashboard: round(stats.profitFactor ?? 0, 3), cause: "gross-vs-net" },
        ] }
      : null,
  };

  const live: LiveView = {
    asOf: lastBeat?.endedAt ?? null, runId: lastBeat?.id ?? null, equity: equityNow,
    positions: held === undefined ? [] : [{
      ticker: held.ticker, qty: held.qty, costPrice: held.entry.price, price: 38.91, unrealisedPnlUsd: round((38.91 - held.entry.price) * held.qty, 3),
      weight: round((38.91 * held.qty) / equityNow, 4), stop: { price: held.stopPrice ?? 0, source: "plan" }, distanceToStop: round((38.91 - (held.stopPrice ?? 0)) / 38.91, 4), tradeId: held.id,
    }],
    openOrders: [],
  };

  const peaks = { largest: round((248 * 38.766) / 100_345.186, 4), gross: round((248 * 38.766 + 41 * 221.4) / 100_345.186, 4), count: 2 };
  const tradesView: TradesView = {
    rows: trades,
    reconciliation: SESSION_DAYS.filter((date) => reported.includes(date)).map((date) => {
      const dayTrades = closed.filter((trade) => trade.date === date);
      const gross = round(dayTrades.reduce((total, trade) => total + (trade.grossPnlUsd ?? 0), 0), 3);
      return { date, grossPnlUsd: gross, equityChangeUsd: round(CLOSE[date]! - OPEN[date]!, 3), feesUsd: FEES[date]!, filledOrders: dayTrades.length * 2 };
    }),
  };

  const features: FeaturePanels = {
    equity: dataPanel({ startEquity: START_EQUITY, days: equity.days }),
    funnel: dataPanel({ days: funnelDays() }),
    decisions: dataPanel({ days: indexOf(pages) }),
    limits: dataPanel({ asOf: lastSample?.at ?? asOf, date: focus.date, gauges: limitGauges(trades, focus.date, peaks, equityNow) }),
    risk: dataPanel(risk),
    metrics: dataPanel(metrics),
    trades: dataPanel(tradesView),
    pipeline: dataPanel(pipelineView(runs)),
    live: dataPanel(live),
    latency: dataPanel(latencyView(runs)),
    legs: dataPanel({ legs: [legState("orb", trades), legState("spy_close", trades)] }),
    credits: dataPanel(creditsView(runs, closed.length)),
  };

  const dashboard: Dashboard = {
    schema: 1,
    generatedAt: build.syncedAt,
    focus: focus.date,
    calendar,
    account: { label: "Paper ••16", startEquity: START_EQUITY },
    sources: [
      { source: "memory-store", syncedAt: build.syncedAt, error: null },
      { source: "sessions", syncedAt: build.sessionsError === null ? build.syncedAt : ((build.syncedAt - 31 * MINUTE) as Instant), error: build.sessionsError },
    ],
    configOwner: { repo: "qoder-moomoo-trading-hackathon", commit: LIMITS_V2.commit.slice(0, 7), pinnedAt: at("2026-11-19T03:50:14.792Z"), limitsVersions: [LIMITS_V1, LIMITS_V2] },
    issues: [
      { code: "exit-logged-twice", effect: "absorbed", count: 1, examples: ["2026-11-18:US.MDLN"] },
      { code: "journal-agent-name-variant", effect: "absorbed", count: 11, examples: ["trader-watchdog", "watchdog"] },
    ],
    features,
  };
  return { dashboard, pages };
}

function errored<View>(panel: Panel<View>, source: "sessions"): Panel<View> {
  return { state: "error", source, view: panel.state === "data" ? panel.view : null };
}

function withErrors(dashboard: Dashboard): Dashboard {
  const { features } = dashboard;
  return {
    ...dashboard,
    features: {
      ...features,
      pipeline: errored(features.pipeline, "sessions"),
      credits: errored(features.credits, "sessions"),
      latency: errored(features.latency, "sessions"),
      limits: errored(features.limits, "sessions"),
      risk: errored(features.risk, "sessions"),
      live: { state: "error", source: "sessions", view: null },
    },
  };
}

function emptyDashboard(now: Instant): { readonly dashboard: Dashboard; readonly pages: readonly DecisionPage[] } {
  const empty = { state: "empty" } as const;
  return {
    dashboard: {
      schema: 1, generatedAt: now, focus: null, calendar, account: { label: "Paper ••16", startEquity: START_EQUITY },
      sources: [{ source: "memory-store", syncedAt: now, error: null }, { source: "sessions", syncedAt: now, error: null }],
      configOwner: { repo: "qoder-moomoo-trading-hackathon", commit: LIMITS_V2.commit.slice(0, 7), pinnedAt: now, limitsVersions: [LIMITS_V1, LIMITS_V2] },
      issues: [],
      features: { equity: empty, funnel: empty, decisions: empty, limits: empty, risk: empty, metrics: empty, trades: empty, pipeline: empty, live: empty, latency: empty, legs: empty, credits: empty },
    },
    pages: [],
  };
}

export function sampleScenario(name: SampleName): SampleScenario {
  switch (name) {
    case "closed": {
      const now = et(D18, "16:42");
      return scenario(buildDashboard({ asOf: et(D18, "16:41"), now, syncedAt: et(D18, "16:40"), sessionsError: null }), now);
    }
    case "live": {
      const now = et(D18, "14:08");
      return scenario(buildDashboard({ asOf: et(D18, "14:07"), now, syncedAt: et(D18, "14:07"), sessionsError: null }), now);
    }
    case "stale": {
      const now = et(D18, "14:33");
      return scenario(buildDashboard({ asOf: et(D18, "14:07"), now, syncedAt: et(D18, "14:07"), sessionsError: null }), now);
    }
    case "error": {
      const now = et(D18, "14:08");
      const built = buildDashboard({ asOf: et(D18, "14:07"), now, syncedAt: et(D18, "14:07"), sessionsError: "unreachable" });
      return scenario({ dashboard: withErrors(built.dashboard), pages: built.pages }, now);
    }
    case "empty": {
      const now = at("2026-11-16T14:00:00-05:00");
      return scenario(emptyDashboard(now), now);
    }
  }
}

function scenario(built: { readonly dashboard: Dashboard; readonly pages: readonly DecisionPage[] }, now: Instant): SampleScenario {
  return { dashboard: built.dashboard, decisionPages: built.pages, now };
}

/** The default scenario: the session after the Reporter has run, flat account. */
export const sampleDashboard: Dashboard = sampleScenario("closed").dashboard;
export const sampleDecisionPages: readonly DecisionPage[] = sampleScenario("closed").decisionPages;

export const TOTALS = { runs: TOTAL_RUNS, credits: TOTAL_CREDITS } as const;
