import type { LegsView } from "../../contract/dashboard";
import type { Books } from "../books";

export const LEG_RULES = {
  documented: { minTrades: 20 },
  reachable: { minTrades: 5, cumulativeRAtOrBelow: -3 },
} as const;

/**
 * Feature 11. The documented rule is the trading repo's (`docs/strategy.md`). The reachable rule is this dashboard's.
 * Per leg in config.legs, closed trades in exit order with r not null:
 *   documented.valueTestFails = expectancyUsd (net) < 0          fired = closed ≥ 20 and valueTestFails
 *   reachable.valueTestFails  = cumulativeR ≤ −3                 fired = closed ≥ 5 and valueTestFails
 *   state = invalidated when either fired; watch when either valueTestFails; else ok
 */
export function deriveLegs(books: Books): LegsView {
  throw new Error("not implemented");
}
