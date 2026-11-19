import { FEATURES, type LimitGauge } from "../../contract/dashboard";
import { RingGauge, formatLimitValue, limitLabel } from "../ui";
import { ChartTable } from "../charts/Tooltip";
import type { PanelComponent } from "../panels";
import { Card, DataTable, StatusLamp, type LampTone } from "../ui";
import styles from "./Panels.module.css";

const STATUS: Readonly<Record<LimitGauge["status"], { readonly tone: LampTone; readonly word: string }>> = {
  ok: { tone: "ok", word: "Within" },
  near: { tone: "watch", word: "Near" },
  breached: { tone: "tripped", word: "Breached" },
  unknown: { tone: "idle", word: "Unknown" },
};

function boundText(gauge: LimitGauge, owner: "design" | "competition"): string {
  const bound = gauge.bounds.find((entry) => entry.owner === owner);
  return bound === undefined ? "—" : formatLimitValue(gauge, bound.value);
}

/** Limits against usage as a row of ring gauges, with the figures in a table beside them. */
export const LimitsPanel: PanelComponent<"limits"> = ({ view, span, rows, error }) => (
  <Card title={FEATURES.limits.title} span={span} rows={rows} error={error}>
    <div className={styles["gauges"]}>
      {view.gauges.map((gauge) => (
        <RingGauge key={gauge.id} gauge={gauge} />
      ))}
    </div>
    <ChartTable>
      <DataTable<LimitGauge>
        label="Limits against usage"
        rows={view.gauges}
        rowKey={(gauge) => gauge.id}
        columns={[
          { head: "Limit", cell: (gauge) => limitLabel(gauge.id) },
          { head: "Usage", align: "end", mono: true, cell: (gauge) => formatLimitValue(gauge, gauge.usage) },
          { head: "Peak", align: "end", mono: true, cell: (gauge) => formatLimitValue(gauge, gauge.peak) },
          { head: "Design", align: "end", mono: true, cell: (gauge) => boundText(gauge, "design") },
          { head: "Competition", align: "end", mono: true, cell: (gauge) => boundText(gauge, "competition") },
          { head: "Status", cell: (gauge) => <StatusLamp tone={STATUS[gauge.status].tone}>{STATUS[gauge.status].word}</StatusLamp> },
        ]}
      />
    </ChartTable>
  </Card>
);
