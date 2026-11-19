import { FEATURES, type LimitGauge } from "../../contract/dashboard";
import { ChartTable } from "../charts/Tooltip";
import { useNow } from "../data";
import type { PanelComponent } from "../panels";
import { marketIsOpen } from "../session";
import { Card, DataTable, RingGauge, StatusLamp, formatLimitValue, limitLabel, type LampTone } from "../ui";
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

/** Limits against usage as a row of ring gauges, with the figures in a table beneath them. */
export const LimitsPanel: PanelComponent<"limits"> = ({ view, doc, span, rows, error }) => {
  const atRest = !marketIsOpen(useNow(15), doc.calendar);
  return (
    <Card title={FEATURES.limits.title} span={span} rows={rows} error={error}>
      <div className={styles["gauges"]}>
        {view.gauges.map((gauge) => (
          <RingGauge key={gauge.id} gauge={gauge} atRest={atRest} />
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
};
