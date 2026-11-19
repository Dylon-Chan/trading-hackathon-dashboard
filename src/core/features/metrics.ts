import type { MetricsView } from "../../contract/dashboard";
import type { Books } from "../books";

/**
 * Feature 6.
 *   returns r_i = close_i / close_(i−1) − 1 with close_0 = startEquity; n = returns.length
 *   S_d = mean(r) / sampleStdev(r); null when n < 2 or stdev = 0
 *   sharpe.annualised    = S_d × √252
 *   sharpe.standardError = √((1 + S_d² / 2) / n) × √252
 *   maxDrawdown.closes over closes; .intraday over every observation
 *   trade stats over closed trades on netPnlUsd; a win is netPnlUsd > 0
 *   reporter: latest reports/<date>.json vs these figures. cause "duplicate-exit" when the Reporter's
 *     closed count exceeds ours by the number of duplicated EXIT lines, "gross-vs-net" when the money
 *     figures differ by the fee total, else "unexplained".
 */
export function deriveMetrics(books: Books): MetricsView {
  throw new Error("not implemented");
}
