import { m } from "motion/react";
import type { ReactNode } from "react";
import { DURATION, SPRING, STAGGER, useAppended, useDraw, useStart } from "../motion";
import styles from "./Chart.module.css";

export interface Tick {
  readonly value: number;
  readonly y: number;
  readonly text: string;
}

export interface RefLine {
  readonly id: string;
  readonly segments: readonly { readonly key: string; readonly x1: number; readonly x2: number; readonly y: number }[];
  readonly label: { readonly y: number; readonly text: string };
}

export interface Spot {
  readonly key: string;
  readonly x: number;
  readonly y: number;
}

export interface Trace {
  readonly key: string;
  readonly x: number;
  readonly y: number;
}

export interface EquityPlotProps {
  readonly trace: readonly Trace[];
  readonly linePath: string;
  readonly areaPath: string;
  readonly ticks: readonly Tick[];
  readonly refLines: readonly RefLine[];
  readonly closes: readonly Spot[];
  readonly axis: readonly { readonly key: string; readonly x: number; readonly text: string }[];
  /** The newest sample, while the market is open and the data is fresh. */
  readonly now: { readonly x: number; readonly y: number } | null;
  readonly plotWidth: number;
  readonly plotHeight: number;
}

export function polylineLength(trace: readonly { readonly x: number; readonly y: number }[]): number {
  let total = 0;
  for (let index = 1; index < trace.length; index += 1) {
    const from = trace[index - 1];
    const to = trace[index];
    if (from !== undefined && to !== undefined) total += Math.hypot(to.x - from.x, to.y - from.y);
  }
  return total;
}

/** The dot is 5px across inside its 2px halo, which the surface colour draws over the line. */
const NOW_DOT = 3.5;

const sameSample = (a: Trace, b: Trace): boolean => a.key === b.key;

/**
 * The plot of one range. The chart keys it by range, so changing the tab fades this one out and a new one in.
 * The line draws in once. When a sample is appended it draws only the new stretch, and the now dot glides to it.
 */
export function EquityPlot(props: EquityPlotProps): ReactNode {
  const { trace, linePath, areaPath, ticks, refLines, closes, axis, now, plotWidth, plotHeight } = props;
  const { token, kept } = useAppended(trace, sameSample);
  const total = polylineLength(trace);
  const before = total === 0 ? 0 : polylineLength(trace.slice(0, kept)) / total;
  const offset = useDraw(token, 1 - before);
  const fade = useStart({ opacity: 0 });
  const pop = useStart({ scale: 0 });
  const reveal = useStart({ opacity: 0 });
  const popDelay = DURATION.draw + DURATION.base;
  return (
    <m.g initial={fade} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: DURATION.base }}>
      {ticks.map((tick) => (
        <g key={tick.value}>
          <line className={styles["grid"]} x1={0} x2={plotWidth} y1={tick.y} y2={tick.y} />
          <text className={styles["axisText"]} x={-12} y={tick.y} dy="0.32em" textAnchor="end">
            {tick.text}
          </text>
        </g>
      ))}
      <line className={styles["axisLine"]} x1={0} x2={plotWidth} y1={plotHeight} y2={plotHeight} />

      <m.path className={styles["drawdown"]} d={areaPath} initial={fade} animate={{ opacity: 1 }} transition={{ duration: DURATION.base, delay: DURATION.draw }} />

      {refLines.map((line) => (
        <g key={line.id}>
          {line.segments.map((segment) => (
            <line key={segment.key} className={styles["refLine"]} x1={segment.x1} x2={segment.x2} y1={segment.y} y2={segment.y} />
          ))}
          <text className={styles["labelText"]} x={plotWidth} y={line.label.y} textAnchor="end">
            {line.label.text}
          </text>
        </g>
      ))}

      <m.path className={styles["line"]} d={linePath} pathLength={1} strokeDasharray="1 2" style={{ strokeDashoffset: offset }} />

      {closes.map((spot, index) => (
        <m.circle
          key={spot.key}
          className={styles["dot"]}
          cx={spot.x}
          cy={spot.y}
          r={4}
          initial={pop}
          animate={{ scale: 1 }}
          transition={{ ...SPRING.snappy, delay: popDelay + index * STAGGER.item }}
        />
      ))}

      {axis.map((label) => (
        <text key={label.key} className={styles["axisText"]} x={label.x} y={plotHeight + 20} textAnchor="middle">
          {label.text}
        </text>
      ))}

      {now === null ? null : (
        <m.g
          initial={reveal === false ? false : { ...reveal, x: now.x, y: now.y }}
          animate={{ opacity: 1, x: now.x, y: now.y }}
          transition={{ x: SPRING.snappy, y: SPRING.snappy, opacity: { duration: DURATION.base, delay: DURATION.draw } }}
        >
          <circle className={styles["nowRing"]} r={2.5} />
          <circle className={styles["nowDot"]} r={NOW_DOT} />
        </m.g>
      )}
    </m.g>
  );
}
