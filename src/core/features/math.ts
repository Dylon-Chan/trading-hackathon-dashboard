import { instantAtExchangeClock, type ExchangeClock, type Instant, type SessionDate } from "../../contract/time";
import type { AccountObservation } from "../broker";
import type { Books } from "../books";
import { limitsInForce, type LimitsVersion } from "../config";

export function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

export function mean(values: readonly number[]): number | null {
  return values.length === 0 ? null : sum(values) / values.length;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? 0) + upper) / 2;
}

/** n − 1 in the denominator, as the Reporter computes it. Null below two values. */
export function sampleStdev(values: readonly number[]): number | null {
  const average = mean(values);
  if (average === null || values.length < 2) return null;
  return Math.sqrt(sum(values.map((value) => (value - average) ** 2)) / (values.length - 1));
}

/** Largest fall from a running peak, as a ratio of that peak. */
export function maxDrawdown(series: readonly number[]): number {
  let peak = Number.NEGATIVE_INFINITY;
  let worst = 0;
  for (const value of series) {
    peak = Math.max(peak, value);
    if (peak > 0) worst = Math.max(worst, 1 - value / peak);
  }
  return worst;
}

const OPEN = "09:30" as ExchangeClock;

/** The session's opening bell. The instant a day's limits are looked up at. */
export function sessionOpen(date: SessionDate, books: Books): Instant {
  return instantAtExchangeClock(date, OPEN, books.config.calendar);
}

export function limitsOn(date: SessionDate, books: Books): LimitsVersion {
  return limitsInForce(books.config, sessionOpen(date, books));
}

/** The session "today" figures describe: the focus, or the first session before the competition starts. */
export function focusDate(books: Books): SessionDate {
  const date = books.focus ?? books.config.calendar.sessions[0];
  if (date === undefined) throw new Error("the pinned calendar has no sessions");
  return date;
}

/**
 * The newest session up to the focus that the account was observed in, else the focus itself.
 * Before the open the focus session has no observation yet, and yesterday's usage is the evidence.
 */
export function accountDate(books: Books): SessionDate {
  const focus = focusDate(books);
  return books.account.filter((observation) => observation.date <= focus).at(-1)?.date ?? focus;
}

/** `day/<date>.json`, else the previous close, else start equity. */
export function dayOpenEquity(date: SessionDate, books: Books): number {
  const recorded = books.state.dayOpen.get(date);
  if (recorded !== undefined) return recorded;
  const previous = books.state.closes.filter((close) => close.date < date).at(-1);
  return previous?.equity ?? books.config.startEquity;
}

export function observationsOn(date: SessionDate, books: Books): readonly AccountObservation[] {
  return books.account.filter((observation) => observation.date === date);
}

/** Groups in first-seen order. */
export function groupBy<T, K>(items: readonly T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group === undefined) groups.set(k, [item]);
    else group.push(item);
  }
  return groups;
}
