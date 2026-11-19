/**
 * Time vocabulary. There are two representations and no others.
 *
 *   Instant      a point in time, epoch milliseconds
 *   SessionDate  a calendar date at the exchange, "YYYY-MM-DD"
 *
 * The exchange timezone comes from the trading repo's `config/calendar.json`.
 * Nothing in `contract/` or `core/` calls `Date.now()`, reads the host timezone,
 * or slices an ISO string to get a date. `now` is always a parameter.
 */

declare const brand: unique symbol;
export type Brand<T, Name extends string> = T & { readonly [brand]: Name };

export type Instant = Brand<number, "Instant">;
export type SessionDate = Brand<string, "SessionDate">;
/** "HH:MM" on the exchange clock. For labels and file stamps only, never arithmetic. */
export type ExchangeClock = Brand<string, "ExchangeClock">;

export interface TradingCalendar {
  /** IANA zone, "America/New_York" today. Owner: trading repo `config/calendar.json`. */
  readonly timezone: string;
  readonly sessions: readonly SessionDate[];
  readonly halfDays: readonly SessionDate[];
}

const MS_PER_MINUTE = 60_000;
const ISO_INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(?:(Z)|([+-])(\d{2}):?(\d{2}))$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK = /^(\d{2}):(\d{2})$/;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isCalendarDate(year: number, month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

function toNumber(digits: string | undefined): number {
  return digits === undefined ? 0 : Number(digits);
}

/**
 * Journal `ts_et` and Qoder `processed_at` / `created_at`. Null when the string is not a full ISO instant:
 * a date, a time and an offset or `Z`. Fractions past milliseconds (Qoder sends nanoseconds) are truncated.
 */
export function instantFromIso(iso: string): Instant | null {
  const match = ISO_INSTANT.exec(iso);
  if (match === null) return null;
  const [, year, month, day, hour, minute, second, fraction, utc, sign, offsetHour, offsetMinute] = match;
  const y = toNumber(year);
  const mo = toNumber(month);
  const d = toNumber(day);
  const h = toNumber(hour);
  const mi = toNumber(minute);
  const s = toNumber(second);
  if (!isCalendarDate(y, mo, d) || h > 23 || mi > 59 || s > 59) return null;
  const ms = fraction === undefined ? 0 : Number(fraction.slice(0, 3).padEnd(3, "0"));
  let offsetMinutes = 0;
  if (utc === undefined) {
    const oh = toNumber(offsetHour);
    const om = toNumber(offsetMinute);
    if (oh > 23 || om > 59) return null;
    offsetMinutes = (sign === "-" ? -1 : 1) * (oh * 60 + om);
  }
  return (Date.UTC(y, mo - 1, d, h, mi, s, ms) - offsetMinutes * MS_PER_MINUTE) as Instant;
}

/** Moomoo `create_time` / `update_time`: a decimal string of epoch microseconds. */
export function instantFromEpochMicros(micros: string): Instant | null {
  if (!/^\d{1,19}$/.test(micros)) return null;
  const ms = Math.floor(Number(micros) / 1000);
  return Number.isSafeInteger(ms) ? (ms as Instant) : null;
}

/** The one place a plain number becomes an Instant. Null for NaN and infinities. */
export function instantFromEpochMillis(ms: number): Instant | null {
  return Number.isFinite(ms) ? (Math.trunc(ms) as Instant) : null;
}

interface WallClock {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timezone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timezone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timezone, formatter);
  }
  return formatter;
}

function wallClockOf(at: number, timezone: string): WallClock {
  const parts: Record<string, number> = {};
  for (const part of formatterFor(timezone).formatToParts(at)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  return {
    year: parts["year"] ?? 0,
    month: parts["month"] ?? 0,
    day: parts["day"] ?? 0,
    hour: parts["hour"] ?? 0,
    minute: parts["minute"] ?? 0,
    second: parts["second"] ?? 0,
  };
}

/** Milliseconds the zone's wall clock is ahead of UTC at `at`. */
function zoneOffsetMs(at: number, timezone: string): number {
  const wall = wallClockOf(at, timezone);
  const wallAsUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return wallAsUtc - Math.floor(at / 1000) * 1000;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** The exchange calendar date an instant falls on. The only way to turn an Instant into a SessionDate. */
export function sessionDateOf(at: Instant, calendar: TradingCalendar): SessionDate {
  const wall = wallClockOf(at, calendar.timezone);
  return `${String(wall.year).padStart(4, "0")}-${pad2(wall.month)}-${pad2(wall.day)}` as SessionDate;
}

export function exchangeClockOf(at: Instant, calendar: TradingCalendar): ExchangeClock {
  const wall = wallClockOf(at, calendar.timezone);
  return `${pad2(wall.hour)}:${pad2(wall.minute)}` as ExchangeClock;
}

/** Validates "HH:MM" on a 24-hour clock. */
export function parseExchangeClock(text: string): ExchangeClock | null {
  const match = CLOCK.exec(text);
  if (match === null) return null;
  return toNumber(match[1]) <= 23 && toNumber(match[2]) <= 59 ? (text as ExchangeClock) : null;
}

/**
 * A date and exchange clock, as in the Memory Store folder name `watchdog/2026-11-18T1550`.
 * Handles the DST offset. A wall time the zone skips or repeats resolves to the earlier offset.
 */
export function instantAtExchangeClock(date: SessionDate, clock: ExchangeClock, calendar: TradingCalendar): Instant {
  const dateMatch = ISO_DATE.exec(date);
  const clockMatch = CLOCK.exec(clock);
  if (dateMatch === null || clockMatch === null) {
    throw new RangeError(`not an exchange date and clock: ${date} ${clock}`);
  }
  const wallAsUtc = Date.UTC(
    toNumber(dateMatch[1]),
    toNumber(dateMatch[2]) - 1,
    toNumber(dateMatch[3]),
    toNumber(clockMatch[1]),
    toNumber(clockMatch[2]),
  );
  const firstGuess = wallAsUtc - zoneOffsetMs(wallAsUtc, calendar.timezone);
  return (wallAsUtc - zoneOffsetMs(firstGuess, calendar.timezone)) as Instant;
}

/** Validates the shape and that the day exists. Whether the date is a session is `calendar.sessions.includes`. */
export function parseSessionDate(text: string): SessionDate | null {
  const match = ISO_DATE.exec(text);
  if (match === null) return null;
  return isCalendarDate(toNumber(match[1]), toNumber(match[2]), toNumber(match[3])) ? (text as SessionDate) : null;
}

/**
 * The session the word "today" refers to: the exchange date of `now` when that is a session,
 * otherwise the latest session before it. Null before the first session.
 * Every "today" figure (limits, risk state, live positions) goes through this one function.
 */
export function sessionInFocus(now: Instant, calendar: TradingCalendar): SessionDate | null {
  const today = sessionDateOf(now, calendar);
  let latest: SessionDate | null = null;
  for (const session of calendar.sessions) {
    if (session <= today && (latest === null || session > latest)) latest = session;
  }
  return latest;
}
