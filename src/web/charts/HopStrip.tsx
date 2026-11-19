import type { ReactNode } from "react";
import type { LatencyView } from "../../contract/dashboard";
import { formatSeconds } from "../format";
import bars from "./Bars.module.css";
import styles from "./Chart.module.css";
import { SERIES, hopName, hopSeries } from "./hops";

export function HopLegend(): ReactNode {
  return (
    <ul className={styles["legend"]} aria-label="Legend">
      {SERIES.map((series) => (
        <li key={series.key} className={styles["legendItem"]}>
          <span className={`${styles["swatch"] ?? ""} ${bars[`s-${series.key}`] ?? ""}`} aria-hidden="true" />
          {series.name}
        </li>
      ))}
    </ul>
  );
}

/** The median of each hop as one bar, widths proportional to seconds. Hops nobody completed draw nothing. */
export function HopStrip({ medians }: { readonly medians: LatencyView["medians"] }): ReactNode {
  const parts = medians.flatMap((hop) => {
    const series = hopSeries(hop.from);
    return series === null || hop.medianSeconds === null ? [] : [{ hop, series, seconds: hop.medianSeconds }];
  });
  return (
    <div className={bars["hop"]} role="img" aria-label={`Median seconds per hop: ${parts.map((part) => `${hopName(part.hop)} ${formatSeconds(part.seconds)}`).join(", ")}`}>
      {parts.map((part) => (
        <span key={part.hop.from} className={`${bars["hopPart"] ?? ""} ${bars[`s-${part.series}`] ?? ""}`} style={{ flexGrow: part.seconds, flexBasis: 0 }} title={`${hopName(part.hop)} ${formatSeconds(part.seconds)}`} />
      ))}
    </div>
  );
}

/** One bar per row, one segment per series, all rows on the same scale. */
export function StackedBars({ rows }: { readonly rows: readonly { readonly label: string; readonly parts: Readonly<Record<string, number>> }[] }): ReactNode {
  const totals = rows.map((row) => Object.values(row.parts).reduce((sum, value) => sum + value, 0));
  const peak = Math.max(1, ...totals);
  return (
    <ul className={bars["stack"]}>
      {rows.map((row, index) => (
        <li key={row.label} className={bars["stackRow"]}>
          <span className={`num ${bars["stackLabel"] ?? ""}`}>{row.label}</span>
          <span className={bars["stackBar"]} style={{ width: `${((totals[index] ?? 0) / peak) * 100}%` }}>
            {SERIES.flatMap((series) => {
              const value = row.parts[series.key] ?? 0;
              return value <= 0 ? [] : [<span key={series.key} className={`${bars["stackPart"] ?? ""} ${bars[`s-${series.key}`] ?? ""}`} style={{ flexGrow: value, flexBasis: 0 }} title={`${series.name} ${formatSeconds(value)}`} />];
            })}
          </span>
          <span className={`num ${bars["stackTotal"] ?? ""}`}>{formatSeconds(totals[index] ?? 0)}</span>
        </li>
      ))}
    </ul>
  );
}
