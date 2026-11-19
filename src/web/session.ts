/**
 * Facts the header and the panels derive from the calendar and the clock: whether the market is open,
 * which days have anything to show, how old the data is. Pure functions of the document and `now`.
 */

import type { Dashboard } from "../contract/dashboard";
import { exchangeClockOf, sessionDateOf, type Instant, type SessionDate, type TradingCalendar } from "../contract/time";

const OPEN_CLOCK = "09:30";
const CLOSE_CLOCK = "16:00";
const HALF_DAY_CLOSE_CLOCK = "13:00";

export function marketIsOpen(now: Instant, calendar: TradingCalendar): boolean {
  const date = sessionDateOf(now, calendar);
  if (!calendar.sessions.includes(date)) return false;
  const clock = exchangeClockOf(now, calendar);
  return clock >= OPEN_CLOCK && clock < (calendar.halfDays.includes(date) ? HALF_DAY_CLOSE_CLOCK : CLOSE_CLOCK);
}

/** Sessions that have an equity day, a decision file or runs. The day pills for any other session are disabled. */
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

export type ChipTone = "live" | "stale" | "closed";

export interface DataChip {
  readonly tone: ChipTone;
  /** Seconds since the stalest source last synced. Null when a source has never synced. */
  readonly ageSeconds: number | null;
}

/**
 * Green under ten minutes in market hours, amber when older or when any source failed, grey when the market is closed.
 * The age is the stalest source's, so one source that stopped syncing cannot hide behind a fresh one.
 */
export function dataChip(doc: Dashboard, now: Instant, unreachable: boolean): DataChip {
  const synced = doc.sources.map((source) => source.syncedAt);
  const oldest = synced.some((at) => at === null) ? null : Math.min(...synced.map((at) => at ?? now));
  const ageSeconds = oldest === null ? null : Math.max(0, Math.round((now - oldest) / 1000));
  if (!marketIsOpen(now, doc.calendar)) return { tone: "closed", ageSeconds };
  const failed = unreachable || doc.sources.some((source) => source.error !== null);
  const fresh = ageSeconds !== null && ageSeconds < 600;
  return { tone: failed || !fresh ? "stale" : "live", ageSeconds };
}
