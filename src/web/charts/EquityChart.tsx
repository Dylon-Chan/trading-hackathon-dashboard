import { bisector, extent } from "d3-array";
import { scaleLinear } from "d3-scale";
import { area, line } from "d3-shape";
import { useMemo, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { EquityDay, EquityView } from "../../contract/dashboard";
import type { Instant, SessionDate, TradingCalendar } from "../../contract/time";
import { formatAxisUsd, formatClock, formatDay, formatNumber, formatRatio } from "../format";
import { Signed } from "../ui/Text";
import { OPEN_MINUTES, SESSION_MINUTES, sessionFraction } from "./time";
import styles from "./Chart.module.css";
import { TipHead, TipRow, Tooltip } from "./Tooltip";
import { useElementWidth } from "./useElementWidth";

const MARGIN = { top: 12, right: 12, bottom: 28, left: 64 } as const;
/** Empty space between two sessions, in session widths. Overnight is collapsed to this. */
const SESSION_GAP = 0.06;
/** A stop line joins the scale once equity comes within this share of start equity of it. */
const NEAR_SHARE = 0.01;
/** Least distance between the baselines of two direct labels. */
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
 */
export function equityPoints(days: readonly EquityDay[], calendar: TradingCalendar, startEquity: number): { readonly points: readonly EquityPoint[]; readonly width: number } {
  const points: EquityPoint[] = [];
  let peak = startEquity;
  days.forEach((day, index) => {
    const origin = index * (1 + SESSION_GAP);
    const push = (x: number, at: Instant | null, equity: number, kind: EquityPoint["kind"], drawdown: number | null): void => {
      peak = drawdown === null || drawdown >= 1 ? Math.max(peak, equity) : Math.max(peak, equity / (1 - drawdown));
      points.push({ x: origin + x, date: day.date, at, equity, peak, kind });
    };
    push(0, null, day.open, "open", null);
    for (const sample of day.samples) push(sessionFraction(sample.at, calendar), sample.at, sample.equity, "sample", sample.drawdownFromPeak);
    if (day.close !== null) push(1, null, day.close, "close", null);
  });
  return { points, width: Math.max(1, days.length + (days.length - 1) * SESSION_GAP) };
}

/** Baselines of direct labels, nudged apart so none is nearer another than `gap`, and kept within `low` to `high`. Input order is kept. */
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
  /** One session, drawn at full width. Null draws every session. */
  readonly day?: SessionDate | null;
}): ReactNode {
  const { view, calendar, height, day = null } = props;
  const [frame, width] = useElementWidth();
  const [active, setActive] = useState<number | null>(null);

  const shown = useMemo(() => (day === null ? view.days : view.days.filter((entry) => entry.date === day)), [view.days, day]);
  const { points, width: span } = useMemo(() => equityPoints(shown, calendar, view.startEquity), [shown, calendar, view.startEquity]);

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

  const current = active === null ? null : (points[active] ?? null);
  const currentDay = current === null ? null : shown.find((entry) => entry.date === current.date);
  const lastClose = shown.flatMap((entry) => (entry.close === null ? [] : [{ entry, close: entry.close }]));
  const hours = day === null ? [] : [10, 11, 12, 13, 14, 15, 16].map((hour) => ({ hour, fraction: (hour * 60 - OPEN_MINUTES) / SESSION_MINUTES }));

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
            {ticks.map((tick) => (
              <g key={tick}>
                <line className={styles["grid"]} x1={0} x2={plotWidth} y1={y(tick)} y2={y(tick)} />
                <text className={styles["axisText"]} x={-12} y={y(tick)} dy="0.32em" textAnchor="end">
                  {formatAxisUsd(tick)}
                </text>
              </g>
            ))}
            <line className={styles["axisLine"]} x1={0} x2={plotWidth} y1={plotHeight} y2={plotHeight} />

            <path className={styles["drawdown"]} d={areaPath} />

            {onScale.map((spec, index) => (
              <g key={spec.id}>
                {dayStops
                  .filter(({ entry }) => spec.value(entry) >= floor)
                  .map(({ entry, from, to }) => (
                    <line key={entry.date} className={styles["refLine"]} x1={from} x2={to} y1={y(spec.value(entry))} y2={y(spec.value(entry))} />
                  ))}
                <text className={styles["labelText"]} x={plotWidth} y={labelY[index] ?? 0} textAnchor="end">
                  {spec.text(last)}
                </text>
              </g>
            ))}

            <path className={styles["line"]} d={linePath} />

            {lastClose.map(({ entry, close }) => {
              const index = shown.indexOf(entry);
              return <circle key={entry.date} className={styles["dot"]} cx={x(index * (1 + SESSION_GAP) + 1)} cy={y(close)} r={4} />;
            })}

            {day === null
              ? dayStops.map(({ entry, from, to }) => (
                  <text key={entry.date} className={styles["axisText"]} x={(from + to) / 2} y={plotHeight + 20} textAnchor="middle">
                    {formatDay(entry.date)}
                  </text>
                ))
              : hours.map(({ hour, fraction }) => (
                  <text key={hour} className={styles["axisText"]} x={x(fraction)} y={plotHeight + 20} textAnchor="middle">
                    {`${hour}:00`}
                  </text>
                ))}

            {current === null ? null : (
              <g>
                <line className={styles["crosshair"]} x1={x(current.x)} x2={x(current.x)} y1={0} y2={plotHeight} />
                <circle className={styles["dot"]} cx={x(current.x)} cy={y(current.equity)} r={4} />
              </g>
            )}
          </g>
        </svg>
        {current === null || currentDay === null || currentDay === undefined ? null : (
          <Tooltip x={MARGIN.left + x(current.x)} y={MARGIN.top + y(current.equity) - 64} width={width}>
            <TipHead>{pointLabel(current, calendar)}</TipHead>
            <TipRow name="Equity">${formatNumber(current.equity)}</TipRow>
            <TipRow name="Day P&L">
              <Signed value={current.equity - currentDay.open} format="usd" />
            </TipRow>
          </Tooltip>
        )}
        <span className="sr-only" aria-live="polite">
          {current === null ? "" : `${pointLabel(current, calendar)}, equity ${formatNumber(current.equity)} dollars`}
        </span>
      </div>
      {levels}
    </>
  );
}
