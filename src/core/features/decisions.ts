import { decisionsPath, type DecisionDayIndex, type DecisionPage, type DecisionsView } from "../../contract/dashboard";
import { ACTIONS, type Action } from "../../contract/vocabulary";
import type { Books } from "../books";
import { groupBy } from "./math";

/** Feature 3. Per date: totals by action over every line, setup checks included, newest day first. */
export function deriveDecisionIndex(books: Books): DecisionsView {
  const days: DecisionDayIndex[] = decisionPages(books)
    .map((page) => {
      const byAction = Object.fromEntries(ACTIONS.map((action) => [action, 0])) as Record<Action, number>;
      for (const row of page.rows) byAction[row.action] += 1;
      return {
        date: page.date,
        resource: decisionsPath(page.date),
        total: page.rows.length,
        byAction,
        setupChecks: page.rows.filter((row) => row.provenance === "setup-check").length,
      };
    })
    .reverse();
  return { days };
}

/** One page per session, every journal line in time order. Published beside the dashboard. */
export function decisionPages(books: Books): readonly DecisionPage[] {
  const byDate = groupBy(books.journal.entries, (entry) => entry.decision.date);
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, entries]) => ({ schema: 1, date, rows: entries.map((entry) => entry.decision) }));
}
