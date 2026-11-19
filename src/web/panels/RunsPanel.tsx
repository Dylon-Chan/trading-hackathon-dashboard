import type { ReactNode } from "react";
import type { Dashboard } from "../../contract/dashboard";
import { MiniTimeline } from "../charts/MiniTimeline";
import { useSelectedDate } from "../data";
import { formatDay, formatNumber, formatSeconds } from "../format";
import { viewOf } from "../now";
import type { Span } from "../pages";
import { hrefForDate } from "../route";
import { Card, Num } from "../ui";
import { cx } from "../ui/cx";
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
      <div className={styles["rows"]}>
        <div className={styles["row"]}>
          <span className={styles["label"]}>Runs</span>
          <span className={cx("num", styles["runFigure"])}>
            <Num value={day.runs.length} format={(value) => formatNumber(value, 0)} flash="neutral" />
          </span>
        </div>
        <div className={styles["row"]}>
          <span className={styles["label"]}>Failed</span>
          <span className={cx("num", styles["runFigure"])}>
            <Num value={day.failed} format={(value) => formatNumber(value, 0)} flash="neutral" />
          </span>
        </div>
        <div className={styles["row"]}>
          <span className={styles["label"]}>Credits</span>
          <span className={cx("num", styles["runFigure"])}>
            <Num value={day.credits} format={(value) => formatNumber(value, 1)} flash="neutral" />
          </span>
        </div>
        <div className={styles["row"]}>
          <span className={styles["label"]}>Active</span>
          <span className={cx("num", styles["runFigure"])}>
            <Num value={day.activeSeconds} format={formatSeconds} flash="neutral" />
          </span>
        </div>
      </div>
      <div className={styles["runTimeline"]}>
        <MiniTimeline runs={day.runs} calendar={doc.calendar} />
      </div>
    </Card>
  );
}
