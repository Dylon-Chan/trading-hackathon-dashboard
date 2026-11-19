import type { EquityView } from "../../contract/dashboard";
import type { Books } from "../books";

/**
 * Feature 1.
 *   days: every session up to the focus session with a day-open, a close or an observation
 *     open          = state.dayOpen[date] ?? previous close ?? startEquity
 *     close         = state.closes[date] ?? null
 *     limitsVersion = limitsInForce(config, instantAtExchangeClock(date, "09:30"))
 *     dailyStopLine = open × (1 − dailyLossStop of that version)
 *     killLine      = startEquity × (1 − killSwitchDrawdown of that version)
 *     samples       = books.account on that date, one per minute at the best fidelity
 *   drawdownFromPeak: running peak starts at startEquity and carries across days
 */
export function deriveEquity(books: Books): EquityView {
  throw new Error("not implemented");
}
