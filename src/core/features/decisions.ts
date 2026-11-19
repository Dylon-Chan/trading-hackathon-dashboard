import type { DecisionsView } from "../../contract/dashboard";
import type { Books } from "../books";

/** Feature 3. Per date: totals by action over ALL entries, setupChecks count, resource = decisionsPath(date). */
export function deriveDecisionIndex(books: Books): DecisionsView {
  throw new Error("not implemented");
}
