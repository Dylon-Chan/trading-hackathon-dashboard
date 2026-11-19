import { FEATURES } from "../../contract/dashboard";
import type { Trade } from "../../contract/vocabulary";
import type { PanelComponent } from "../panels";
import { Card, Clock, DataTable, Signed, Untrusted } from "../ui";

export const TradesPanel: PanelComponent<"trades"> = ({ view, doc, size, error }) => (
  <Card title={FEATURES.trades.title} span={size === "tile" ? 2 : 4} to={size === "tile" ? "#/trades" : undefined} error={error}>
    <DataTable<Trade>
      rows={size === "tile" ? view.rows.slice(0, 4) : view.rows}
      rowKey={(trade) => trade.id}
      columns={[
        { head: "Symbol", cell: (trade) => trade.ticker },
        { head: "Entry", cell: (trade) => <Clock at={trade.entry.at} calendar={doc.calendar} withDate /> },
        { head: "Exit", cell: (trade) => trade.exit && <Clock at={trade.exit.at} calendar={doc.calendar} /> },
        { head: "P&L", align: "end", cell: (trade) => <Signed value={trade.netPnlUsd} format="usd" /> },
        { head: "R", align: "end", cell: (trade) => <Signed value={trade.r} format="r" /> },
        { head: "Exit reason", cell: (trade) => trade.exitReason && <Untrusted text={trade.exitReason} clamp={1} /> },
        { head: "Order", cell: (trade) => trade.exit?.orderId ?? trade.entry.orderId },
      ]}
    />
  </Card>
);
