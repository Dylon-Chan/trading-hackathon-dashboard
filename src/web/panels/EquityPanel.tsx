import { useState } from "react";
import { FEATURES } from "../../contract/dashboard";
import { EquityChart } from "../charts/EquityChart";
import { ChartTable } from "../charts/Tooltip";
import { useDashboard, useNow, useSelectedDate } from "../data";
import { formatDay, formatNumber } from "../format";
import type { PanelComponent } from "../panels";
import { dataChip, marketIsOpen } from "../session";
import { Card, DataTable, PillTabs, Signed } from "../ui";

type Scope = "all" | "day";

/** The reader's choice, kept for the visit: leaving the page and coming back does not undo it. */
let chosen: Scope | null = null;

export const EquityPanel: PanelComponent<"equity"> = ({ view, doc, span, rows, error }) => {
  const [selected] = useSelectedDate();
  const now = useNow(15);
  const { unreachable } = useDashboard();
  const open = marketIsOpen(now, doc.calendar);
  const live = dataChip(doc, now, unreachable).tone === "live";
  const [scope, setScope] = useState<Scope | null>(chosen);
  const picked = selected !== null && view.days.some((day) => day.date === selected) ? selected : null;
  const liveDay = open && picked !== null && picked === doc.focus && (view.days.find((day) => day.date === picked)?.samples.length ?? 0) > 0;
  const wanted: Scope = scope ?? (liveDay ? "day" : "all");
  const mode: Scope = wanted === "day" && picked !== null ? "day" : "all";
  return (
    <Card
      title={FEATURES.equity.title}
      span={span}
      rows={rows}
      error={error}
      aside={
        <PillTabs<Scope>
          label="Range"
          value={mode}
          onChange={(next) => {
            chosen = next;
            setScope(next);
          }}
          options={[
            { value: "all", label: "All" },
            { value: "day", label: picked === null ? "Day" : formatDay(picked), mono: picked !== null, disabled: picked === null },
          ]}
        />
      }
    >
      <EquityChart view={view} calendar={doc.calendar} height={300} day={mode === "day" ? picked : null} live={live} />
      <ChartTable>
        <DataTable
          label="Equity by session"
          rows={[...view.days].reverse()}
          rowKey={(day) => day.date}
          columns={[
            { head: "Session", mono: true, cell: (day) => formatDay(day.date) },
            { head: "Open", align: "end", mono: true, stack: "figure", cell: (day) => `$${formatNumber(day.open)}` },
            { head: "Close", align: "end", mono: true, stack: "figure", cell: (day) => (day.close === null ? "—" : `$${formatNumber(day.close)}`) },
            { head: "Day P&L", align: "end", cell: (day) => <Signed value={day.close === null ? null : day.close - day.open} format="usd" /> },
            { head: "Return", align: "end", cell: (day) => <Signed value={day.close === null ? null : day.close / day.open - 1} format="percent" /> },
          ]}
        />
      </ChartTable>
    </Card>
  );
};
