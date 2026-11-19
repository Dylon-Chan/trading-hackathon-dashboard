/**
 * One panel per feature, and the pages that place them.
 *
 * A panel is a function of its feature's view. It fetches nothing and knows nothing about
 * Qoder, Moomoo or files. `PANELS` and `PAGES` are both typed by `FeatureId`, so:
 *   - a feature without a panel does not compile
 *   - a feature placed on no page does not compile
 * The rail, the routes and the page titles are generated from `PAGES`.
 *
 * `renderPanel` is where the `Panel<V>` state of each feature is handled, so no panel inspects sync status.
 */

import type { ReactNode } from "react";
import { FEATURES, type Dashboard, type FeatureId, type FeatureViews, type Panel, type SourceStatus } from "../contract/dashboard";
import { assertNever, type Exact } from "../contract/assert";
import { Card } from "./ui";
import { CreditsPanel } from "./panels/CreditsPanel";
import { DecisionsPanel } from "./panels/DecisionsPanel";
import { EquityPanel } from "./panels/EquityPanel";
import { FunnelPanel } from "./panels/FunnelPanel";
import { LatencyPanel } from "./panels/LatencyPanel";
import { LegsPanel } from "./panels/LegsPanel";
import { LimitsPanel } from "./panels/LimitsPanel";
import { LivePanel } from "./panels/LivePanel";
import { MetricsPanel } from "./panels/MetricsPanel";
import { PipelinePanel } from "./panels/PipelinePanel";
import { RiskPanel } from "./panels/RiskPanel";
import { TradesPanel } from "./panels/TradesPanel";

/** `tile` is the compact form on the overview. `full` is the form on the feature's own page. */
export type PanelSize = "tile" | "full";

export type PanelComponent<Id extends FeatureId> = (props: {
  readonly view: FeatureViews[Id];
  /** For the calendar, the focus session and source status. Panels do not reach into other features' views. */
  readonly doc: Dashboard;
  readonly size: PanelSize;
  /** Set when `view` is the last good copy because this source failed. Pass it to `<Card error>`. */
  readonly error: SourceStatus["source"] | null;
}) => ReactNode;

export const PANELS: { readonly [Id in FeatureId]: PanelComponent<Id> } = {
  equity: EquityPanel,
  funnel: FunnelPanel,
  decisions: DecisionsPanel,
  limits: LimitsPanel,
  risk: RiskPanel,
  metrics: MetricsPanel,
  trades: TradesPanel,
  pipeline: PipelinePanel,
  live: LivePanel,
  latency: LatencyPanel,
  legs: LegsPanel,
  credits: CreditsPanel,
};

export interface PageSpec {
  readonly title: string;
  /** Hash route. `/` is the overview. */
  readonly path: string;
  /** Name of an icon in the rail. */
  readonly icon: "grid" | "list" | "trend" | "shield" | "flow";
  readonly panels: readonly FeatureId[];
  readonly size: PanelSize;
}

/** In rail order. */
export const PAGES = {
  overview: { title: "Overview", path: "/", icon: "grid", size: "tile", panels: ["equity", "metrics", "risk", "live", "funnel"] },
  decisions: { title: "Decisions", path: "/decisions", icon: "list", size: "full", panels: ["funnel", "decisions"] },
  trades: { title: "Trades", path: "/trades", icon: "trend", size: "full", panels: ["trades", "legs"] },
  risk: { title: "Risk", path: "/risk", icon: "shield", size: "full", panels: ["risk", "limits"] },
  agents: { title: "Agents", path: "/agents", icon: "flow", size: "full", panels: ["pipeline", "latency", "credits"] },
} as const satisfies Record<string, PageSpec>;

export type PageId = keyof typeof PAGES;

type PlacedFeatures = (typeof PAGES)[PageId]["panels"][number];
/** Fails to compile when a feature is placed on no page. */
export const everyFeatureHasAPage: Exact<PlacedFeatures, FeatureId> = true;

/** Renders one feature from the document, handling its data, empty and error states. */
export function renderPanel<Id extends FeatureId>(id: Id, doc: Dashboard, size: PanelSize): ReactNode {
  const panel: Panel<FeatureViews[Id]> = doc.features[id];
  const Component: PanelComponent<Id> = PANELS[id];
  switch (panel.state) {
    case "data":
      return <Component key={id} view={panel.view} doc={doc} size={size} error={null} />;
    case "empty":
      return <Card key={id} title={FEATURES[id].title} empty />;
    case "error":
      return panel.view === null ? (
        <Card key={id} title={FEATURES[id].title} error={panel.source} />
      ) : (
        <Component key={id} view={panel.view} doc={doc} size={size} error={panel.source} />
      );
    default:
      return assertNever(panel);
  }
}
