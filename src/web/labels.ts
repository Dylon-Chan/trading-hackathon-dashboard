import type { Leg } from "../contract/vocabulary";
import type { AgentRole, Ticker } from "../contract/vocabulary";

export const AGENT_LABELS: Readonly<Record<AgentRole, string>> = {
  orchestrator: "Orchestrator",
  analyst: "Analyst",
  strategist: "Strategist",
  "risk-manager": "Risk Manager",
  executor: "Executor",
  watchdog: "Watchdog",
  reporter: "Reporter",
};

export const LEG_LABELS: Readonly<Record<Leg, string>> = {
  orb: "ORB",
  spy_close: "SPY close",
};

/** "US.MDLN" -> "MDLN". */
export function symbolOf(ticker: Ticker): string {
  return ticker.startsWith("US.") ? ticker.slice(3) : ticker;
}
