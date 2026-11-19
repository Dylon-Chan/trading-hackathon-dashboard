import type { ReactNode } from "react";
import { assertNever } from "../../contract/assert";
import type { ReporterCrossCheck, SourceStatus, TradesView } from "../../contract/dashboard";
import { formatDay, formatNumber, formatRatio } from "../format";
import { Card, DataTable, Signed } from "../ui";
import styles from "./Panels.module.css";

type Difference = ReporterCrossCheck["differences"][number];
type Day = TradesView["reconciliation"][number];

const FIGURES: Readonly<Record<Difference["figure"], string>> = {
  "closed-trades": "Closed trades",
  "hit-rate": "Hit rate",
  expectancy: "Expectancy",
  "profit-factor": "Profit factor",
  "cumulative-return": "Cumulative return",
  "max-drawdown": "Max drawdown",
  sharpe: "Sharpe",
};

const CAUSES: Readonly<Record<Difference["cause"], string>> = {
  "duplicate-exit": "Duplicate exit",
  "gross-vs-net": "Gross vs net",
  unexplained: "Unexplained",
};

function figureValue(figure: Difference["figure"], value: number | null): ReactNode {
  if (value === null) return "—";
  switch (figure) {
    case "closed-trades":
      return formatNumber(value, 0);
    case "hit-rate":
      return formatRatio(value, 1);
    case "expectancy":
      return <Signed value={value} format="usd" />;
    case "cumulative-return":
      return <Signed value={value} format="percent" />;
    case "max-drawdown":
      return formatRatio(value, 2);
    case "profit-factor":
    case "sharpe":
      return formatNumber(value);
    default:
      return assertNever(figure);
  }
}

function ReporterTable({ reporter }: { readonly reporter: ReporterCrossCheck | null }): ReactNode {
  if (reporter === null) return <p className={styles["reconcileNone"]}>No report yet</p>;
  if (reporter.differences.length === 0) return <p className={styles["reconcileNone"]}>No differences</p>;
  return (
    <DataTable<Difference>
      label="Reporter figures against the dashboard"
      dense
      rows={reporter.differences}
      rowKey={(difference) => difference.figure}
      columns={[
        { head: "Figure", nowrap: true, cell: (difference) => FIGURES[difference.figure] },
        { head: "Reporter", align: "end", mono: true, cell: (difference) => figureValue(difference.figure, difference.reporter) },
        { head: "Dashboard", align: "end", mono: true, cell: (difference) => figureValue(difference.figure, difference.dashboard) },
        { head: "Cause", nowrap: true, cell: (difference) => CAUSES[difference.cause] },
      ]}
    />
  );
}

function DaysTable({ days }: { readonly days: readonly Day[] }): ReactNode {
  if (days.length === 0) return <p className={styles["reconcileNone"]}>No closed sessions yet</p>;
  return (
    <DataTable<Day>
      label="Gross P&L against the change in equity"
      dense
      rows={[...days].reverse()}
      rowKey={(day) => day.date}
      columns={[
        { head: "Day", mono: true, nowrap: true, cell: (day) => formatDay(day.date) },
        { head: "Gross P&L", align: "end", cell: (day) => <Signed value={day.grossPnlUsd} format="usd" /> },
        { head: "Equity change", align: "end", cell: (day) => <Signed value={day.equityChangeUsd} format="usd" /> },
        { head: "Implied fees", align: "end", mono: true, cell: (day) => `$${formatNumber(day.feesUsd)}` },
        { head: "Filled orders", align: "end", mono: true, cell: (day) => formatNumber(day.filledOrders, 0) },
      ]}
    />
  );
}

/** The Reporter's own figures against this page's recomputed ones, and each day's gross P&L against the change in equity. */
export function ReconciliationCard({ reporter, reconciliation, error }: { readonly reporter: ReporterCrossCheck | null; readonly reconciliation: TradesView["reconciliation"]; readonly error: SourceStatus["source"] | null }): ReactNode {
  return (
    <Card title="Reconciliation" span={12} error={error}>
      <div className={styles["reconcile"]}>
        <section className={styles["reconcileGroup"]}>
          <h3 className={styles["reconcileTitle"]}>
            <span>Reporter vs dashboard</span>
            {reporter === null ? null : <span className={`num ${styles["muted"] ?? ""}`}>{formatDay(reporter.date)}</span>}
          </h3>
          <ReporterTable reporter={reporter} />
        </section>
        <section className={styles["reconcileGroup"]}>
          <h3 className={styles["reconcileTitle"]}>
            <span>Gross P&amp;L to equity</span>
          </h3>
          <DaysTable days={reconciliation} />
        </section>
      </div>
    </Card>
  );
}
