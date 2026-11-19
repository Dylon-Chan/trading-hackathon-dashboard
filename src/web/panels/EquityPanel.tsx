import { useState } from "react";
import { FEATURES } from "../../contract/dashboard";
import { EquityChart } from "../charts/EquityChart";
import { ChartTable } from "../charts/Tooltip";
import { useSelectedDate } from "../data";
import { formatDay, formatNumber } from "../format";
import type { PanelComponent } from "../panels";
import { Card, DataTable, PillTabs, Signed } from "../ui";

type Scope = "all" | "day";

/** Daily closes and the intraday samples. The tabs switch between every session and the day picked in the header. */
export const EquityPanel: PanelComponent<"equity"> = ({ view, doc, span, rows, error }) => {
  const [selected] = useSelectedDate();
  const [scope, setScope] = useState<Scope>("all");
  const picked = selected !== null && view.days.some((day) => day.date === selected) ? selected : null;
  const mode: Scope = scope === "day" && picked !== null ? "day" : "all";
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
          onChange={setScope}
          options={[
            { value: "all", label: "All" },
            { value: "day", label: picked === null ? "Day" : formatDay(picked), mono: picked !== null, disabled: picked === null },
          ]}
        />
      }
    >
      <EquityChart view={view} calendar={doc.calendar} height={300} day={mode === "day" ? picked : null} />
      <ChartTable>
        <DataTable
          label="Equity by session"
          rows={[...view.days].reverse()}
          rowKey={(day) => day.date}
          columns={[
            { head: "Session", mono: true, cell: (day) => formatDay(day.date) },
            { head: "Open", align: "end", mono: true, cell: (day) => `$${formatNumber(day.open)}` },
            { head: "Close", align: "end", mono: true, cell: (day) => (day.close === null ? "—" : `$${formatNumber(day.close)}`) },
            { head: "Day P&L", align: "end", cell: (day) => <Signed value={day.close === null ? null : day.close - day.open} format="usd" /> },
            { head: "Return", align: "end", cell: (day) => <Signed value={day.close === null ? null : day.close / day.open - 1} format="percent" /> },
          ]}
        />
      </ChartTable>
    </Card>
  );
};
