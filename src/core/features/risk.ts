import type { RiskView } from "../../contract/dashboard";
import type { Books } from "../books";

/**
 * Feature 5.
 *   limitsVersion = limitsInForce at the focus date's open; stopAt and killAt come from it
 *   killSwitch = state.killSwitch
 *   day        = latest observation on focus vs day open
 *   drawdown   = fromStart on latest equity; fromPeak from the equity series
 *   halts      = trading entries with a HaltDecision, newest first, kind from the decision,
 *                runId = the run whose window and agents contain the line
 *   heartbeat.observedAt = sources["sessions"].syncedAt
 *   heartbeat  = latest Watchdog run (provenance trading): lastBeatAt = endedAt ?? startedAt
 *                nextDueAt = min upcomingRunsAt over schedules whose template is watchdog and active
 *                graceSeconds = that schedule's timeoutSeconds
 */
export function deriveRisk(books: Books): RiskView {
  throw new Error("not implemented");
}
