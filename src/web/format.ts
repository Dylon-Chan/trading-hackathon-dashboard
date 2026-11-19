import type { Instant, SessionDate } from "../contract/time";

export const MINUS = "−";
export type SignedFormat = "usd" | "percent" | "r";

const NUMBER_FORMATS = new Map<number, Intl.NumberFormat>();

function numberFormat(places: number): Intl.NumberFormat {
  let format = NUMBER_FORMATS.get(places);
  if (format === undefined) {
    format = new Intl.NumberFormat("en-US", { minimumFractionDigits: places, maximumFractionDigits: places });
    NUMBER_FORMATS.set(places, format);
  }
  return format;
}

/**
 * Half away from zero on the decimal the figure was written in, not on its binary neighbour:
 * 152.725 is stored as 152.72499999999999 and must still print as 152.73.
 */
export function roundTo(value: number, places: number): number {
  const scale = 10 ** places;
  return (Math.sign(value) * Math.round(Number((Math.abs(value) * scale).toPrecision(12)))) / scale;
}

export function formatNumber(value: number, places = 2): string {
  return numberFormat(places).format(Math.abs(roundTo(value, places)));
}

export function formatUsd(value: number, places = 2): string {
  return `${value < 0 ? MINUS : ""}$${formatNumber(value, places)}`;
}

export function formatRatio(value: number, places = 1): string {
  return `${formatNumber(value * 100, places)}%`;
}

export interface SignedText {
  readonly text: string;
  /** What the figure reads as after rounding, so "−0.00%" is never printed. */
  readonly direction: -1 | 0 | 1;
}

export function formatSigned(value: number, format: SignedFormat): SignedText {
  const places = 2;
  const scaled = format === "percent" ? value * 100 : value;
  const rounded = roundTo(scaled, places);
  const direction = rounded > 0 ? 1 : rounded < 0 ? -1 : 0;
  const sign = direction === 1 ? "+" : direction === -1 ? MINUS : "";
  const body = formatNumber(rounded, places);
  switch (format) {
    case "usd":
      return { text: `${sign}$${body}`, direction };
    case "percent":
      return { text: `${sign}${body}%`, direction };
    case "r":
      return { text: `${sign}${body}R`, direction };
  }
}

export function formatSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : String(Math.round(seconds))} s`;
  if (seconds >= 3600) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.round((seconds - hours * 3600) / 60);
    return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} m`;
  }
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds - minutes * 60);
  return rest === 0 ? `${minutes} m` : `${minutes} m ${rest} s`;
}

const pad2 = (value: number): string => String(value).padStart(2, "0");

/**
 * Time left, rounded up so a countdown never shows 0:00:00 while a second remains.
 * "always" writes hours, as a session countdown does. "auto" drops them under an hour, as the next-run countdown does.
 */
export function formatCountdown(milliseconds: number, hours: "always" | "auto" = "always"): string {
  const total = Math.max(0, Math.ceil(milliseconds / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return hours === "always" || h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}

export interface AgeParts {
  /** Null reads as "just now". */
  readonly value: number | null;
  readonly unit: "s" | "min" | "h" | "d";
}

export function ageParts(seconds: number): AgeParts {
  if (seconds < 45) return { value: null, unit: "s" };
  if (seconds < 3600) return { value: Math.max(1, Math.round(seconds / 60)), unit: "min" };
  if (seconds < 86_400) return { value: Math.round(seconds / 3600), unit: "h" };
  return { value: Math.round(seconds / 86_400), unit: "d" };
}

export function formatAge(seconds: number): string {
  const { value, unit } = ageParts(seconds);
  return value === null ? "just now" : `${value} ${unit} ago`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export function formatDay(date: SessionDate): string {
  const month = MONTHS[Number(date.slice(5, 7)) - 1] ?? date.slice(5, 7);
  return `${month} ${String(Number(date.slice(8, 10)))}`;
}

const CLOCKS = new Map<string, Intl.DateTimeFormat>();

export function formatClock(at: Instant, timezone: string, seconds = false): string {
  const key = `${timezone}|${String(seconds)}`;
  let format = CLOCKS.get(key);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      ...(seconds ? { second: "2-digit" } : {}),
      hourCycle: "h23",
    });
    CLOCKS.set(key, format);
  }
  return format.format(at);
}

const WEEKDAYS = new Map<string, Intl.DateTimeFormat>();

/** "Mon 09:30" on the exchange clock, for an instant too far off to count down to. */
export function formatWeekdayClock(at: Instant, timezone: string): string {
  let format = WEEKDAYS.get(timezone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, weekday: "short" });
    WEEKDAYS.set(timezone, format);
  }
  return `${format.format(at)} ${formatClock(at, timezone)}`;
}

export function humanise(code: string): string {
  const words = code.replace(/[-_]+/g, " ").trim();
  return words === "" ? code : words.charAt(0).toUpperCase() + words.slice(1);
}

export function formatAxisUsd(value: number): string {
  return formatNumber(value, 0);
}

export function formatPrice(value: number): string {
  return formatNumber(value, value >= 1000 ? 1 : 2);
}
