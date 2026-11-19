/** What the first screen says is happening now, read out of the document once so the strip only lays it out. */

import { heartbeatState, type Dashboard, type Heartbeat, type Panel } from "../contract/dashboard";
import type { Instant, SessionDate } from "../contract/time";
import type { Trade } from "../contract/vocabulary";

/** An errored panel still carries its last good view, and an empty one has none. */
export function viewOf<View>(panel: Panel<View>): View | null {
  return panel.state === "empty" ? null : panel.view;
}

export interface DayFigures {
  readonly date: SessionDate;
  readonly pnl: number;
  readonly ratio: number;
}

export interface Exposure {
  readonly count: number;
  /** The sum of each position's share of equity. Zero when flat. */
  readonly gross: number;
}

export interface NowFigures {
  readonly equity: number | null;
  readonly today: DayFigures | null;
  readonly exposure: Exposure | null;
  readonly heartbeat: Heartbeat | null;
}

export function nowFigures(doc: Dashboard): NowFigures {
  const risk = viewOf(doc.features.risk);
  const live = viewOf(doc.features.live);
  const metrics = viewOf(doc.features.metrics);
  const day = risk?.day ?? null;
  return {
    equity: metrics?.latestEquity?.equity ?? live?.equity ?? day?.equity ?? null,
    today: day === null ? null : { date: day.date, pnl: day.pnl, ratio: day.pnlRatio },
    exposure: live === null ? null : { count: live.positions.length, gross: live.positions.reduce((sum, position) => sum + Math.abs(position.weight), 0) },
    heartbeat: risk?.heartbeat ?? null,
  };
}

/** The Watchdog's next run as the strip words it. */
export type NextRun =
  | { readonly kind: "in"; readonly at: Instant }
  | { readonly kind: "due" }
  | { readonly kind: "idle" }
  | { readonly kind: "late" }
  | { readonly kind: "unknown" };

export function nextRun(heartbeat: Heartbeat, now: Instant): NextRun {
  const state = heartbeatState(heartbeat, now);
  if (state !== "ok") return { kind: state };
  const { nextDueAt, lastBeatAt } = heartbeat;
  if (nextDueAt === null || (lastBeatAt !== null && lastBeatAt >= nextDueAt)) return { kind: "idle" };
  return nextDueAt > now ? { kind: "in", at: nextDueAt } : { kind: "due" };
}

/** The newest closed trade, by exit time. Null when nothing has closed. */
export function lastClosedTrade(doc: Dashboard): Trade | null {
  const rows = viewOf(doc.features.trades)?.rows ?? [];
  return rows.reduce<Trade | null>((latest, trade) => (trade.exit !== null && (latest === null || trade.exit.at > (latest.exit?.at ?? 0)) ? trade : latest), null);
}
