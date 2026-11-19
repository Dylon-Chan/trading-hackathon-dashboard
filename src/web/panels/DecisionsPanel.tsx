import { FEATURES, filterDecisions } from "../../contract/dashboard";
import { useDecisionFilter, useDecisionPage } from "../data";
import type { PanelComponent } from "../panels";
import { Card, DataTable, PillTabs, Untrusted, UntrustedBlock } from "../ui";

/** Filters live in the URL, rows come from one file per session. `view` is the per-day index. */
export const DecisionsPanel: PanelComponent<"decisions"> = ({ error }) => {
  const [filter, setFilter] = useDecisionFilter();
  const { data: page } = useDecisionPage(filter?.date ?? null);
  if (filter === null || page === null) return <Card title={FEATURES.decisions.title} span={4} error={error} empty />;
  const rows = filterDecisions(page, filter);
  return (
    <Card
      title={FEATURES.decisions.title}
      span={4}
      error={error}
      aside={
        <PillTabs
          value={filter.action ?? "all"}
          onChange={(value) => setFilter({ action: value === "all" ? null : value })}
          options={[
            { value: "all", label: "All" },
            { value: "ENTER", label: "Enter" },
            { value: "EXIT", label: "Exit" },
            { value: "REJECT", label: "Reject" },
            { value: "HALT", label: "Halt" },
          ]}
        />
      }
    >
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        columns={[
          { head: "Time", cell: (row) => row.at },
          { head: "Agent", cell: (row) => row.agent },
          { head: "Action", cell: (row) => row.action },
          { head: "Symbol", cell: (row) => row.ticker },
          { head: "Reason", cell: (row) => <Untrusted text={row.reason} clamp={1} /> },
        ]}
        detail={(row) => <UntrustedBlock content={row.data} />}
      />
    </Card>
  );
};
