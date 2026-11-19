import { bisector, extent } from "d3-array";
import { scaleLinear } from "d3-scale";
import { area, line } from "d3-shape";
import { m } from "motion/react";
import { useMemo, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { EquityDay, EquityView } from "../../contract/dashboard";
import type { Instant, SessionDate, TradingCalendar } from "../../contract/time";
import { formatAxisUsd, formatClock, formatDay, formatNumber, formatRatio } from "../format";
import { usePointer } from "../motion";
import { Presence } from "../ui/Motion";
import { Signed } from "../ui/Text";
import { EquityPlot, type RefLine } from "./EquityPlot";
import { OPEN_MINUTES, SESSION_MINUTES, sessionFraction } from "./time";
import styles from "./Chart.module.css";
import { TipHead, TipRow, Tooltip } from "./Tooltip";
import { useElementWidth } from "./useElementWidth";

const MARGIN = { top: 12, right: 12, bottom: 28, left: 64 } as const;
/** Empty space between two sessions, in session widths. Overnight is collapsed to this. */
const SESSION_GAP = 0.06;
/** A stop line joins the scale once equity comes within this share of start equity of it. */
const NEAR_SHARE = 0.01;
const LABEL_GAP = 18;

export interface EquityPoint {
  readonly x: number;
  readonly date: SessionDate;
  readonly at: Instant | null;
  readonly equity: number;
  readonly peak: number;
  readonly kind: "open" | "sample" | "close";
}

/**
 * Daily closes joined by the intraday samples, with overnight collapsed: each session is one unit wide and
 * `SESSION_GAP` apart. `x` is in those units. The running peak carries across sessions, from start equity.
 * With `within`, the peak is the high of the days shown alone, so one day's plot marks the fall from that
 * day's high and an older high does not shade the whole plot.
 */
export function equityPoints(days: readonly EquityDay[], calendar: TradingCalendar, startEquity: number, within = false): { readonly points: readonly EquityPoint[]; readonly width: number } {
  const points: EquityPoint[] = [];
  let peak = within ? (days[0]?.open ?? startEquity) : startEquity;
  days.forEach((day, index) => {
    const origin = index * (1 + SESSION_GAP);
    const push = (x: number, at: Instant | null, equity: number, kind: EquityPoint["kind"], drawdown: number | null): void => {
      peak = within || drawdown === null || drawdown >= 1 ? Math.max(peak, equity) : Math.max(peak, equity / (1 - drawdown));
      points.push({ x: origin + x, date: day.date, at, equity, peak, kind });
    };
    push(0, null, day.open, "open", null);
    for (const sample of day.samples) push(sessionFraction(sample.at, calendar), sample.at, sample.equity, "sample", sample.drawdownFromPeak);
    if (day.close !== null) push(1, null, day.close, "close", null);
  });
  return { points, width: Math.max(1, days.length + (days.length - 1) * SESSION_GAP) };
}

export function spreadLabels(wanted: readonly number[], gap: number, low: number, high: number): number[] {
  const entries = wanted.map((y, index) => ({ y, index })).sort((a, b) => a.y - b.y);
  let previous = low - gap;
  for (const entry of entries) {
    entry.y = Math.max(entry.y, previous + gap, low);
    previous = entry.y;
  }
  let next = high + gap;
  for (const entry of [...entries].reverse()) {
    entry.y = Math.min(entry.y, next - gap, high);
    next = entry.y;
  }
  const placed = wanted.map(() => 0);
  for (const entry of entries) placed[entry.index] = entry.y;
  return placed;
}

const pointBisector = bisector<EquityPoint, number>((point) => point.x);

function niceTicks(low: number, high: number, count: number): number[] {
  return scaleLinear().domain([low, high]).nice(count).ticks(count);
}

function pointLabel(point: EquityPoint, calendar: TradingCalendar): string {
  if (point.at !== null) return `${formatDay(point.date)} ${formatClock(point.at, calendar.timezone)} ET`;
  return `${formatDay(point.date)} ${point.kind === "open" ? "open" : "close"}`;
}

export function EquityChart(props: {
  readonly view: EquityView;
  readonly calendar: TradingCalendar;
  readonly height: number;
  readonly day?: SessionDate | null;
  /** The market is open and the data is fresh, so the newest sample carries a pulsing dot. */
  readonly live?: boolean;
}): ReactNode {
  const { view, calendar, height, day = null, live = false } = props;
  const [frame, width] = useElementWidth();
  const [active, setActive] = useState<number | null>(null);

  const shown = useMemo(() => (day === null ? view.days : view.days.filter((entry) => entry.date === day)), [view.days, day]);
  const { points, width: span } = useMemo(() => equityPoints(shown, calendar, view.startEquity, day !== null), [shown, calendar, view.startEquity, day]);

  const plotWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const plotHeight = height - MARGIN.top - MARGIN.bottom;
  const last = shown[shown.length - 1];

  const scales = useMemo(() => {
    const x = scaleLinear().domain([0, span]).range([0, plotWidth]);
    const [low, high] = extent(points.flatMap((point) => [point.equity, point.peak])) as [number, number];
    const newest = shown[shown.length - 1];
    const stops = newest === undefined ? [] : [newest.dailyStopLine, newest.killLine];
    const lowestEquity = Math.min(...points.map((point) => point.equity));
    const near = view.startEquity * NEAR_SHARE;
    const reachable = stops.filter((value) => lowestEquity - value <= near);
    const pad = Math.max((high - low) * 0.12, 25);
    const floor = Math.min(low - pad, ...reachable.map((value) => value - pad));
    const ceiling = high + pad;
    const y = scaleLinear().domain([floor, ceiling]).range([plotHeight, 0]);
    return { x, y, floor, ceiling };
  }, [points, span, plotWidth, plotHeight, shown, view.startEquity]);

  const stopLines = [
    { id: "stop", name: "Daily stop", text: (entry: EquityDay) => `daily stop −${formatRatio((entry.open - entry.dailyStopLine) / entry.open, 0)}`, value: (entry: EquityDay) => entry.dailyStopLine },
    { id: "kill", name: "Kill switch", text: (entry: EquityDay) => `kill switch −${formatRatio((view.startEquity - entry.killLine) / view.startEquity, 0)}`, value: (entry: EquityDay) => entry.killLine },
  ] as const;
  const onScale = last === undefined ? [] : stopLines.filter((spec) => spec.value(last) >= scales.floor);
  const offScale = last === undefined ? [] : stopLines.filter((spec) => spec.value(last) < scales.floor);
  const levels = last === undefined || offScale.length === 0 ? null : (
    <p className={`num ${styles["levels"] ?? ""}`} style={{ marginLeft: MARGIN.left }}>{offScale.map((spec) => `${spec.name} ${formatNumber(spec.value(last), 0)}`).join(" · ")}</p>
  );

  const current = active === null ? null : (points[active] ?? null);
  const pointer = usePointer(current === null ? null : { x: scales.x(current.x), y: scales.y(current.equity) });

  if (width === 0 || points.length === 0 || last === undefined) return <div ref={frame} className={styles["frame"]} style={{ height }} />;

  const { x, y, floor, ceiling } = scales;
  const linePath = line<EquityPoint>().x((point) => x(point.x)).y((point) => y(point.equity))(points) ?? "";
  const areaPath = area<EquityPoint>().x((point) => x(point.x)).y0((point) => y(point.peak)).y1((point) => y(point.equity))(points) ?? "";
  const ticks = niceTicks(floor, ceiling, 4).filter((tick) => tick >= floor && tick <= ceiling);

  const labelY = spreadLabels(onScale.map((spec) => y(spec.value(last)) - 6), LABEL_GAP, 10, plotHeight - 6);
  const dayStops = shown.map((entry, index) => {
    const from = x(index * (1 + SESSION_GAP));
    return { entry, from, to: from + plotWidth / span };
  });
  const select = (index: number): void => {
    setActive(Math.max(0, Math.min(points.length - 1, index)));
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>): void => {
    const box = event.currentTarget.getBoundingClientRect();
    const value = x.invert(event.clientX - box.left - MARGIN.left);
    const index = pointBisector.center(points, value);
    setActive(index);
  };
  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>): void => {
    if (event.key === "ArrowLeft") select((active ?? points.length) - 1);
    else if (event.key === "ArrowRight") select((active ?? -1) + 1);
    else if (event.key === "Home") select(0);
    else if (event.key === "End") select(points.length - 1);
    else if (event.key === "Escape") setActive(null);
    else return;
    event.preventDefault();
  };

  const currentDay = current === null ? null : shown.find((entry) => entry.date === current.date);
  const hours = day === null ? [] : [10, 11, 12, 13, 14, 15, 16].map((hour) => ({ hour, fraction: (hour * 60 - OPEN_MINUTES) / SESSION_MINUTES }));

  const trace = points.map((point) => ({ key: `${point.date}|${point.kind}|${String(point.at)}`, x: x(point.x), y: y(point.equity) }));
  const refLines: readonly RefLine[] = onScale.map((spec, index) => ({
    id: spec.id,
    segments: dayStops.filter(({ entry }) => spec.value(entry) >= floor).map(({ entry, from, to }) => ({ key: entry.date, x1: from, x2: to, y: y(spec.value(entry)) })),
    label: { y: labelY[index] ?? 0, text: spec.text(last) },
  }));
  const closes = shown.flatMap((entry, index) => (entry.close === null ? [] : [{ key: entry.date, x: x(index * (1 + SESSION_GAP) + 1), y: y(entry.close) }]));
  const newest = trace[trace.length - 1];
  const axis =
    day === null
      ? dayStops.map(({ entry, from, to }) => ({ key: entry.date, x: (from + to) / 2, text: formatDay(entry.date) }))
      : hours.map(({ hour, fraction }) => ({ key: String(hour), x: x(fraction), text: `${hour}:00` }));

  return (
    <>
      <div ref={frame} className={styles["frame"]} style={{ height }}>
        <svg
          className={styles["svg"]}
          width={width}
          height={height}
          role="group"
          aria-label="Equity over time. Use the arrow keys to read each value."
          tabIndex={0}
          onPointerMove={onPointerMove}
          onPointerLeave={() => { setActive(null); }}
          onFocus={() => { if (active === null) select(points.length - 1); }}
          onBlur={() => { setActive(null); }}
          onKeyDown={onKeyDown}
        >
          <g transform={`translate(${MARGIN.left},${MARGIN.top})`}>
            <Presence initial>
              <EquityPlot
                key={day ?? "all"}
                trace={trace}
                linePath={linePath}
                areaPath={areaPath}
                ticks={ticks.map((tick) => ({ value: tick, y: y(tick), text: formatAxisUsd(tick) }))}
                refLines={refLines}
                closes={closes}
                axis={axis}
                now={live && newest !== undefined && points[points.length - 1]?.kind === "sample" ? newest : null}
                plotWidth={plotWidth}
                plotHeight={plotHeight}
              />
            </Presence>

            {current === null ? null : (
              <g>
                <m.line className={styles["crosshair"]} x1={0} x2={0} y1={0} y2={plotHeight} style={{ x: pointer.x }} />
                <m.circle className={styles["dot"]} cx={0} cy={0} r={4} style={{ x: pointer.x, y: pointer.y }} />
              </g>
            )}
          </g>
        </svg>
        <Presence>
          {current === null || currentDay === null || currentDay === undefined ? null : (
            <Tooltip key="tip" x={MARGIN.left + x(current.x)} y={MARGIN.top + y(current.equity) - 64} width={width}>
              <TipHead>{pointLabel(current, calendar)}</TipHead>
              <TipRow name="Equity">${formatNumber(current.equity)}</TipRow>
              <TipRow name="Day P&L">
                <Signed value={current.equity - currentDay.open} format="usd" />
              </TipRow>
            </Tooltip>
          )}
        </Presence>
        <span className="sr-only" aria-live="polite">
          {current === null ? "" : `${pointLabel(current, calendar)}, equity ${formatNumber(current.equity)} dollars`}
        </span>
      </div>
      {levels}
    </>
  );
}
