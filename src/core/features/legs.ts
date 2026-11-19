import type { LegState, LegsView, RuleEvaluation } from "../../contract/dashboard";
import type { Books } from "../books";
import { mean } from "./math";

export const LEG_RULES = {
  documented: { minTrades: 20 },
  reachable: { minTrades: 5, cumulativeRAtOrBelow: -3 },
} as const;

function evaluate(minTrades: number, cumulativeRAtOrBelow: number | null, closed: number, valueTestFails: boolean): RuleEvaluation {
  return {
    minTrades,
    cumulativeRAtOrBelow,
    tradesShort: Math.max(0, minTrades - closed),
    valueTestFails,
    fired: closed >= minTrades && valueTestFails,
  };
}

/**
 * Feature 11. The documented rule is the trading repo's (`docs/strategy.md`). The reachable rule is this dashboard's.
 * Per leg in config.legs, closed trades in exit order:
 *   documented.valueTestFails = expectancyUsd (net) < 0          fired = closed ≥ 20 and valueTestFails
 *   reachable.valueTestFails  = cumulativeR ≤ −3                 fired = closed ≥ 5 and valueTestFails
 *   state = invalidated when either fired; watch when either valueTestFails; else ok
 */
export function deriveLegs(books: Books): LegsView {
  const legs: LegState[] = books.config.legs.map((leg) => {
    const closed = books.trades
      .filter((trade) => trade.leg === leg && trade.exit !== null && trade.netPnlUsd !== null)
      .sort((a, b) => (a.exit?.at ?? 0) - (b.exit?.at ?? 0));
    let cumulativeR = 0;
    const curve = closed.flatMap((trade) => {
      if (trade.r === null) return [];
      cumulativeR += trade.r;
      return [{ tradeId: trade.id, cumulativeR }];
    });
    const expectancyUsd = mean(closed.map((trade) => trade.netPnlUsd ?? 0));
    const documented = evaluate(LEG_RULES.documented.minTrades, null, closed.length, expectancyUsd !== null && expectancyUsd < 0);
    const reachable = evaluate(
      LEG_RULES.reachable.minTrades,
      LEG_RULES.reachable.cumulativeRAtOrBelow,
      closed.length,
      cumulativeR <= LEG_RULES.reachable.cumulativeRAtOrBelow,
    );
    const state = documented.fired || reachable.fired ? "invalidated" : documented.valueTestFails || reachable.valueTestFails ? "watch" : "ok";
    return { leg, closed: closed.length, cumulativeR, expectancyUsd, curve, documented, reachable, state };
  });
  return { legs };
}
