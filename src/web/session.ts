import type { Dashboard } from "../contract/dashboard";
import { instantAtExchangeClock, sessionDateOf, type ExchangeClock, type Instant, type SessionDate, type TradingCalendar } from "../contract/time";

const OPEN_CLOCK = "09:30" as ExchangeClock;
const CLOSE_CLOCK = "16:00" as ExchangeClock;
const HALF_DAY_CLOSE_CLOCK = "13:00" as ExchangeClock;

/**
 * Where the exchange is in its day, with the instant the state ends. `next` is the open for `pre-market` and
 * `closed`, and the close for the two open states. A closed exchange with no later session in the calendar has no next open.
 */
export type SessionState =
  | { readonly kind: "pre-market"; readonly next: Instant }
  | { readonly kind: "open"; readonly next: Instant }
  | { readonly kind: "half-day-open"; readonly next: Instant }
  | { readonly kind: "closed"; readonly next: Instant | null };

/** Pure: the calendar and `now` decide everything. The one rule for market hours, so the chip and the strip cannot disagree. */
export function sessionState(calendar: TradingCalendar, now: Instant): SessionState {
  const date = sessionDateOf(now, calendar);
  if (calendar.sessions.includes(date)) {
    const half = calendar.halfDays.includes(date);
    const opensAt = instantAtExchangeClock(date, OPEN_CLOCK, calendar);
    const closesAt = instantAtExchangeClock(date, half ? HALF_DAY_CLOSE_CLOCK : CLOSE_CLOCK, calendar);
    if (now < opensAt) return { kind: "pre-market", next: opensAt };
    if (now < closesAt) return { kind: half ? "half-day-open" : "open", next: closesAt };
  }
  const upcoming = calendar.sessions.filter((session) => session > date).sort()[0];
  return { kind: "closed", next: upcoming === undefined ? null : instantAtExchangeClock(upcoming, OPEN_CLOCK, calendar) };
}

export function marketIsOpen(now: Instant, calendar: TradingCalendar): boolean {
  const { kind } = sessionState(calendar, now);
  return kind === "open" || kind === "half-day-open";
}

export function daysWithData(doc: Dashboard): ReadonlySet<SessionDate> {
  const days = new Set<SessionDate>();
  const { equity, decisions, pipeline } = doc.features;
  for (const feature of [equity, decisions, pipeline]) {
    if (feature.state === "empty") continue;
    const view = feature.view;
    if (view === null) continue;
    if ("days" in view) for (const day of view.days) days.add(day.date);
  }
  return days;
}

/** The newest session at or before the focus that has anything to show. After midnight the focus is a day with nothing in it yet. */
export function defaultDay(doc: Dashboard): SessionDate | null {
  const withData = daysWithData(doc);
  const latest = doc.calendar.sessions.filter((date) => withData.has(date) && (doc.focus === null || date <= doc.focus)).at(-1);
  return latest ?? doc.focus;
}

export type ChipTone = "live" | "stale" | "closed" | "unreachable";

export interface DataChip {
  readonly tone: ChipTone;
  readonly ageSeconds: number | null;
}

/**
 * The age is the stalest source's, so one source that stopped syncing cannot hide behind a fresh one.
 * A failed poll comes before the market hours: the page cannot know whether newer data exists.
 */
export function dataChip(doc: Dashboard, now: Instant, unreachable: boolean): DataChip {
  const synced = doc.sources.map((source) => source.syncedAt);
  const oldest = synced.some((at) => at === null) ? null : Math.min(...synced.map((at) => at ?? now));
  const ageSeconds = oldest === null ? null : Math.max(0, Math.round((now - oldest) / 1000));
  if (unreachable) return { tone: "unreachable", ageSeconds };
  if (!marketIsOpen(now, doc.calendar)) return { tone: "closed", ageSeconds };
  const failed = doc.sources.some((source) => source.error !== null);
  const fresh = ageSeconds !== null && ageSeconds < 600;
  return { tone: failed || !fresh ? "stale" : "live", ageSeconds };
}
