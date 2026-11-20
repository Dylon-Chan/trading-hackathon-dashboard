import type { ReactNode } from "react";
import { FEATURES, type Dashboard, type LivePosition } from "../../contract/dashboard";
import type { BrokerOrder } from "../../contract/vocabulary";
import { formatNumber, formatPrice, formatRatio } from "../format";
import { symbolOf } from "../labels";
import { lastClosedTrade } from "../now";
import type { PanelComponent } from "../panels";
import { hrefFor, useRoute } from "../route";
import { Card, Clock, DataTable, Signed } from "../ui";
import styles from "./Panels.module.css";

/** A flat account is not an empty card: it says so at stat size, and shows the last trade that closed. */
function FlatState({ doc }: { readonly doc: Dashboard }): ReactNode {
  const trade = lastClosedTrade(doc);
  return (
    <div className={styles["flatState"]}>
      <p className={styles["flatWord"]}>Flat</p>
      {trade?.exit == null ? null : (
        <div className={styles["closed"]}>
          <span className={styles["label"]}>Last closed</span>
          <div className={styles["closedRow"]}>
            <span className={styles["symbol"]}>{symbolOf(trade.ticker)}</span>
            <span className={styles["muted"]}>{trade.side === "long" ? "Long" : "Short"}</span>
            <Signed value={trade.netPnlUsd} format="usd" />
            <Signed value={trade.r} format="r" />
            <span className={styles["closedAt"]}>
              <Clock at={trade.exit.at} calendar={doc.calendar} />
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export const LivePanel: PanelComponent<"live"> = ({ view, doc, size, span, rows, error }) => {
  const route = useRoute();
  return (
    <Card title={FEATURES.live.title} span={span} rows={rows} error={error} to={size === "tile" ? hrefFor("/trades", route) : undefined}>
      {view.positions.length === 0 ? (
        <FlatState doc={doc} />
      ) : (
        <DataTable<LivePosition>
          label="Open positions"
          rows={view.positions}
          rowKey={(position) => position.ticker}
          columns={[
            { head: "Symbol", cell: (position) => <span className={styles["symbol"]}>{symbolOf(position.ticker)}</span> },
            { head: "Qty", align: "end", mono: true, cell: (position) => formatNumber(position.qty, 0) },
            { head: "Price", align: "end", mono: true, cell: (position) => formatPrice(position.price) },
            { head: "Stop", align: "end", mono: true, cell: (position) => (position.stop === null ? "—" : formatPrice(position.stop.price)) },
            { head: "To stop", align: "end", mono: true, cell: (position) => (position.distanceToStop === null ? "—" : formatRatio(position.distanceToStop, 1)) },
            { head: "P&L", align: "end", cell: (position) => <Signed value={position.unrealisedPnlUsd} format="usd" /> },
          ]}
        />
      )}
      {view.openOrders.length === 0 ? null : (
        <DataTable<BrokerOrder>
          label="Open orders"
          rows={view.openOrders}
          rowKey={(order) => order.id}
          columns={[
            { head: "Order", mono: true, cell: (order) => order.id },
            { head: "Symbol", cell: (order) => symbolOf(order.ticker) },
            { head: "Side", cell: (order) => order.side },
            { head: "Qty", align: "end", mono: true, cell: (order) => formatNumber(order.qty, 0) },
            { head: "Limit", align: "end", mono: true, cell: (order) => (order.limitPrice === null ? "—" : formatPrice(order.limitPrice)) },
            { head: "Sent", cell: (order) => <Clock at={order.createdAt} calendar={doc.calendar} /> },
          ]}
        />
      )}
    </Card>
  );
};
