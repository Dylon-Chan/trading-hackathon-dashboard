import { exchangeClockOf, type Instant, type TradingCalendar } from "../../contract/time";

export const OPEN_MINUTES = 9 * 60 + 30;
export const SESSION_MINUTES = 390;

export function minutesOfDay(at: Instant, calendar: TradingCalendar): number {
  const [hour, minute] = exchangeClockOf(at, calendar).split(":").map(Number) as [number, number];
  return hour * 60 + minute;
}

/** 0 at the open and 1 at the close of the session, whatever the clock says outside it. */
export function sessionFraction(at: Instant, calendar: TradingCalendar): number {
  return Math.min(1, Math.max(0, (minutesOfDay(at, calendar) - OPEN_MINUTES) / SESSION_MINUTES));
}
