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
import type { Instant, SessionDate } from "../contract/time";
import type { BrokerOrder, DataIssue, Trade, Usd } from "../contract/vocabulary";
import type { AccountObservation } from "./broker";
import type { TradingConfig } from "./config";
import type { Parsed } from "./issues";
import type { Journal, TradingEntry } from "./journal";
import type { RawRuns, RunBook } from "./runs";
import type { StoreFile, StoreState } from "./store";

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
  // windows = setupCheckWindows(raw.runs, config)       session list only, no journal needed
  // store   = readStore(raw.memory, { ...config, setupChecks: windows })   → journal, state
  // runs    = readRuns(raw.runs, { config, journal })   cycle ids and failure halts need the journal
  // account = accountTimeline(journal, state, runs)
  // orders  = union of state.watchdogChecks[].orders and runs.traces[].account.orders, keyed by order id
  // trades  = pairTrades(journal.trading, state, orders)
  // fees    = reconcileFees(trades, state, config.startEquity), then fill feesUsd / netPnlUsd / r on each trade
  // issues  = tallyIssues(all of the above)
  throw new Error("not implemented");
}

// ── helpers, exported so tests reach them ─────────────────────────────────────────────────────────────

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
 *            Matches all three closed trades to the cent. A journaled pnl that differs by more
 *            than a cent is an issue, not a tie-break.
 *   broker = order with the fill's id in `orders`: "confirmed" when qty and avg fill agree, else "differs"
 * A trading EXIT with no ENTER is an issue and makes no trade.
 */
export function pairTrades(
  entries: readonly TradingEntry[],
  state: StoreState,
  orders: readonly BrokerOrder[],
): Parsed<readonly Trade[]> {
  throw new Error("not implemented");
}

/**
 * Journal P&L is gross. Equity is net. On a session that ends flat, the gap is the fees:
 *
 *   fees(date) = Σ gross P&L of trades closed that date − (close − open)
 *   17 Nov: 347.19 − 345.186 = 2.004 over 2 filled orders
 *   18 Nov: −89.733 − (−93.744) = 4.011 over 4 filled orders
 *
 * perOrder = fees / filled orders. A trade is charged perOrder for each of its fills.
 * A session without a close yet carries the last reconciled perOrder ("carried").
 * No reconciled session at all gives zero ("unknown"). Each basis puts a check on the trade.
 * The dashboard holds no fee constant. The broker's equity is the owner.
 */
export function reconcileFees(
  trades: readonly Trade[],
  state: StoreState,
  startEquity: Usd,
): ReadonlyMap<SessionDate, DayFees> {
  throw new Error("not implemented");
}

/**
 * Merges the three sources into one time-ordered list. Nothing is discarded: when two
 * observations fall in the same minute the equity curve prefers broker, then watchdog-file,
 * then journal, and a difference above a cent between fidelities is a
 * "books.broker-differs-from-journal" issue.
 */
export function accountTimeline(journal: Journal, state: StoreState, runs: RunBook): Parsed<readonly AccountObservation[]> {
  throw new Error("not implemented");
}
