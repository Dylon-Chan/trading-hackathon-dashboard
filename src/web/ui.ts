/**
 * The design system as components. Panels are built from these and nothing else: a panel file
 * has no CSS of its own and no colour, size or radius literal. One card, one button pair, one
 * accent. Tokens live in `web/styles/tokens.css` and a stylelint rule rejects any colour, font
 * size, radius or spacing value that is not a token.
 *
 * Charts are hand-built SVG on d3-scale and d3-shape. They do not animate.
 */

import type { ReactNode } from "react";
import type { EquityView, FunnelDay, Heartbeat, LatencyView, LegState, LimitGauge, SourceStatus } from "../contract/dashboard";
import type { Instant, TradingCalendar } from "../contract/time";
import type { UntrustedJson, UntrustedText } from "../contract/vocabulary";

// ── layout ──────────────────────────────────────────────────────────────────────────────────────

/** The dark icon rail, the page title and the pill tabs at its right. Wraps every page in a view transition. */
export function Shell(props: { readonly children: ReactNode }): ReactNode {
  throw new Error("not implemented");
}

/** The bento grid. Children are `Card`s. */
export function Bento(props: { readonly children: ReactNode }): ReactNode {
  throw new Error("not implemented");
}

/** The one card style. `to` makes the whole card a link and turns on the 2px hover lift. */
export function Card(props: {
  readonly title?: string;
  readonly span?: 1 | 2 | 3 | 4;
  readonly to?: string | undefined;
  readonly aside?: ReactNode;
  /** The panel has no data: one muted line, centred. `children` is ignored. */
  readonly empty?: boolean;
  /** A source failed: one line naming it above `children`, which hold the last good data if there is any. */
  readonly error?: SourceStatus["source"] | null;
  readonly children?: ReactNode;
}): ReactNode {
  throw new Error("not implemented");
}

export function PillTabs<Value extends string>(props: {
  readonly options: readonly { readonly value: Value; readonly label: string }[];
  readonly value: Value;
  readonly onChange: (value: Value) => void;
}): ReactNode {
  throw new Error("not implemented");
}

/** The tactile switch. Used for view options only (show setup checks). The dashboard has no control that acts on the trading system. */
export function Switch(props: { readonly label: string; readonly on: boolean; readonly onChange: (on: boolean) => void }): ReactNode {
  throw new Error("not implemented");
}

export function Button(props: { readonly kind: "solid" | "quiet"; readonly onClick: () => void; readonly children: ReactNode }): ReactNode {
  throw new Error("not implemented");
}

// ── text and numbers ────────────────────────────────────────────────────────────────────────────

/** The only component that unwraps `UntrustedText`. Emits a text node. Never a link, never HTML. */
export function Untrusted(props: { readonly text: UntrustedText; readonly clamp?: 1 | 2 | 3 }): ReactNode {
  throw new Error("not implemented");
}

/** A decision's `data`, or a report's prose, in a scrollable mono block. Text only. */
export function UntrustedBlock(props: { readonly content: UntrustedJson | UntrustedText }): ReactNode {
  throw new Error("not implemented");
}

/** Green for a gain and red for a loss, and those two colours appear nowhere else. */
export function Signed(props: { readonly value: number | null; readonly format: "usd" | "percent" | "r" }): ReactNode {
  throw new Error("not implemented");
}

export function Stat(props: { readonly label: string; readonly children: ReactNode }): ReactNode {
  throw new Error("not implemented");
}

/** Exchange-clock time, in DM Mono. */
export function Clock(props: { readonly at: Instant; readonly calendar: TradingCalendar; readonly withDate?: boolean }): ReactNode {
  throw new Error("not implemented");
}

/** "4 min" since `at`, recomputed from `useNow`. */
export function Age(props: { readonly since: Instant | null }): ReactNode {
  throw new Error("not implemented");
}

export interface Column<Row> {
  readonly head: string;
  readonly align?: "start" | "end";
  readonly cell: (row: Row) => ReactNode;
}

export function DataTable<Row>(props: {
  readonly rows: readonly Row[];
  readonly rowKey: (row: Row) => string;
  readonly columns: readonly Column<Row>[];
  /** Rows expand in place when given. */
  readonly detail?: (row: Row) => ReactNode;
}): ReactNode {
  throw new Error("not implemented");
}

// ── gauges and charts ───────────────────────────────────────────────────────────────────────────

/** A ring that fills to `usage`, with a tick on the ring at each bound. */
export function RingGauge(props: { readonly gauge: LimitGauge }): ReactNode {
  throw new Error("not implemented");
}

/** A bar cut into segments, for a value against a cap (daily loss used of 3%, drawdown used of 10%). */
export function SegmentBar(props: { readonly used: number; readonly cap: number; readonly segments?: number }): ReactNode {
  throw new Error("not implemented");
}

export function HeartbeatDot(props: { readonly heartbeat: Heartbeat }): ReactNode {
  throw new Error("not implemented");
}

/** Daily closes joined by the intraday samples, overnight gaps collapsed, drawdown shaded, the two stop lines drawn. */
export function EquityChart(props: { readonly view: EquityView; readonly calendar: TradingCalendar; readonly height: number }): ReactNode {
  throw new Error("not implemented");
}

export function FunnelChart(props: { readonly day: FunnelDay }): ReactNode {
  throw new Error("not implemented");
}

export function CumulativeRChart(props: { readonly leg: LegState }): ReactNode {
  throw new Error("not implemented");
}

export function HopStrip(props: { readonly medians: LatencyView["medians"] }): ReactNode {
  throw new Error("not implemented");
}

export function StackedBars(props: {
  readonly rows: readonly { readonly label: string; readonly parts: Readonly<Record<string, number>> }[];
}): ReactNode {
  throw new Error("not implemented");
}
