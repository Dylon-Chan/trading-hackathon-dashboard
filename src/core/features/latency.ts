import type { LatencyView } from "../../contract/dashboard";
import type { Books } from "../books";

/**
 * Feature 10.
 *   cycles = trading runs of kind entries or spy_close that have a trace
 *   hop i = MILESTONES[i] → MILESTONES[i+1]; a cycle contributes to a hop only when both ends were reached
 *   medians per hop, endToEnd over cycles that reached order-sent
 */
export function deriveLatency(books: Books): LatencyView {
  throw new Error("not implemented");
}
