/**
 * The twelve features as pure functions of the books.
 *
 * `DERIVE` and `IS_EMPTY` are typed by `FeatureId`, so a feature added to `FEATURES` without an
 * entry in both does not compile. Each function is its own file in this folder and owns that
 * feature's rule. None of them parses or joins. `Books` has already done both.
 */

import { FEATURE_SOURCES, type Dashboard, type DecisionPage, type FeatureId, type FeaturePanels, type FeatureViews, type Panel } from "../../contract/dashboard";
import type { Books } from "../books";
import { deriveCredits } from "./credits";
import { decisionPages, deriveDecisionIndex } from "./decisions";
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

/** When a view has nothing to show. The panel then says so in one line instead of drawing zeros. */
export const IS_EMPTY: { readonly [Id in FeatureId]: (view: FeatureViews[Id]) => boolean } = {
  equity: (view) => view.days.length === 0,
  funnel: (view) => view.days.length === 0,
  decisions: (view) => view.days.length === 0,
  limits: (view) => view.asOf === null,
  risk: (view) => view.killSwitch === null && view.day === null && view.halts.length === 0 && view.heartbeat.lastBeatAt === null,
  metrics: (view) => view.sessions === 0 && view.trades.closed === 0 && view.latestEquity === null,
  trades: (view) => view.rows.length === 0,
  pipeline: (view) => view.days.length === 0,
  live: (view) => view.asOf === null,
  latency: (view) => view.cycles.length === 0,
  legs: (view) => view.legs.every((leg) => leg.closed === 0),
  credits: (view) => view.byDay.length === 0,
};

/**
 * The one place a panel's state is decided:
 *   error  a source the feature reads reports an error. The view derived from the cache is the last good copy.
 *   empty  the sources answered and the view has nothing to show
 *   data   otherwise
 */
function panel<Id extends FeatureId>(id: Id, books: Books): Panel<FeatureViews[Id]> {
  const view = DERIVE[id](books);
  const empty = IS_EMPTY[id](view);
  const failing = FEATURE_SOURCES[id]
    .map((source) => books.sources.find((status) => status.source === source))
    .find((status) => status !== undefined && status.error !== null);
  if (failing !== undefined) return { state: "error", source: failing.source, view: empty ? null : view };
  return empty ? { state: "empty" } : { state: "data", view };
}

function panels(books: Books): FeaturePanels {
  return {
    equity: panel("equity", books),
    funnel: panel("funnel", books),
    decisions: panel("decisions", books),
    limits: panel("limits", books),
    risk: panel("risk", books),
    metrics: panel("metrics", books),
    trades: panel("trades", books),
    pipeline: panel("pipeline", books),
    live: panel("live", books),
    latency: panel("latency", books),
    legs: panel("legs", books),
    credits: panel("credits", books),
  };
}

/** The whole document set for one state of the books. Deterministic: same books, same bytes. */
export function deriveDashboard(books: Books): {
  readonly dashboard: Dashboard;
  readonly decisionPages: readonly DecisionPage[];
} {
  const { config } = books;
  return {
    dashboard: {
      schema: 1,
      generatedAt: books.asOf,
      focus: books.focus,
      calendar: config.calendar,
      account: { label: "Paper", startEquity: config.startEquity },
      sources: books.sources,
      configOwner: {
        repo: config.owner.repo,
        commit: config.owner.commit,
        pinnedAt: config.owner.pinnedAt,
        limitsVersions: config.limitsHistory.map((version) => version.ref),
      },
      issues: books.issues,
      features: panels(books),
    },
    decisionPages: decisionPages(books),
  };
}
