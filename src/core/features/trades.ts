import type { TradesView } from "../../contract/dashboard";
import type { Books } from "../books";

/** Feature 7. rows = books.trades newest first; reconciliation = books.fees for sessions with a close. */
export function deriveTrades(books: Books): TradesView {
  throw new Error("not implemented");
}
