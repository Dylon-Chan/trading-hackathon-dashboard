import { MILESTONES, type LatencyView } from "../../contract/dashboard";
import type { Books } from "../books";
import { median } from "./math";

/**
 * Feature 10.
 *   cycles = trading runs of kind entries or spy_close that have a trace
 *   hop i = MILESTONES[i] → MILESTONES[i+1]; a cycle contributes to a hop only when both ends were reached
 *   medians per hop, endToEnd over cycles that reached order-sent
 */
export function deriveLatency(books: Books): LatencyView {
  const cycles = books.runs.trading.flatMap((run) => {
    const trace = books.runs.traces.get(run.id);
    if ((run.kind !== "entries" && run.kind !== "spy_close") || trace === undefined) return [];
    return [{ runId: run.id, cycleId: run.cycleId, startedAt: run.startedAt, reached: trace.reached }];
  });
  const secondsBetween = (from: number, to: number): number[] =>
    cycles.flatMap(({ reached }) => {
      const start = reached[from];
      const end = reached[to];
      return start === null || start === undefined || end === null || end === undefined ? [] : [(end - start) / 1000];
    });
  const medians = MILESTONES.slice(1).map((to, index) => {
    const seconds = secondsBetween(index, index + 1);
    return { from: MILESTONES[index] ?? MILESTONES[0], to, medianSeconds: median(seconds), n: seconds.length };
  });
  const endToEnd = secondsBetween(0, MILESTONES.length - 1);
  return { cycles, medians, endToEnd: { medianSeconds: median(endToEnd), n: endToEnd.length } };
}
