import type { CreditsView } from "../../contract/dashboard";
import type { AgentRole } from "../../contract/vocabulary";
import type { Books } from "../books";
import { groupBy, sum } from "./math";

/**
 * Feature 12. Totals come from each session's `usage.total_credits`, which includes sandbox time.
 * byAgent comes from thread usage, which does not, so it sums to a little less than the total.
 * perClosedTrade = credits of trading runs / closed trades.
 */
export function deriveCredits(books: Books): CreditsView {
  const { runs, trading } = books.runs;
  const total = sum(runs.map((run) => run.credits));
  const tradingCredits = sum(trading.map((run) => run.credits));
  let runningTotal = 0;
  const byDay = [...groupBy(runs, (run) => run.date).entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, dayRuns]) => {
      const credits = sum(dayRuns.map((run) => run.credits));
      runningTotal += credits;
      const byTemplate: Partial<Record<AgentRole, number>> = {};
      for (const run of dayRuns) byTemplate[run.template] = (byTemplate[run.template] ?? 0) + run.credits;
      return { date, credits, runningTotal, byTemplate };
    });
  const byAgent: Partial<Record<AgentRole, number>> = {};
  for (const run of runs) for (const thread of run.agents) byAgent[thread.agent] = (byAgent[thread.agent] ?? 0) + thread.credits;
  const closed = books.trades.filter((trade) => trade.exit !== null).length;
  return { total, setupChecks: total - tradingCredits, byDay, byAgent, perClosedTrade: closed === 0 ? null : tradingCredits / closed };
}
