import { FEATURES } from "../../contract/dashboard";
import type { Trade, TradeCheck } from "../../contract/vocabulary";
import { BarChart, type Bar } from "../charts/BarChart";
import { TipHead, TipRow } from "../charts/Tooltip";
import { formatNumber, formatPrice, formatSigned } from "../format";
import { LEG_LABELS, symbolOf } from "../labels";
import type { PanelComponent } from "../panels";
import { Card, Clock, DataTable, Signed, Untrusted } from "../ui";
import styles from "./Panels.module.css";
import { ReconciliationCard } from "./ReconciliationCard";

const CHECK_LABELS: Readonly<Record<TradeCheck, string>> = {
  "exit-logged-twice": "Exit logged twice",
  "journal-pnl-differs-from-fills": "Journal P&L differs from fills",
  "journal-risk-differs-from-fill-and-stop": "Journal risk differs from fill and stop",
  "stop-recovered-from-order-text": "Stop read from order text",
  "no-stop-on-record": "No stop on record",
  "fees-carried-from-earlier-session": "Fees carried from an earlier session",
  "fees-unknown": "Fees unknown",
};

export const TradesPanel: PanelComponent<"trades"> = ({ view, doc, span, rows, error }) => {
  const closed = view.rows.filter((trade) => trade.exit !== null && trade.netPnlUsd !== null).sort((a, b) => (a.exit?.at ?? 0) - (b.exit?.at ?? 0));
  const bars: readonly Bar[] = closed.map((trade) => ({
    key: trade.id,
    label: symbolOf(trade.ticker),
    value: trade.netPnlUsd ?? 0,
    valueText: formatSigned(trade.netPnlUsd ?? 0, "usd").text,
    tone: (trade.netPnlUsd ?? 0) >= 0 ? "gain" : "loss",
    tip: (
      <>
        <TipHead>{`${symbolOf(trade.ticker)} ${LEG_LABELS[trade.leg]}`}</TipHead>
        <TipRow name="Net P&L">
          <Signed value={trade.netPnlUsd} format="usd" />
        </TipRow>
        <TipRow name="Result">
          <Signed value={trade.r} format="r" />
        </TipRow>
        <TipRow name="Fees">${formatNumber(trade.feesUsd ?? 0)}</TipRow>
      </>
    ),
  }));
  const metrics = doc.features.metrics;
  const reporter = metrics.state === "empty" || metrics.view === null ? null : metrics.view.reporter;
  return (
    <>
      <Card title={FEATURES.trades.title} span={span} rows={rows} error={error}>
        <DataTable<Trade>
          label="Trades"
          rows={view.rows}
          rowKey={(trade) => trade.id}
          columns={[
            { head: "Symbol", cell: (trade) => <span className={styles["symbol"]}>{symbolOf(trade.ticker)}</span> },
            { head: "Leg", nowrap: true, stack: "figure", cell: (trade) => LEG_LABELS[trade.leg] },
            { head: "Side", cell: (trade) => (trade.side === "long" ? "Long" : "Short") },
            { head: "Entry", nowrap: true, stack: "figure", cell: (trade) => <Clock at={trade.entry.at} calendar={doc.calendar} withDate /> },
            { head: "Entry price", align: "end", mono: true, stack: "figure", cell: (trade) => formatPrice(trade.entry.price) },
            { head: "Exit", nowrap: true, stack: "figure", cell: (trade) => (trade.exit === null ? <span className={styles["muted"]}>Open</span> : <Clock at={trade.exit.at} calendar={doc.calendar} />) },
            { head: "Exit price", align: "end", mono: true, stack: "figure", cell: (trade) => (trade.exit === null ? "—" : formatPrice(trade.exit.price)) },
            { head: "Qty", align: "end", mono: true, stack: "figure", cell: (trade) => formatNumber(trade.qty, 0) },
            { head: "Stop", align: "end", mono: true, stack: "figure", cell: (trade) => (trade.stopPrice === null ? "—" : formatPrice(trade.stopPrice)) },
            { head: "P&L", align: "end", cell: (trade) => <Signed value={trade.netPnlUsd} format="usd" /> },
            { head: "R", align: "end", cell: (trade) => <Signed value={trade.r} format="r" /> },
            {
              head: "Exit reason",
              stack: "text",
              cell: (trade) => (
                <>
                  {trade.exitReason === null ? <span className={styles["muted"]}>—</span> : <Untrusted text={trade.exitReason} clamp={2} />}
                  {trade.checks.map((check) => (
                    <div key={check} className={styles["legRule"]}>
                      {CHECK_LABELS[check]}
                    </div>
                  ))}
                </>
              ),
            },
            {
              head: "Orders",
              mono: true,
              nowrap: true,
              stack: "figure",
              cell: (trade) => (
                <span className={styles["muted"]}>
                  {trade.entry.orderId ?? "—"}
                  {trade.exit?.orderId === undefined || trade.exit.orderId === null ? "" : ` → ${trade.exit.orderId}`}
                </span>
              ),
            },
          ]}
        />
      </Card>
      <ReconciliationCard reporter={reporter} reconciliation={view.reconciliation} error={error} />
      <Card title="P&L per trade" span={6} order={2} error={error} {...(bars.length === 0 ? { empty: "No closed trades yet" } : {})}>
        {bars.length === 0 ? null : <BarChart bars={bars} height={300} label="Net profit and loss per closed trade" />}
      </Card>
    </>
  );
};
