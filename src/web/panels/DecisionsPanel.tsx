import { useMemo } from "react";
import { FEATURES, filterDecisions } from "../../contract/dashboard";
import { AGENT_ROLES, type Action, type AgentRole } from "../../contract/vocabulary";
import { useDecisionFilter, useDecisionPage } from "../data";
import { formatNumber } from "../format";
import { AGENT_LABELS, symbolOf } from "../labels";
import type { PanelComponent } from "../panels";
import { Card, Clock, DataTable, PillTabs, Select, Switch, Untrusted, UntrustedBlock } from "../ui";
import { ACTION_LABELS, ActionPill, TAB_ACTIONS, collapseSkips } from "./decisionRows";
import styles from "./Panels.module.css";

export const DecisionsPanel: PanelComponent<"decisions"> = ({ view, doc, span, rows: spanRows, error }) => {
  const [filter, setFilter] = useDecisionFilter();
  const { data: page } = useDecisionPage(filter?.date ?? null);
  const indexed = view.days.find((day) => day.date === filter?.date);

  const agents = useMemo(() => AGENT_ROLES.filter((role) => page?.rows.some((row) => row.agent === role) === true), [page]);
  const tickers = useMemo(() => [...new Set((page?.rows ?? []).flatMap((row) => (row.ticker === null ? [] : [row.ticker])))].sort(), [page]);
  const filtered = useMemo(() => (page === null || filter === null ? [] : filterDecisions(page, filter)), [page, filter]);
  const display = useMemo(() => collapseSkips(filtered), [filtered]);

  if (filter === null || indexed === undefined || indexed.total === 0) {
    return <Card title={FEATURES.decisions.title} span={span} rows={spanRows} error={error} empty="No decisions yet" />;
  }
  if (page === null) return <Card title={FEATURES.decisions.title} span={span} rows={spanRows} error={error} loading />;

  return (
    <Card
      title={FEATURES.decisions.title}
      span={span}
      rows={spanRows}
      error={error}
      aside={
        <PillTabs<Action | "all">
          label="Action"
          value={filter.action ?? "all"}
          onChange={(value) => { setFilter({ action: value === "all" ? null : value }); }}
          options={[{ value: "all", label: "All" }, ...TAB_ACTIONS.map((action) => ({ value: action, label: ACTION_LABELS[action] }))]}
        />
      }
    >
      <div className={styles["filters"]}>
        <Select<AgentRole | "all">
          label="Agent"
          value={filter.agent ?? "all"}
          onChange={(value) => { setFilter({ agent: value === "all" ? null : value }); }}
          options={[{ value: "all", label: "All agents" }, ...agents.map((role) => ({ value: role, label: AGENT_LABELS[role] }))]}
        />
        <Select<string>
          label="Symbol"
          value={filter.ticker ?? "all"}
          onChange={(value) => { setFilter({ ticker: value === "all" ? null : (tickers.find((ticker) => ticker === value) ?? null) }); }}
          options={[{ value: "all", label: "All symbols" }, ...tickers.map((ticker) => ({ value: ticker, label: symbolOf(ticker) }))]}
        />
        <Switch label="Setup checks" on={filter.includeSetupChecks} onChange={(on) => { setFilter({ includeSetupChecks: on }); }} />
        <span className={`num ${styles["count"] ?? ""}`}>{formatNumber(display.length, 0)} rows</span>
      </div>
      {display.length === 0 ? (
        <p className={styles["flat"]}>No decisions match</p>
      ) : (
        <DataTable
          label="Decision log"
          scope={[filter.date, filter.agent, filter.action, filter.ticker, filter.includeSetupChecks].join("|")}
          maxHeight={640}
          rows={display}
          rowKey={(entry) => entry.id}
          columns={[
            { head: "Time (ET)", nowrap: true, cell: (entry) => <Clock at={(entry.kind === "decision" ? entry.row : entry.rows[0]!).at} calendar={doc.calendar} seconds /> },
            { head: "Agent", nowrap: true, cell: (entry) => AGENT_LABELS[(entry.kind === "decision" ? entry.row : entry.rows[0]!).agent] },
            {
              head: "Action",
              cell: (entry) =>
                entry.kind === "skips" ? (
                  <ActionPill action="SKIP" />
                ) : (
                  <>
                    <ActionPill action={entry.row.action} />
                    {entry.row.duplicateOf === null ? null : <span className={styles["tag"]}>Duplicate</span>}
                    {entry.row.provenance === "setup-check" ? <span className={styles["tag"]}>Setup check</span> : null}
                  </>
                ),
            },
            {
              head: "Symbol",
              mono: true,
              nowrap: true,
              stack: "figure",
              empty: (entry) => entry.kind === "decision" && entry.row.ticker === null,
              cell: (entry) => (entry.kind === "skips" ? <span className={styles["muted"]}>×{entry.rows.length}</span> : entry.row.ticker === null ? "—" : symbolOf(entry.row.ticker)),
            },
            { head: "Reason", stack: "text", cell: (entry) => <Untrusted text={(entry.kind === "decision" ? entry.row : entry.rows[0]!).reason} clamp={2} /> },
          ]}
          detail={(entry) =>
            entry.kind === "decision" ? (
              <UntrustedBlock content={entry.row.data} />
            ) : (
              <div className={styles["chips"]}>
                {entry.rows.map((row) => (
                  <span key={row.id} className={`${styles["pill"] ?? ""} num`}>
                    {row.ticker === null ? "—" : symbolOf(row.ticker)}
                  </span>
                ))}
              </div>
            )
          }
        />
      )}
    </Card>
  );
};
