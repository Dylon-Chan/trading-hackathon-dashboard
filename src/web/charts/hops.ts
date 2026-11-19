import { assertNever } from "../../contract/assert";
import type { Hop } from "../../contract/dashboard";
import type { Milestone } from "../../contract/dashboard";

export type HopSeries = "strategist" | "risk" | "executor" | "handoff";

export const SERIES: readonly { readonly key: HopSeries; readonly name: string }[] = [
  { key: "strategist", name: "Strategist" },
  { key: "risk", name: "Risk Manager" },
  { key: "executor", name: "Executor" },
  { key: "handoff", name: "Handoff" },
];

/** A hop is named by the milestone it starts from. `order-sent` starts none. */
export function hopSeries(from: Milestone): HopSeries | null {
  switch (from) {
    case "session-start":
    case "strategist-end":
    case "risk-manager-end":
      return "handoff";
    case "strategist-start":
      return "strategist";
    case "risk-manager-start":
      return "risk";
    case "executor-start":
      return "executor";
    case "order-sent":
      return null;
    default:
      return assertNever(from);
  }
}

export function hopName(hop: Hop): string {
  switch (hop.from) {
    case "session-start":
      return "Session start to Strategist";
    case "strategist-start":
      return "Strategist";
    case "strategist-end":
      return "Strategist to Risk Manager";
    case "risk-manager-start":
      return "Risk Manager";
    case "risk-manager-end":
      return "Risk Manager to Executor";
    case "executor-start":
      return "Executor to order";
    case "order-sent":
      return "Order sent";
    default:
      return assertNever(hop.from);
  }
}
