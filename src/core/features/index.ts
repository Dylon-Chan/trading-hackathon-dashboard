/**
 * The twelve features as pure functions of the books.
 *
 * `DERIVE` is typed by `FeatureId`, so a feature added to `FEATURES` without a function here
 * does not compile. Each function is its own file in this folder and owns that feature's rule
 * (the funnel's stage definitions, the leg thresholds, the Sharpe error formula). None of them
 * parses or joins. `Books` has already done both.
 */

import type { Dashboard, DecisionPage, FeatureId, FeatureViews } from "../../contract/dashboard";
import type { Books } from "../books";
import { deriveCredits } from "./credits";
import { deriveDecisionIndex } from "./decisions";
import { deriveEquity } from "./equity";
import { deriveFunnel } from "./funnel";
import { deriveLatency } from "./latency";
import { deriveLegs } from "./legs";
import { deriveLimits } from "./limits";
import { deriveLive } from "./live";
import { deriveMetrics } from "./metrics";
import { derivePipeline } from "./pipeline";
import { deriveRisk } from "./risk";
import { deriveTrades } from "./trades";

export const DERIVE: { readonly [Id in FeatureId]: (books: Books) => FeatureViews[Id] } = {
  equity: deriveEquity,
  funnel: deriveFunnel,
  decisions: deriveDecisionIndex,
  limits: deriveLimits,
  risk: deriveRisk,
  metrics: deriveMetrics,
  trades: deriveTrades,
  pipeline: derivePipeline,
  live: deriveLive,
  latency: deriveLatency,
  legs: deriveLegs,
  credits: deriveCredits,
};

/** The whole document set for one state of the books. Deterministic: same books, same bytes. */
export function deriveDashboard(books: Books): {
  readonly dashboard: Dashboard;
  readonly decisionPages: readonly DecisionPage[];
} {
  // features      = for each id in FEATURES: wrap DERIVE[id](books) in a Panel.
  //                 state "error" (view kept when a last good copy exists) when a source in FEATURE_SOURCES[id] has an error,
  //                 "empty" when the view has nothing to show, else "data". Decided here and nowhere else.
  // decisionPages = books.journal.entries grouped by date → DecisionPage
  // account.label = "Paper". The engine's publish step appends the masked id.
  throw new Error("not implemented");
}
