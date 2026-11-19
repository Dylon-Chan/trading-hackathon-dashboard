import type { TradesView } from "../../contract/dashboard";
import type { Books } from "../books";

/** Feature 7. rows = books.trades newest first; reconciliation = the fee reconciliation of every session that ended flat with a close. */
export function deriveTrades(books: Books): TradesView {
  const reconciliation: TradesView["reconciliation"][number][] = [];
  for (const day of [...books.fees.values()].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    if (day.basis !== "reconciled" || day.equityChangeUsd === null) continue;
    reconciliation.push({
      date: day.date,
      grossPnlUsd: day.grossPnlUsd,
      equityChangeUsd: day.equityChangeUsd,
      feesUsd: day.grossPnlUsd - day.equityChangeUsd,
      filledOrders: day.filledOrders,
    });
  }
  return { rows: [...books.trades].sort((a, b) => b.entry.at - a.entry.at), reconciliation };
}
