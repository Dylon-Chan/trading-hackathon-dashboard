import { useMemo } from "react";
import { FEATURES, type Hop } from "../../contract/dashboard";
import { HopLegend, HopStrip, StackedBars } from "../charts/HopStrip";
import { hopName, hopSeries } from "../charts/hops";
import { formatClock, formatNumber, formatSeconds } from "../format";
import type { PanelComponent } from "../panels";
import { Card, DataTable, Stat } from "../ui";
import styles from "./Panels.module.css";

type HopRow = Hop & { readonly medianSeconds: number | null; readonly n: number };

/** Median seconds per hop and the entry cycles that went furthest. Hop series are Strategist, Risk Manager, Executor and the hand-offs between. */
export const LatencyPanel: PanelComponent<"latency"> = ({ view, doc, span, rows, error }) => {
  const cycles = useMemo(
    () =>
      view.cycles
        .map((cycle) => {
          const parts: Record<string, number> = {};
          let completed = 0;
          view.medians.forEach((hop, index) => {
            const start = cycle.reached[index];
            const end = cycle.reached[index + 1];
            const series = hopSeries(hop.from);
            if (start === null || start === undefined || end === null || end === undefined || series === null) return;
            completed += 1;
            parts[series] = (parts[series] ?? 0) + (end - start) / 1000;
          });
          return { cycle, parts, completed };
        })
        .sort((a, b) => b.completed - a.completed || b.cycle.startedAt - a.cycle.startedAt)
        .slice(0, 5)
        .sort((a, b) => a.cycle.startedAt - b.cycle.startedAt),
    [view],
  );
  return (
    <Card title={FEATURES.latency.title} span={span} rows={rows} error={error}>
      <Stat label={`Session start to order, n = ${view.endToEnd.n}`}>{view.endToEnd.medianSeconds === null ? "—" : formatSeconds(view.endToEnd.medianSeconds)}</Stat>
      <HopLegend />
      <HopStrip medians={view.medians} />
      <StackedBars rows={cycles.map(({ cycle, parts }) => ({ label: formatClock(cycle.startedAt, doc.calendar.timezone), parts }))} />
      <DataTable<HopRow>
        label="Median seconds per hop"
        dense
        rows={view.medians}
        rowKey={(hop) => hop.from}
        columns={[
          { head: "Hop", cell: (hop) => hopName(hop) },
          { head: "Median", align: "end", mono: true, cell: (hop) => (hop.medianSeconds === null ? "—" : formatSeconds(hop.medianSeconds)) },
          { head: "n", align: "end", mono: true, cell: (hop) => <span className={styles["muted"]}>{formatNumber(hop.n, 0)}</span> },
        ]}
      />
    </Card>
  );
};
