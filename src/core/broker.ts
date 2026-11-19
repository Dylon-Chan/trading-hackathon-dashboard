/**
 * Owns everything known about Moomoo payloads: numbers as strings, epoch microseconds, bare
 * symbols, the order `text` grammar, the status codes, and the five envelopes an order list
 * arrives in. The same payloads reach the dashboard two ways (a Watchdog session's
 * `agent.mcp_tool_result` text, and `watchdog/<stamp>/orders.json`), and both go through here.
 *
 * Masking starts here: these readers never copy an account id, so no type downstream has one.
 */

import type { Instant, SessionDate, TradingCalendar } from "../contract/time";
import type { BrokerOrder, OrderTag, RunId, Ticker, Usd } from "../contract/vocabulary";
import type { Parsed } from "./issues";

export interface HeldPosition {
  readonly ticker: Ticker;
  /** Negative for a short. Never zero: Moomoo keeps closed positions in the list with qty "0" and the reader drops them. */
  readonly qty: number;
  readonly price: number;
  readonly costPrice: number | null;
  readonly unrealisedPnlUsd: Usd | null;
}

/**
 * What the account looked like at one moment, at one of three fidelities.
 * Features that need positions narrow on `fidelity`. The equity curve takes all three.
 */
export type AccountObservation =
  /** A Watchdog journal line. About every five minutes. Equity and a position count only. */
  | {
      readonly fidelity: "journal";
      readonly asOf: Instant;
      readonly date: SessionDate;
      readonly equity: Usd;
      readonly openPositions: number | null;
      readonly ordersToday: number | null;
    }
  /** `watchdog/<stamp>/account.json`. Only some runs persist it. Written by the agent from Moomoo results. */
  | {
      readonly fidelity: "watchdog-file";
      readonly asOf: Instant;
      readonly date: SessionDate;
      readonly equity: Usd;
      readonly longMv: Usd;
      readonly shortMv: Usd;
      readonly positions: readonly HeldPosition[];
      readonly ordersToday: number | null;
    }
  /** Raw Moomoo results inside a Watchdog session's event log. The cross-check for the other two. */
  | {
      readonly fidelity: "broker";
      readonly asOf: Instant;
      readonly date: SessionDate;
      readonly runId: RunId;
      readonly equity: Usd;
      readonly cash: Usd;
      readonly longMv: Usd;
      readonly shortMv: Usd;
      readonly positions: readonly HeldPosition[];
      readonly orders: readonly BrokerOrder[];
    };

export type BrokerObservation = Extract<AccountObservation, { readonly fidelity: "broker" }>;

/**
 * `sim_trade_history_order_list`, in any of the envelopes seen so far:
 *   { ret_code, ret_msg, data: { orders }, pagination }     { ret_code, ret_msg, data: { orders } }
 *   { data: { orders } }                                    { orders, pagination }      { orders }
 * Orders tagged `setup-check` are returned, so the pipeline can show them, and are excluded by `books.ts`.
 */
export function readOrderList(raw: unknown, calendar: TradingCalendar): Parsed<readonly BrokerOrder[]> {
  throw new Error("not implemented");
}

/** `sim_trade_cash_info`. Null when `ret_code` is not 0 or the totals are missing. */
export function readCashInfo(
  raw: unknown,
): Parsed<{ readonly equity: Usd; readonly cash: Usd; readonly longMv: Usd; readonly shortMv: Usd } | null> {
  throw new Error("not implemented");
}

/** `sim_trade_position_list`, without the qty "0" rows. */
export function readPositionList(raw: unknown): Parsed<readonly HeldPosition[]> {
  throw new Error("not implemented");
}

/**
 * The order `text` grammar, owned by the trading repo's execution skill:
 *   "<cycle_id>-<US.SYM>-<leg> stop=<price> vwap=<0|1>"   entry
 *   "wd-<date>-<US.SYM>[-<HHMM>]"                         Watchdog close
 *   "setup test …"                                        setup check
 *
 * Known gap: 17 Nov has a one-share SPY order tagged "2026-11-17T09:45-US.SPY-orb stop=200.0 vwap=1".
 * It was a setup check written in the entry grammar, so it reads as an entry. It was cancelled
 * unfilled and makes no trade. It does count toward that day's order total.
 */
export function readOrderText(text: string | null): OrderTag {
  throw new Error("not implemented");
}

/** "TTWO" and "US.TTWO" both become "US.TTWO". Placeholders ("NONE", "ALL", "ACCOUNT", "-") become null. */
export function readTicker(raw: unknown): Ticker | null {
  throw new Error("not implemented");
}

export type StopPlan = ReadonlyMap<Ticker, { readonly stopPrice: number; readonly vwapExit: boolean }>;

/**
 * The stop on file for each ticker. The plan file wins. An entry order's `stop=` fills a gap.
 * Same precedence as the trading repo's `stops_from_orders.py`, so the dashboard shows the stop
 * the Watchdog acts on.
 */
export function stopsOnFile(
  plan: StopPlan,
  orders: readonly BrokerOrder[],
): ReadonlyMap<Ticker, { readonly price: number; readonly source: "plan" | "order-text" }> {
  throw new Error("not implemented");
}
