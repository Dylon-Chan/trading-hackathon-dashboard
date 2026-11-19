import type { ReactNode } from "react";
import type { Dashboard } from "../../contract/dashboard";
import { MiniTimeline } from "../charts/MiniTimeline";
import { useSelectedDate } from "../data";
import { formatDay, formatNumber, formatSeconds } from "../format";
import { viewOf } from "../now";
import type { Span } from "../pages";
import { hrefForDate } from "../route";
import { Card, Num, Stat } from "../ui";
import styles from "./Panels.module.css";

export function RunsPanel({ doc, span }: { readonly doc: Dashboard; readonly span: Span }): ReactNode {
  const [selected] = useSelectedDate();
  const panel = doc.features.pipeline;
  const error = panel.state === "error" ? panel.source : null;
  const day = viewOf(panel)?.days.find((entry) => entry.date === selected) ?? null;
  const title = selected === null || selected === doc.focus ? "Runs today" : `Runs, ${formatDay(selected)}`;
  if (selected === null || day === null) return <Card title={title} span={span} error={error} empty="No runs yet" />;
  return (
    <Card title={title} span={span} error={error} to={hrefForDate("/agents", selected)}>
      <div className={styles["runStats"]}>
        <Stat label="Runs">
          <Num value={day.runs.length} format={(value) => formatNumber(value, 0)} flash="neutral" />
        </Stat>
        <Stat label="Failed">
          <Num value={day.failed} format={(value) => formatNumber(value, 0)} flash="neutral" />
        </Stat>
        <Stat label="Credits">
          <Num value={day.credits} format={(value) => formatNumber(value, 1)} flash="neutral" />
        </Stat>
        <Stat label="Active">
          <Num value={day.activeSeconds} format={formatSeconds} flash="neutral" />
        </Stat>
      </div>
      <div className={styles["runTimeline"]}>
        <MiniTimeline runs={day.runs} calendar={doc.calendar} />
      </div>
    </Card>
  );
}
