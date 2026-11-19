import type { PipelineView } from "../../contract/dashboard";
import type { Books } from "../books";
import { groupBy, sum } from "./math";

/**
 * Feature 8. Runs grouped by date, newest day first, setup checks included and marked.
 * failed = outcome terminated or halted (`halted` already means a failure halt; a 15:50 flatten leaves the run `ok`).
 */
export function derivePipeline(books: Books): PipelineView {
  const byDate = groupBy(books.runs.runs, (run) => run.date);
  return {
    days: [...byDate.entries()]
      .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
      .map(([date, runs]) => ({
        date,
        runs,
        failed: runs.filter((run) => run.outcome.kind === "terminated" || run.outcome.kind === "halted").length,
        credits: sum(runs.map((run) => run.credits)),
        activeSeconds: sum(runs.map((run) => run.activeSeconds)),
      })),
  };
}
