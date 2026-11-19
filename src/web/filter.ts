import type { DecisionFilter } from "../contract/dashboard";
import type { SessionDate } from "../contract/time";
import { ACTIONS, AGENT_ROLES, type Action, type AgentRole, type Ticker } from "../contract/vocabulary";

const TICKER = /^US\.[A-Z0-9.]{1,8}$/;

/** Unknown values fall back to no filter. */
export function parseDecisionFilter(params: URLSearchParams, date: SessionDate): DecisionFilter {
  const agent = params.get("agent");
  const action = params.get("action");
  const ticker = params.get("ticker");
  return {
    date,
    agent: AGENT_ROLES.find((role): role is AgentRole => role === agent) ?? null,
    action: ACTIONS.find((candidate): candidate is Action => candidate === action) ?? null,
    ticker: ticker !== null && TICKER.test(ticker) ? (ticker as Ticker) : null,
    includeSetupChecks: params.get("setup") === "1",
  };
}
