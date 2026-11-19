import { useCallback, useMemo } from "react";
import { FEATURES } from "../../contract/dashboard";
import type { DataIssue, Run, RunId } from "../../contract/vocabulary";
import { ChartTable } from "../charts/Tooltip";
import { PipelineTimeline, TimelineLegend, outcomeWord } from "../charts/PipelineTimeline";
import { useSelectedDate } from "../data";
import { formatNumber, formatSeconds, humanise } from "../format";
import { AGENT_LABELS } from "../labels";
import type { PanelComponent } from "../panels";
import { patchParams, useRoute } from "../route";
import { Card, Clock, DataTable, Stat, StatusLamp, Untrusted } from "../ui";
import styles from "./Panels.module.css";
import { RunDetail, RunSheet, outcomeTone } from "./RunSheet";

/** The day's runs as lanes, one per schedule family. A click opens the run's threads in a side sheet, and the run id lives in the URL. */
export const PipelinePanel: PanelComponent<"pipeline"> = ({ view, doc, span, rows, error }) => {
  const [selected] = useSelectedDate();
  const { params } = useRoute();
  const day = view.days.find((entry) => entry.date === selected) ?? null;
  const openId = params.get("run");
  const open = useMemo(() => (openId === null ? null : (day?.runs.find((run) => run.id === openId) ?? null)), [day, openId]);
  const onOpen = useCallback((id: RunId) => { patchParams({ run: id }); }, []);
  const onClose = useCallback(() => { patchParams({ run: null }); }, []);

  if (day === null) return <Card title={FEATURES.pipeline.title} span={span} rows={rows} error={error} empty="No runs yet" />;
  return (
    <Card title={FEATURES.pipeline.title} span={span} rows={rows} error={error}>
      <div className={styles["split"]}>
        <Stat label="Runs">{formatNumber(day.runs.length, 0)}</Stat>
        <Stat label="Failed">{formatNumber(day.failed, 0)}</Stat>
        <Stat label="Credits">{formatNumber(day.credits, 1)}</Stat>
        <Stat label="Active">{formatSeconds(day.activeSeconds)}</Stat>
      </div>
      <PipelineTimeline runs={day.runs} calendar={doc.calendar} selected={open?.id ?? null} onOpen={onOpen} />
      <TimelineLegend />
      <ChartTable label="Runs" open fill>
        <DataTable<Run>
          label="Runs"
          fill
          rows={day.runs}
          rowKey={(run) => run.id}
          columns={[
            { head: "Start (ET)", nowrap: true, cell: (run) => <Clock at={run.startedAt} calendar={doc.calendar} seconds /> },
            { head: "Run", nowrap: true, cell: (run) => <Untrusted text={run.title} /> },
            { head: "Agents", cell: (run) => run.agents.map((agent) => AGENT_LABELS[agent.agent]).join(", ") },
            { head: "Active", align: "end", mono: true, nowrap: true, cell: (run) => formatSeconds(run.activeSeconds) },
            { head: "Credits", align: "end", mono: true, cell: (run) => run.credits.toFixed(1) },
            { head: "Outcome", nowrap: true, cell: (run) => <StatusLamp tone={outcomeTone(run)}>{outcomeWord(run)}</StatusLamp> },
          ]}
          detail={(run) => <RunDetail run={run} calendar={doc.calendar} />}
        />
      </ChartTable>
      {doc.issues.length === 0 ? null : (
        <ChartTable label="Data issues">
          <DataTable<DataIssue>
            label="Data issues"
            dense
            rows={doc.issues}
            rowKey={(issue) => issue.code}
            columns={[
              { head: "Issue", cell: (issue) => humanise(issue.code) },
              { head: "Effect", cell: (issue) => issue.effect },
              { head: "Count", align: "end", mono: true, cell: (issue) => issue.count },
            ]}
          />
        </ChartTable>
      )}
      {open === null ? null : <RunSheet run={open} calendar={doc.calendar} onClose={onClose} />}
    </Card>
  );
};
