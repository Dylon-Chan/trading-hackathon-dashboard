/**
 * Number and time formatting. Pure, so the tests can hold it to the figures the page prints.
 * A negative number uses U+2212 so it lines up with "+" in DM Mono, and every signed figure carries its sign.
 */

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

/** 1234.5 -> "1,234.50". The sign is not added. */
export function formatNumber(value: number, places = 2): string {
  return numberFormat(places).format(Math.abs(roundTo(value, places)));
}

export function formatUsd(value: number, places = 2): string {
  return `${value < 0 ? MINUS : ""}$${formatNumber(value, places)}`;
}

/** A ratio as a percentage without a sign: 0.38 -> "38.0%". */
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

/** "2026-11-18" -> "Nov 18". */
export function formatDay(date: SessionDate): string {
  const month = MONTHS[Number(date.slice(5, 7)) - 1] ?? date.slice(5, 7);
  return `${month} ${String(Number(date.slice(8, 10)))}`;
}

const CLOCKS = new Map<string, Intl.DateTimeFormat>();

/** The exchange clock, "12:05" or "12:05:33". */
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

/** "exit-logged-twice" -> "Exit logged twice". */
export function humanise(code: string): string {
  const words = code.replace(/[-_]+/g, " ").trim();
  return words === "" ? code : words.charAt(0).toUpperCase() + words.slice(1);
}

/** Axis ticks: whole dollars with grouping. */
export function formatAxisUsd(value: number): string {
  return formatNumber(value, 0);
}

/** A price at the precision it is quoted at. */
export function formatPrice(value: number): string {
  return formatNumber(value, value >= 1000 ? 1 : 2);
}
