import type { LimitBound, LimitGauge, LimitId, LimitsView } from "../../contract/dashboard";
import { sessionDateOf } from "../../contract/time";
import type { AccountObservation } from "../broker";
import type { Books } from "../books";
import { accountDate, dayOpenEquity, limitsOn, observationsOn } from "./math";

type Positional = Exclude<AccountObservation, { readonly fidelity: "journal" }>;

const NEAR = 0.9;
const EPSILON = 1e-9;

function largestPosition(observation: Positional): number {
  return Math.max(0, ...observation.positions.map((position) => Math.abs(position.qty * position.price))) / observation.equity;
}

function grossExposure(observation: Positional): number {
  return (observation.longMv + Math.abs(observation.shortMv)) / observation.equity;
}

function statusOf(usage: number | null, sense: LimitGauge["sense"], bounds: readonly LimitBound[]): LimitGauge["status"] {
  if (usage === null || bounds.length === 0) return "unknown";
  const values = bounds.map((bound) => bound.value);
  if (sense === "at-most") {
    if (values.some((value) => usage > value + EPSILON)) return "breached";
    return usage >= NEAR * Math.min(...values) - EPSILON ? "near" : "ok";
  }
  return values.some((value) => usage < value - EPSILON) ? "near" : "ok";
}

/**
 * Feature 4. The gauges describe `accountDate` (the focus date once it has an observation) and use the limits in force at that date's open.
 *   obs = latest observation on the focus date that has positions (broker, else watchdog-file)
 *   largest-position  max |qty × price| / equity
 *                     bounds: design maxPosition; competition maxSingleStock × startEquity / equity
 *   gross-exposure    (longMv + |shortMv|) / equity                     bound: design maxGrossExposure
 *   open-positions    positions.length                                  bounds: design, competition
 *   orders-today      executed (filled or partly filled) orders created on the focus date
 *                     bounds: design maxOrdersPerDay, competition maxExecutedOrdersPerDay
 *   distinct-tickers  distinct tickers over all trades, sense at-least   bound: competition min 3
 *   risk-per-trade    max over focus-date trades of riskUsd / day open   bound: design riskPerTrade
 * peak   = the same formula over every observation of the focus date
 * status = unknown when usage is null; breached past any bound; near at ≥ 90% of the tightest; else ok
 *          at-least: ok once the minimum is met, near while it is still short. A minimum over the whole
 *          competition cannot be breached before the last session.
 */
export function deriveLimits(books: Books): LimitsView {
  const { config } = books;
  const date = accountDate(books);
  const version = limitsOn(date, books);
  const { design, competition } = version.limits;
  const positional = observationsOn(date, books).filter((observation): observation is Positional => observation.fidelity !== "journal");
  const latest = positional.at(-1) ?? null;
  const peakOf = (measure: (observation: Positional) => number): number | null =>
    positional.length === 0 ? null : Math.max(...positional.map(measure));

  const executed = books.orders.filter((order) => order.filledQty > 0 && sessionDateOf(order.createdAt, config.calendar) === date).length;
  const ordersToday = latest === null && executed === 0 ? null : executed;
  const open = dayOpenEquity(date, books);
  const risks = books.trades.filter((trade) => trade.date === date && trade.riskUsd !== null).map((trade) => (trade.riskUsd ?? 0) / open);
  const riskPerTrade = risks.length === 0 ? null : Math.max(...risks);
  const distinctTickers = new Set(books.trades.filter((trade) => trade.date <= date).map((trade) => trade.ticker)).size;
  const equity = latest?.equity ?? open;

  const gauge = (
    id: LimitId,
    unit: LimitGauge["unit"],
    usage: number | null,
    peak: number | null,
    bounds: readonly LimitBound[],
    sense: LimitGauge["sense"] = "at-most",
  ): LimitGauge => ({ id, limitsVersion: version.ref, unit, usage, peak, sense, bounds, status: statusOf(usage, sense, bounds) });

  const gauges: LimitGauge[] = [
    gauge("largest-position", "ratio-of-equity", latest === null ? null : largestPosition(latest), peakOf(largestPosition), [
      { owner: "design", nominal: design.maxPosition, value: design.maxPosition },
      { owner: "competition", nominal: competition.maxSingleStock, value: (competition.maxSingleStock * config.startEquity) / equity },
    ]),
    gauge("gross-exposure", "ratio-of-equity", latest === null ? null : grossExposure(latest), peakOf(grossExposure), [
      { owner: "design", nominal: design.maxGrossExposure, value: design.maxGrossExposure },
    ]),
    gauge("open-positions", "count", latest?.positions.length ?? null, peakOf((observation) => observation.positions.length), [
      { owner: "design", nominal: design.maxOpenPositions, value: design.maxOpenPositions },
      { owner: "competition", nominal: competition.maxPositions, value: competition.maxPositions },
    ]),
    gauge("orders-today", "count", ordersToday, ordersToday, [
      { owner: "design", nominal: design.maxOrdersPerDay, value: design.maxOrdersPerDay },
      { owner: "competition", nominal: competition.maxExecutedOrdersPerDay, value: competition.maxExecutedOrdersPerDay },
    ]),
    gauge(
      "distinct-tickers",
      "count",
      distinctTickers,
      distinctTickers,
      [{ owner: "competition", nominal: competition.minDistinctTickers, value: competition.minDistinctTickers }],
      "at-least",
    ),
    gauge("risk-per-trade", "ratio-of-equity", riskPerTrade, riskPerTrade, [{ owner: "design", nominal: design.riskPerTrade, value: design.riskPerTrade }]),
  ];
  return { asOf: latest?.asOf ?? null, date, gauges };
}
