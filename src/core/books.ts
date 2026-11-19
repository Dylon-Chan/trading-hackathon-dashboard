/**
 * The books: everything read from the mirror, joined once.
 *
 * Owns the three joins every feature would otherwise redo and get slightly different:
 *   - ENTER + EXIT + plan + broker orders → `Trade`
 *   - gross P&L against the equity curve  → fees
 *   - journal, Watchdog files and broker results → one account timeline
 *
 * `openBooks` is the only function the engine calls to turn raw mirrored data into domain data.
 * It never throws. Features read `Books` and do no parsing and no joining of their own.
 */

import type { SourceStatus } from "../contract/dashboard";
import { sessionDateOf, sessionInFocus, type Instant, type SessionDate, type TradingCalendar } from "../contract/time";
import type { BrokerOrder, DataIssue, Fill, OrderId, Side, Trade, TradeCheck, TradeId, Usd } from "../contract/vocabulary";
import type { AccountObservation } from "./broker";
import type { TradingConfig } from "./config";
import { tallyIssues, type Issue, type Parsed } from "./issues";
import type { Journal, TradingEntry } from "./journal";
import { readRuns, setupCheckWindows, type RawRuns, type RunBook } from "./runs";
import { readStore, type StoreFile, type StoreState } from "./store";

/** What the mirror hands over. Structural, so `core/` has no import from `node/`. */
export interface RawEvidence {
  readonly memory: readonly StoreFile[];
  readonly runs: RawRuns;
  readonly sources: readonly SourceStatus[];
}

export interface DayFees {
  readonly date: SessionDate;
  readonly grossPnlUsd: Usd;
  /** close − open. Null until the Reporter writes the close. */
  readonly equityChangeUsd: Usd | null;
  readonly filledOrders: number;
  readonly perOrderUsd: Usd;
  readonly basis: "reconciled" | "carried" | "unknown";
}

export interface Books {
  readonly asOf: Instant;
  /** `sessionInFocus(asOf, config.calendar)`. */
  readonly focus: SessionDate | null;
  readonly config: TradingConfig;
  readonly journal: Journal;
  readonly state: StoreState;
  readonly runs: RunBook;
  /** Every account observation at every fidelity, time order. */
  readonly account: readonly AccountObservation[];
  /** Every Moomoo order seen in any Watchdog file or session, latest sighting per order id, setup-check orders removed. */
  readonly orders: readonly BrokerOrder[];
  /** Entry time order. Open trades have `exit: null`. */
  readonly trades: readonly Trade[];
  readonly fees: ReadonlyMap<SessionDate, DayFees>;
  readonly issues: readonly DataIssue[];
  readonly sources: readonly SourceStatus[];
}

export function openBooks(raw: RawEvidence, config: TradingConfig, now: Instant): Books {
  const calendar = config.calendar;
  const windows = setupCheckWindows(raw.runs, config);
  const store = readStore(raw.memory, { calendar, agentNames: config.agentNames, setupChecks: windows });
  const { journal, state } = store.value;
  const runs = readRuns(raw.runs, { config, journal });
  const account = accountTimeline(journal, state, runs.value);
  const orders = mergeOrders(state, runs.value);
  const paired = pairTrades(journal, state, orders);
  const fees = reconcileFees(paired.value, state, config.startEquity, calendar);
  const trades = paired.value.map((trade) => applyFees(trade, fees, calendar));
  return {
    asOf: now,
    focus: sessionInFocus(now, calendar),
    config,
    journal,
    state,
    runs: runs.value,
    account: account.value,
    orders,
    trades,
    fees,
    issues: tallyIssues([...store.issues, ...runs.issues, ...account.issues, ...paired.issues]),
    sources: raw.sources,
  };
}

function mergeOrders(state: StoreState, runs: RunBook): readonly BrokerOrder[] {
  const sightings: { at: Instant; order: BrokerOrder }[] = [];
  for (const check of state.watchdogChecks) for (const order of check.orders) sightings.push({ at: check.at, order });
  for (const run of runs.trading) {
    const observation = runs.traces.get(run.id)?.account;
    if (observation !== null && observation !== undefined) for (const order of observation.orders) sightings.push({ at: observation.asOf, order });
  }
  sightings.sort((a, b) => a.at - b.at);
  const latest = new Map<OrderId, BrokerOrder>();
  for (const { order } of sightings) if (order.tag.kind !== "setup-check") latest.set(order.id, order);
  return [...latest.values()].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
}

const CENT = 0.01;

/**
 * ENTER and EXIT lines share no id, so the join key is (date, ticker). That key is unique because
 * the trading system allows one entry per symbol per day (`docs/risk-controls.md`). A second ENTER
 * for a key is an issue and the first one stands.
 *
 * for each trading ENTER e:
 *   exit   = first trading EXIT with the same key at or after e
 *   stop   = e.stopPrice ?? plan(date)[ticker] ?? entry order's `stop=` tag      (checks record which)
 *   side   = e.side ?? cycle proposal side ?? (stop < fill ? long : short)
 *   leg    = e.decision.leg ?? cycle proposal leg ?? entry order tag leg
 *   risk   = qty × |e.fillPrice − stop|
 *            Reproduces the Watchdog's EXIT figure (142 × 1.415 = 200.93). The 248.50 on APPROVE and
 *            ENTER is sized at the limit price before the fill and is never used for R.
 *   gross  = (exit.fillPrice − e.fillPrice) × qty × (long ? 1 : −1)
 *            A journaled pnl that differs by more than a cent is an issue, not a tie-break.
 *   broker = order with the fill's id in `orders`: "confirmed" when qty and avg fill agree, else "differs"
 * A trading EXIT with no ENTER is an issue and makes no trade. Fees, net P&L and R are filled in later.
 */
export function pairTrades(journal: Journal, state: StoreState, orders: readonly BrokerOrder[]): Parsed<readonly Trade[]> {
  const issues: Issue[] = [];
  const ordersById = new Map(orders.map((order) => [order.id, order]));
  const exits = journal.trading.filter((entry) => entry.decision.action === "EXIT");
  const used = new Set<TradingEntry>();
  const trades: Trade[] = [];
  const seen = new Set<TradeId>();

  const brokerCheck = (orderId: OrderId | null, qty: number, price: number, where: string): Fill["broker"] => {
    const order = orderId === null ? undefined : ordersById.get(orderId);
    if (order === undefined) return "unseen";
    if (order.filledQty === qty && order.avgFillPrice !== null && Math.abs(order.avgFillPrice - price) < 1e-9) return "confirmed";
    issues.push({ code: "books.broker-differs-from-journal", where });
    return "differs";
  };

  for (const entry of journal.trading) {
    const { decision } = entry;
    if (decision.action !== "ENTER" || decision.fill === null || decision.ticker === null) continue;
    const { fill, ticker, date } = { fill: decision.fill, ticker: decision.ticker, date: decision.date };
    const id = `${date}:${ticker}` as TradeId;
    if (seen.has(id)) {
      issues.push({ code: "books.second-entry-same-day", where: decision.id });
      continue;
    }
    const entryOrder = fill.orderId === null ? undefined : ordersById.get(fill.orderId);
    const entryTag = entryOrder?.tag.kind === "entry" ? entryOrder.tag : null;
    const proposal = decision.cycleId === null ? undefined : state.cycles.get(decision.cycleId)?.proposals.find((p) => p.ticker === ticker);
    const leg = decision.leg ?? proposal?.leg ?? entryTag?.leg ?? null;
    if (leg === null) {
      issues.push({ code: "books.entry-without-leg", where: decision.id });
      continue;
    }
    seen.add(id);

    const checks: TradeCheck[] = [];
    const planStop = state.plans.get(date)?.get(ticker)?.stopPrice ?? null;
    let stopPrice = fill.stopPrice ?? planStop;
    if (stopPrice === null && entryTag?.stopPrice !== null && entryTag?.stopPrice !== undefined) {
      stopPrice = entryTag.stopPrice;
      checks.push("stop-recovered-from-order-text");
    }
    if (stopPrice === null) checks.push("no-stop-on-record");
    const side: Side = fill.side ?? proposal?.side ?? (stopPrice !== null && stopPrice > fill.price ? "short" : "long");
    const riskUsd = stopPrice === null ? null : fill.qty * Math.abs(fill.price - stopPrice);

    const exitEntry = exits.find(
      (candidate) =>
        !used.has(candidate) && candidate.decision.ticker === ticker && candidate.decision.date === date && candidate.decision.at >= decision.at,
    );
    let exit: Fill | null = null;
    let grossPnlUsd: Usd | null = null;
    let exitReason: Trade["exitReason"] = null;
    if (exitEntry !== undefined && exitEntry.decision.action === "EXIT" && exitEntry.decision.fill !== null) {
      used.add(exitEntry);
      const exitDecision = exitEntry.decision;
      const exitFill = exitEntry.decision.fill;
      exit = {
        at: exitDecision.at,
        price: exitFill.price,
        orderId: exitFill.orderId,
        decisionId: exitDecision.id,
        broker: brokerCheck(exitFill.orderId, exitFill.qty, exitFill.price, exitDecision.id),
      };
      exitReason = exitDecision.reason;
      grossPnlUsd = (exitFill.price - fill.price) * fill.qty * (side === "long" ? 1 : -1);
      if (exitFill.journaledPnlUsd !== null && Math.abs(exitFill.journaledPnlUsd - grossPnlUsd) > CENT) {
        checks.push("journal-pnl-differs-from-fills");
        issues.push({ code: "books.journal-pnl-differs-from-fills", where: exitDecision.id });
      }
      if (riskUsd !== null && (exitFill.journaledRiskUsd === null || Math.abs(exitFill.journaledRiskUsd - riskUsd) > CENT)) {
        issues.push({ code: "books.risk-recomputed", where: exitDecision.id });
        if (exitFill.journaledRiskUsd !== null) checks.push("journal-risk-differs-from-fill-and-stop");
      }
      if (journal.entries.some((other) => other.decision.duplicateOf === exitDecision.id)) checks.push("exit-logged-twice");
    }

    trades.push({
      id,
      date,
      ticker,
      leg,
      side,
      qty: fill.qty,
      cycleId: decision.cycleId,
      entry: {
        at: decision.at,
        price: fill.price,
        orderId: fill.orderId,
        decisionId: decision.id,
        broker: brokerCheck(fill.orderId, fill.qty, fill.price, decision.id),
      },
      exit,
      stopPrice,
      riskUsd,
      grossPnlUsd,
      feesUsd: null,
      netPnlUsd: null,
      r: null,
      exitReason,
      checks,
    });
  }
  for (const exit of exits) {
    if (!used.has(exit)) issues.push({ code: "books.exit-without-entry", where: exit.decision.id });
  }
  return { value: trades, issues };
}

/**
 * Journal P&L is gross. Equity is net. On a session that ends flat, the gap is the fees:
 *
 *   fees(date) = Σ gross P&L of trades closed that date − (close − open)
 *   17 Nov: 347.19 − 345.186 = 2.004 over 2 filled orders
 *   18 Nov: −89.733 − (−93.744) = 4.011 over 4 filled orders
 *
 * Filled orders are counted from the trades' own fills, not from broker order lists, which can miss
 * a close made after the day's last saved list. perOrder = fees / filled orders. A trade is charged
 * perOrder for each of its fills. A session without a close yet, or one that ended holding a
 * position, carries the last reconciled perOrder ("carried"). No reconciled session at all gives zero
 * ("unknown"). The dashboard holds no fee constant. The broker's equity is the owner.
 */
export function reconcileFees(
  trades: readonly Trade[],
  state: StoreState,
  startEquity: Usd,
  calendar: TradingCalendar,
): ReadonlyMap<SessionDate, DayFees> {
  const exitDate = (trade: Trade): SessionDate | null => (trade.exit === null ? null : sessionDateOf(trade.exit.at, calendar));
  const closes = new Map(state.closes.map(({ date, equity }) => [date, equity]));
  const dates = [...new Set([...trades.flatMap((trade) => [trade.date, exitDate(trade) ?? trade.date]), ...closes.keys()])].sort();
  const fees = new Map<SessionDate, DayFees>();
  let previousClose: Usd | null = null;
  let lastPerOrder: Usd | null = null;
  for (const date of dates) {
    const closedToday = trades.filter((trade) => exitDate(trade) === date);
    const grossPnlUsd = closedToday.reduce((sum, trade) => sum + (trade.grossPnlUsd ?? 0), 0);
    const filledOrders = trades.filter((trade) => trade.date === date).length + closedToday.length;
    const close = closes.get(date) ?? null;
    const open = state.dayOpen.get(date) ?? previousClose ?? startEquity;
    const equityChangeUsd = close === null ? null : close - open;
    const heldOvernight = trades.some((trade) => trade.date <= date && (exitDate(trade) ?? "9999-12-31") > date);
    if (equityChangeUsd !== null && !heldOvernight) {
      const perOrderUsd = filledOrders === 0 ? 0 : (grossPnlUsd - equityChangeUsd) / filledOrders;
      if (filledOrders > 0) lastPerOrder = perOrderUsd;
      fees.set(date, { date, grossPnlUsd, equityChangeUsd, filledOrders, perOrderUsd, basis: "reconciled" });
    } else {
      fees.set(date, { date, grossPnlUsd, equityChangeUsd, filledOrders, perOrderUsd: lastPerOrder ?? 0, basis: lastPerOrder === null ? "unknown" : "carried" });
    }
    if (close !== null) previousClose = close;
  }
  return fees;
}

function applyFees(trade: Trade, fees: ReadonlyMap<SessionDate, DayFees>, calendar: TradingCalendar): Trade {
  if (trade.exit === null || trade.grossPnlUsd === null) return trade;
  const days = [fees.get(trade.date), fees.get(sessionDateOf(trade.exit.at, calendar))];
  const feesUsd = days.reduce((sum, day) => sum + (day?.perOrderUsd ?? 0), 0);
  const netPnlUsd = trade.grossPnlUsd - feesUsd;
  const checks = [...trade.checks];
  if (days.some((day) => day?.basis === "carried")) checks.push("fees-carried-from-earlier-session");
  if (days.some((day) => day === undefined || day.basis === "unknown")) checks.push("fees-unknown");
  return {
    ...trade,
    feesUsd,
    netPnlUsd,
    r: trade.riskUsd === null || trade.riskUsd === 0 ? null : netPnlUsd / trade.riskUsd,
    checks: [...new Set(checks)],
  };
}

const FIDELITY_RANK: Readonly<Record<AccountObservation["fidelity"], number>> = { broker: 0, "watchdog-file": 1, journal: 2 };

/**
 * Merges the three sources into one time-ordered list. Nothing is discarded: when two
 * observations fall in the same minute the equity curve prefers broker, then watchdog-file,
 * then journal, and a difference above a cent between fidelities is a
 * "books.broker-differs-from-journal" issue. Setup-check lines and runs contribute nothing.
 */
export function accountTimeline(journal: Journal, state: StoreState, runs: RunBook): Parsed<readonly AccountObservation[]> {
  const observations: AccountObservation[] = [];
  for (const { decision, account } of journal.trading) {
    if (account === null) continue;
    observations.push({ fidelity: "journal", asOf: decision.at, date: decision.date, ...account });
  }
  for (const check of state.watchdogChecks) if (check.account !== null) observations.push(check.account);
  for (const run of runs.trading) {
    const observation = runs.traces.get(run.id)?.account;
    if (observation !== null && observation !== undefined) observations.push(observation);
  }
  observations.sort((a, b) => a.asOf - b.asOf || FIDELITY_RANK[a.fidelity] - FIDELITY_RANK[b.fidelity]);

  const issues: Issue[] = [];
  const byMinute = new Map<number, AccountObservation[]>();
  for (const observation of observations) {
    const minute = Math.floor(observation.asOf / 60_000);
    byMinute.set(minute, [...(byMinute.get(minute) ?? []), observation]);
  }
  for (const group of byMinute.values()) {
    const best = group[0];
    if (best === undefined) continue;
    const disagrees = group.some((other) => other.fidelity !== best.fidelity && Math.abs(other.equity - best.equity) > CENT);
    if (disagrees) issues.push({ code: "books.broker-differs-from-journal", where: `${best.date} ${new Date(best.asOf).toISOString()}` });
  }
  return { value: observations, issues };
}
