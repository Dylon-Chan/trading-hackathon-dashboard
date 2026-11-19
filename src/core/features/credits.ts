import type { CreditsView } from "../../contract/dashboard";
import type { Books } from "../books";

/**
 * Feature 12. byDay from run.credits grouped by date and coordinator template; byAgent from run.agents[].credits.
 * perClosedTrade = credits of trading runs / closed trades.
 */
export function deriveCredits(books: Books): CreditsView {
  throw new Error("not implemented");
}
