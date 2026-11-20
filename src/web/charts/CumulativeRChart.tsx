import { scaleLinear } from "d3-scale";
import { line } from "d3-shape";
import { m } from "motion/react";
import type { ReactNode } from "react";
import type { LegState } from "../../contract/dashboard";
import { formatSigned, MINUS } from "../format";
import { DURATION, SPRING, STAGGER, useAppended, useDraw, useStart } from "../motion";
import styles from "./Chart.module.css";
import { useElementWidth } from "./useElementWidth";

const MARGIN = { top: 12, right: 12, bottom: 22, left: 12 } as const;

/** The x axis runs to the sample the leg's rule needs, so the empty room on the right is the distance still to go. */
export function CumulativeRChart({ leg, height = 132 }: { readonly leg: LegState; readonly height?: number }): ReactNode {
  const [frame, width] = useElementWidth();
  const points = [{ n: 0, r: 0 }, ...leg.curve.map((point, index) => ({ n: index + 1, r: point.cumulativeR }))];
  const { token, kept } = useAppended(leg.curve, (a, b) => a.tradeId === b.tradeId);
  const offset = useDraw(token, 1 - (kept + 1) / points.length);
  const pop = useStart({ scale: 0 });
  const fade = useStart({ opacity: 0 });
  if (width === 0) return <div ref={frame} className={styles["frame"]} style={{ height }} />;

  const threshold = leg.reachable.cumulativeRAtOrBelow;
  const sample = leg.reachable.minTrades;
  const plotWidth = width - MARGIN.left - MARGIN.right;
  const plotHeight = height - MARGIN.top - MARGIN.bottom;
  const values = points.map((point) => point.r);
  const floor = Math.min(0, threshold ?? 0, ...values) - 0.4;
  const ceiling = Math.max(0.5, ...values) + 0.4;
  const x = scaleLinear().domain([0, Math.max(sample, leg.curve.length)]).range([0, plotWidth]);
  const y = scaleLinear().domain([floor, ceiling]).range([plotHeight, 0]);
  const path = line<(typeof points)[number]>().x((point) => x(point.n)).y((point) => y(point.r))(points) ?? "";
  const last = points[points.length - 1];

  return (
    <div ref={frame} className={styles["frame"]} style={{ height }}>
      <svg className={styles["svg"]} width={width} height={height} role="img" aria-label={`Cumulative R after each closed trade, ${formatSigned(leg.cumulativeR, "r").text}`}>
        <g transform={`translate(${MARGIN.left},${MARGIN.top})`}>
          <line className={styles["axisLine"]} x1={0} x2={plotWidth} y1={y(0)} y2={y(0)} />
          {threshold === null ? null : (
            <g>
              <line className={styles["refLine"]} x1={0} x2={plotWidth} y1={y(threshold)} y2={y(threshold)} />
              <text className={styles["labelText"]} x={plotWidth} y={y(threshold) - 6} textAnchor="end">{`${threshold < 0 ? MINUS : ""}${Math.abs(threshold)}R`}</text>
            </g>
          )}
          {leg.curve.length === 0 ? (
            <text className={styles["axisText"]} x={plotWidth / 2} y={y(0) - 14} textAnchor="middle">
              No closed trades yet
            </text>
          ) : (
            <g>
              <m.path className={styles["line"]} d={path} pathLength={1} strokeDasharray="1 2" style={{ strokeDashoffset: offset }} />
              {points.slice(1).map((point, index) => (
                <m.circle
                  key={point.n}
                  className={styles["dot"]}
                  cx={x(point.n)}
                  cy={y(point.r)}
                  r={4}
                  initial={pop}
                  animate={{ scale: 1 }}
                  transition={{ ...SPRING.snappy, delay: DURATION.draw + index * STAGGER.item }}
                />
              ))}
              {last === undefined ? null : (
                <m.text
                  initial={fade}
                  animate={{ opacity: 1 }}
                  transition={{ duration: DURATION.base, delay: DURATION.draw }}
                  className={styles["labelText"]} x={x(last.n)} y={y(last.r) - 12} textAnchor={last.n >= sample ? "end" : "middle"}>
                  {formatSigned(last.r, "r").text}
                </m.text>
              )}
            </g>
          )}
          {Array.from({ length: Math.max(sample, leg.curve.length) + 1 }, (_, n) => (
            <text key={n} className={styles["axisText"]} x={x(n)} y={plotHeight + 18} textAnchor="middle">
              {n}
            </text>
          ))}
        </g>
      </svg>
    </div>
  );
}
