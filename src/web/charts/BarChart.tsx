import { scaleBand, scaleLinear } from "d3-scale";
import { m } from "motion/react";
import { useState, type ReactNode } from "react";
import { SPRING, STAGGER, useStart } from "../motion";
import { Presence } from "../ui/Motion";
import { useElementWidth } from "./useElementWidth";
import bars from "./Bars.module.css";
import styles from "./Chart.module.css";
import { Tooltip } from "./Tooltip";

export interface Bar {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly valueText: string;
  readonly tone: "gain" | "loss" | "series";
  readonly tip: ReactNode;
}

const MARGIN = { top: 28, right: 8, bottom: 30, left: 8 } as const;
const BAR_MAX = 24;
const BAND_MAX = 120;
const CORNER = 4;

export function barPath(x: number, baseline: number, end: number, width: number, corner: number): string {
  const height = Math.abs(end - baseline);
  const r = Math.min(corner, height, width / 2);
  const right = x + width;
  if (end <= baseline) {
    return `M${x},${baseline}L${x},${end + r}Q${x},${end} ${x + r},${end}L${right - r},${end}Q${right},${end} ${right},${end + r}L${right},${baseline}Z`;
  }
  return `M${x},${baseline}L${x},${end - r}Q${x},${end} ${x + r},${end}L${right - r},${end}Q${right},${end} ${right},${end - r}L${right},${baseline}Z`;
}

export function BarChart({ bars: items, height, label }: { readonly bars: readonly Bar[]; readonly height: number; readonly label: string }): ReactNode {
  const [frame, width] = useElementWidth();
  const [active, setActive] = useState<string | null>(null);
  const rest = useStart({ scaleY: 0 });
  if (width === 0) return <div ref={frame} className={styles["frame"]} style={{ height }} />;

  const plotWidth = width - MARGIN.left - MARGIN.right;
  const plotHeight = height - MARGIN.top - MARGIN.bottom;
  const values = items.map((item) => item.value);
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const span = high === low ? 1 : high - low;
  const y = scaleLinear().domain([low < 0 ? low - span * 0.2 : low, high === low ? low + 1 : high]).range([plotHeight, 0]);
  const clusterWidth = Math.min(plotWidth, BAND_MAX * items.length);
  const x = scaleBand<string>().domain(items.map((item) => item.key)).range([(plotWidth - clusterWidth) / 2, (plotWidth + clusterWidth) / 2]);
  const bandwidth = x.bandwidth();
  const barWidth = Math.min(BAR_MAX, bandwidth - 2);
  const hovered = items.find((item) => item.key === active);

  return (
    <div ref={frame} className={styles["frame"]} style={{ height }}>
      <svg className={styles["svg"]} width={width} height={height} role="group" aria-label={label}>
        <g transform={`translate(${MARGIN.left},${MARGIN.top})`}>
          <line className={styles["axisLine"]} x1={0} x2={plotWidth} y1={y(0)} y2={y(0)} />
          {items.map((item, index) => {
            const left = (x(item.key) ?? 0) + (bandwidth - barWidth) / 2;
            const end = Math.abs(y(item.value) - y(0)) < 2 ? y(0) + (item.value >= 0 ? -2 : 2) : y(item.value);
            const above = item.value >= 0;
            return (
              <g
                key={item.key}
                tabIndex={0}
                role="img"
                aria-label={`${item.label} ${item.valueText}`}
                onPointerEnter={() => { setActive(item.key); }}
                onPointerLeave={() => { setActive(null); }}
                onFocus={() => { setActive(item.key); }}
                onBlur={() => { setActive(null); }}
              >
                <rect className={bars["hit"]} x={x(item.key)} y={0} width={bandwidth} height={plotHeight} />
                <m.path
                  className={`${bars["bar"] ?? ""} ${bars[item.tone] ?? ""}`}
                  data-dim={active !== null && active !== item.key}
                  d={barPath(left, y(0), end, barWidth, CORNER)}
                  style={{ originX: 0.5, originY: above ? 1 : 0 }}
                  initial={rest}
                  animate={{ scaleY: 1 }}
                  transition={{ ...SPRING.soft, delay: index * STAGGER.bars }}
                />
                <text className={styles["labelText"]} x={left + barWidth / 2} y={above ? end - 8 : end + 18} textAnchor="middle">
                  {item.valueText}
                </text>
                <text className={styles["axisText"]} x={left + barWidth / 2} y={plotHeight + 22} textAnchor="middle">
                  {item.label}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
      <Presence>
        {hovered === undefined ? null : (
          <Tooltip key="tip" x={MARGIN.left + (x(hovered.key) ?? 0) + bandwidth / 2} y={Math.max(0, MARGIN.top + y(hovered.value) - 80)} width={width}>
            {hovered.tip}
          </Tooltip>
        )}
      </Presence>
    </div>
  );
}
