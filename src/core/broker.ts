/**
 * Owns everything known about Moomoo payloads: numbers as strings, epoch microseconds, bare
 * symbols, the order `text` grammar, the status codes, and the five envelopes an order list
 * arrives in. The same payloads reach the dashboard two ways (a Watchdog session's
 * `agent.mcp_tool_result` text, and `watchdog/<stamp>/orders.json`), and both go through here.
 *
 * Masking starts here: these readers never copy an account id, so no type downstream has one.
 */

import { z } from "zod";
import { instantFromEpochMicros, parseSessionDate, type Instant, type SessionDate } from "../contract/time";
import { LEGS, type BrokerOrder, type CycleId, type OrderId, type OrderStatus, type OrderTag, type RunId, type Ticker, type Usd } from "../contract/vocabulary";
import type { Issue, Parsed } from "./issues";
import { idText, numeric } from "./wire";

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

const orderSchema = z.object({
  order_id: idText,
  symbol: z.string(),
  side: z.union([z.number(), z.string()]),
  status: z.union([z.number(), z.string()]),
  qty: numeric,
  cum_qty: numeric.nullish(),
  price: numeric.nullish().catch(null),
  avg_fill_price: numeric.nullish().catch(null),
  create_time: idText,
  update_time: idText.nullish().catch(null),
  text: z.string().nullish().catch(null),
});

const ordersArray = z.array(z.unknown());
/** The shape Moomoo returns. Every other envelope was rewritten by an agent before it was saved. */
const canonicalEnvelope = z.object({ ret_code: z.number(), data: z.object({ orders: ordersArray }), pagination: z.unknown() });
const orderEnvelope = z.union([
  z.object({ ret_code: z.number().optional(), data: z.object({ orders: ordersArray }) }),
  z.object({ orders: ordersArray }),
]);

const BUY_SIDES = new Set(["1", "4", "BUY", "BUY_BACK"]);
const SELL_SIDES = new Set(["2", "3", "SELL", "SELL_SHORT"]);
const KNOWN_STATUS_CODES = new Set([0, 1, 2, 3, 4, 5, 6, 7]);

function orderStatus(raw: number | string): { status: OrderStatus; known: boolean } {
  const code = typeof raw === "number" ? raw : /^\d+$/.test(raw) ? Number(raw) : -1;
  const phase: OrderStatus["phase"] = code === 4 ? "filled" : code >= 5 && code <= 7 ? "closed-unfilled" : "working";
  return { status: { code, phase }, known: KNOWN_STATUS_CODES.has(code) };
}

/**
 * `sim_trade_history_order_list`, in any of the envelopes seen so far:
 *   { ret_code, ret_msg, data: { orders }, pagination }     { ret_code, ret_msg, data: { orders } }
 *   { data: { orders } }                                    { orders, pagination }      { orders }
 * Orders tagged `setup-check` are returned, so the pipeline can show them, and are excluded by `books.ts`.
 * `where` names the payload's location for issues.
 */
export function readOrderList(raw: unknown, where: string): Parsed<readonly BrokerOrder[]> {
  const envelope = orderEnvelope.safeParse(raw);
  if (!envelope.success || ("ret_code" in envelope.data && envelope.data.ret_code !== undefined && envelope.data.ret_code !== 0)) {
    return { value: [], issues: [{ code: "broker.unreadable-payload", where }] };
  }
  const issues: Issue[] = [];
  if (!canonicalEnvelope.safeParse(raw).success) issues.push({ code: "broker.order-envelope-variant", where });
  const rows = "data" in envelope.data ? envelope.data.data.orders : envelope.data.orders;
  const orders: BrokerOrder[] = [];
  let unprefixed = false;
  for (const row of rows) {
    const parsed = orderSchema.safeParse(row);
    const ticker = parsed.success ? readTicker(parsed.data.symbol) : null;
    const createdAt = parsed.success ? instantFromEpochMicros(parsed.data.create_time) : null;
    const sideText = parsed.success ? String(parsed.data.side).toUpperCase() : "";
    const side = BUY_SIDES.has(sideText) ? "buy" : SELL_SIDES.has(sideText) ? "sell" : null;
    if (!parsed.success || ticker === null || createdAt === null || side === null) {
      issues.push({ code: "broker.unreadable-order", where });
      continue;
    }
    const order = parsed.data;
    if (!order.symbol.startsWith("US.")) unprefixed = true;
    const { status, known } = orderStatus(order.status);
    if (!known) issues.push({ code: "broker.unknown-order-status", where: `${where}#${order.order_id}` });
    const tag = readOrderText(order.text ?? null);
    if (tag.kind === "setup-check") issues.push({ code: "broker.setup-check-order", where: `${where}#${order.order_id}` });
    const filledQty = order.cum_qty ?? (status.phase === "filled" ? order.qty : 0);
    orders.push({
      id: order.order_id as OrderId,
      ticker,
      side,
      status,
      qty: order.qty,
      filledQty,
      limitPrice: order.price ?? null,
      avgFillPrice: filledQty > 0 ? (order.avg_fill_price ?? null) : null,
      createdAt,
      updatedAt: order.update_time === null || order.update_time === undefined ? null : instantFromEpochMicros(order.update_time),
      tag,
    });
  }
  if (unprefixed) issues.push({ code: "broker.unprefixed-symbol", where });
  return { value: orders, issues };
}

const cashSchema = z.object({
  ret_code: z.number().optional(),
  data: z.object({
    total_asset: numeric,
    balance: numeric.nullish().catch(null),
    cash: numeric.nullish().catch(null),
    long_mv: numeric.nullish().catch(null),
    short_mv: numeric.nullish().catch(null),
  }),
});

/** `sim_trade_cash_info`. Null when `ret_code` is not 0 or the totals are missing. */
export function readCashInfo(
  raw: unknown,
  where: string,
): Parsed<{ readonly equity: Usd; readonly cash: Usd; readonly longMv: Usd; readonly shortMv: Usd } | null> {
  const parsed = cashSchema.safeParse(raw);
  if (!parsed.success || (parsed.data.ret_code !== undefined && parsed.data.ret_code !== 0)) {
    return { value: null, issues: [{ code: "broker.unreadable-payload", where }] };
  }
  const { total_asset, balance, cash, long_mv, short_mv } = parsed.data.data;
  return {
    value: { equity: total_asset, cash: cash ?? balance ?? 0, longMv: long_mv ?? 0, shortMv: short_mv ?? 0 },
    issues: [],
  };
}

const positionSchema = z.object({
  symbol: z.string(),
  qty: numeric,
  cur_price: numeric.nullish().catch(null),
  nominal_price: numeric.nullish().catch(null),
  cost_price: numeric.nullish().catch(null),
  unrealized_profit: numeric.nullish().catch(null),
  profit: numeric.nullish().catch(null),
  position_side: z.string().nullish().catch(null),
});
const positionListSchema = z.object({ ret_code: z.number().optional(), data: z.object({ positions: z.array(z.unknown()) }) });

/** `sim_trade_position_list`, without the qty "0" rows. */
export function readPositionList(raw: unknown, where: string): Parsed<readonly HeldPosition[]> {
  const parsed = positionListSchema.safeParse(raw);
  if (!parsed.success || (parsed.data.ret_code !== undefined && parsed.data.ret_code !== 0)) {
    return { value: [], issues: [{ code: "broker.unreadable-payload", where }] };
  }
  const issues: Issue[] = [];
  const positions: HeldPosition[] = [];
  for (const row of parsed.data.data.positions) {
    const position = positionSchema.safeParse(row);
    const ticker = position.success ? readTicker(position.data.symbol) : null;
    const price = position.success ? (position.data.cur_price ?? position.data.nominal_price) : null;
    if (!position.success || ticker === null || price === null || price === undefined) {
      issues.push({ code: "broker.unreadable-payload", where });
      continue;
    }
    const { qty, cost_price, unrealized_profit, profit, position_side } = position.data;
    if (qty === 0) continue;
    const short = qty < 0 || position_side?.toUpperCase() === "SHORT";
    positions.push({
      ticker,
      qty: short ? -Math.abs(qty) : qty,
      price,
      costPrice: cost_price === null || cost_price === undefined || cost_price === 0 ? null : cost_price,
      unrealisedPnlUsd: unrealized_profit ?? profit ?? null,
    });
  }
  return { value: positions, issues };
}

const ENTRY_TEXT = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})-(US\.[A-Z0-9.]+)-([a-z_]+)(?:\s+stop=(\d+(?:\.\d+)?))?(?:\s+vwap=([01]))?/;
const WATCHDOG_TEXT = /^wd-(\d{4}-\d{2}-\d{2})-(US\.[A-Z0-9.]+)(?:-\d{4})?$/;
const SETUP_TEXT = /^setup test/i;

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
  if (text === null) return { kind: "untagged" };
  const trimmed = text.trim();
  if (SETUP_TEXT.test(trimmed)) return { kind: "setup-check" };
  const entry = ENTRY_TEXT.exec(trimmed);
  const leg = LEGS.find((candidate) => candidate === entry?.[3]);
  if (entry?.[1] !== undefined && entry[2] !== undefined && leg !== undefined) {
    return {
      kind: "entry",
      cycleId: entry[1] as CycleId,
      ticker: entry[2] as Ticker,
      leg,
      stopPrice: entry[4] === undefined ? null : Number(entry[4]),
      vwapExit: entry[5] === "1",
    };
  }
  const close = WATCHDOG_TEXT.exec(trimmed);
  const date = close?.[1] === undefined ? null : parseSessionDate(close[1]);
  if (close?.[2] !== undefined && date !== null) return { kind: "watchdog-close", date, ticker: close[2] as Ticker };
  return { kind: "untagged" };
}

const PLACEHOLDER_SYMBOLS = new Set(["", "-", "NONE", "ALL", "ACCOUNT", "NULL", "N/A"]);
const BARE_SYMBOL = /^[A-Z][A-Z0-9.]{0,9}$/;

/** "TTWO" and "US.TTWO" both become "US.TTWO". Placeholders ("NONE", "ALL", "ACCOUNT", "-") become null. */
export function readTicker(raw: unknown): Ticker | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (PLACEHOLDER_SYMBOLS.has(text.toUpperCase())) return null;
  const bare = text.startsWith("US.") ? text.slice(3) : text;
  return BARE_SYMBOL.test(bare) ? (`US.${bare}` as Ticker) : null;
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
  const stops = new Map<Ticker, { readonly price: number; readonly source: "plan" | "order-text" }>();
  const newestFirst = [...orders].sort((a, b) => b.createdAt - a.createdAt);
  for (const order of newestFirst) {
    if (order.tag.kind !== "entry" || order.tag.stopPrice === null || order.filledQty <= 0) continue;
    if (!stops.has(order.ticker)) stops.set(order.ticker, { price: order.tag.stopPrice, source: "order-text" });
  }
  for (const [ticker, { stopPrice }] of plan) stops.set(ticker, { price: stopPrice, source: "plan" });
  return stops;
}
