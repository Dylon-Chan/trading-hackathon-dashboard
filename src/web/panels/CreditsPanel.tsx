import { FEATURES } from "../../contract/dashboard";
import type { AgentRole } from "../../contract/vocabulary";
import { BarChart, type Bar } from "../charts/BarChart";
import { TipHead, TipRow, ChartTable } from "../charts/Tooltip";
import { formatDay, formatNumber } from "../format";
import { AGENT_LABELS } from "../labels";
import type { PanelComponent } from "../panels";
import { Card, DataTable, Grow, Num, Stat } from "../ui";
import styles from "./Panels.module.css";

const formatCredits = (value: number): string => formatNumber(value, 1);

export const CreditsPanel: PanelComponent<"credits"> = ({ view, span, rows, error }) => {
  const bars: readonly Bar[] = view.byDay.map((day) => ({
    key: day.date,
    label: formatDay(day.date),
    value: day.credits,
    valueText: formatNumber(day.credits, 1),
    tone: "series",
    tip: (
      <>
        <TipHead>{formatDay(day.date)}</TipHead>
        <TipRow name="Credits">{formatNumber(day.credits, 1)}</TipRow>
        <TipRow name="Running total">{formatNumber(day.runningTotal, 1)}</TipRow>
      </>
    ),
  }));
  const agents = (Object.entries(view.byAgent) as [AgentRole, number][]).sort((a, b) => b[1] - a[1]);
  const peak = Math.max(1, ...agents.map(([, credits]) => credits));
  return (
    <Card title={FEATURES.credits.title} span={span} rows={rows} error={error}>
      <Stat label="Total" size="hero">
        <Num value={view.total} format={formatCredits} flash="neutral" />
      </Stat>
      <div className={styles["split"]}>
        <Stat label="Per closed trade">{view.perClosedTrade === null ? "—" : <Num value={view.perClosedTrade} format={formatCredits} flash="neutral" />}</Stat>
        <Stat label="Setup checks">
          <Num value={view.setupChecks} format={formatCredits} flash="neutral" />
        </Stat>
      </div>
      <BarChart bars={bars} height={170} label="Credits per day" />
      <ul className={styles["list"]} aria-label="Credits per agent">
        {agents.map(([agent, credits], index) => (
          <li key={agent} className={styles["item"]}>
            <span>{AGENT_LABELS[agent]}</span>
            <span className="num">{formatNumber(credits, 1)}</span>
            <span className={styles["thin"]} aria-hidden="true">
              <Grow className={styles["thinFill"] ?? ""} index={index} percent={(credits / peak) * 100} />
            </span>
          </li>
        ))}
      </ul>
      <ChartTable>
        <DataTable
          label="Credits per day"
          dense
          rows={view.byDay}
          rowKey={(day) => day.date}
          columns={[
            { head: "Session", mono: true, cell: (day) => formatDay(day.date) },
            { head: "Credits", align: "end", mono: true, cell: (day) => formatNumber(day.credits, 1) },
            { head: "Running total", align: "end", mono: true, cell: (day) => formatNumber(day.runningTotal, 1) },
          ]}
        />
      </ChartTable>
    </Card>
  );
};
