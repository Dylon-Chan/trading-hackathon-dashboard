import type { LimitsView } from "../../contract/dashboard";
import type { Books } from "../books";

/**
 * Feature 4. The gauges describe the focus date and use `limitsInForce` at that date's open.
 *   obs = latest observation on the focus date that has positions (broker, else watchdog-file)
 *   largest-position  max |qty × price| / equity
 *                     bounds: design maxPosition; competition maxSingleStock × startEquity / equity
 *   gross-exposure    (longMv + |shortMv|) / equity                     bound: design maxGrossExposure
 *   open-positions    positions.length                                  bounds: design, competition
 *   orders-today      books.orders executed (filled or partly filled) on the focus date
 *                     bounds: design maxOrdersPerDay, competition maxExecutedOrdersPerDay
 *   distinct-tickers  distinct tickers over all trades, sense at-least   bound: competition min 3
 *   risk-per-trade    max over focus-date trades of riskUsd / day open   bound: design riskPerTrade
 * peak   = the same formula over every observation of the focus date
 * status = unknown when usage is null; breached past any bound; near at ≥ 90% of the tightest; else ok
 *          (mirrored for at-least)
 */
export function deriveLimits(books: Books): LimitsView {
  throw new Error("not implemented");
}
