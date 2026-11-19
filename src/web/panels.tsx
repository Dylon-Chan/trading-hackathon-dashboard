import type { ReactNode } from "react";
import { FEATURES, type Dashboard, type FeatureId, type FeatureViews, type Panel, type SourceStatus } from "../contract/dashboard";
import { assertNever } from "../contract/assert";
import type { FeaturePlacement, PanelSize, Placement, Span, WidgetId, WidgetPlacement } from "./pages";
import { CreditsPanel } from "./panels/CreditsPanel";
import { DecisionsPanel } from "./panels/DecisionsPanel";
import { EquityPanel } from "./panels/EquityPanel";
import { FunnelPanel } from "./panels/FunnelPanel";
import { LatencyPanel } from "./panels/LatencyPanel";
import { LegsPanel } from "./panels/LegsPanel";
import { LimitsPanel } from "./panels/LimitsPanel";
import { LatestPanel } from "./panels/LatestPanel";
import { LivePanel } from "./panels/LivePanel";
import { MetricsPanel } from "./panels/MetricsPanel";
import { NowPanel } from "./panels/NowPanel";
import { PipelinePanel } from "./panels/PipelinePanel";
import { RiskPanel } from "./panels/RiskPanel";
import { RunsPanel } from "./panels/RunsPanel";
import { TradesPanel } from "./panels/TradesPanel";
import { Card } from "./ui";

export type PanelComponent<Id extends FeatureId> = (props: {
  readonly view: FeatureViews[Id];
  readonly doc: Dashboard;
  readonly size: PanelSize;
  readonly span: Span;
  readonly rows: 2 | undefined;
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

const EMPTY_LINES: Readonly<Record<FeatureId, string>> = {
  equity: "No sessions yet",
  funnel: "No candidates yet",
  decisions: "No decisions yet",
  limits: "No account data yet",
  risk: "No risk data yet",
  metrics: "No closed sessions yet",
  trades: "No trades yet",
  pipeline: "No runs yet",
  live: "No account data yet",
  latency: "No entry cycles yet",
  legs: "No trades yet",
  credits: "No runs yet",
};

export function renderPanel<Id extends FeatureId>(placement: FeaturePlacement & { readonly feature: Id }, doc: Dashboard, size: PanelSize): ReactNode {
  const { feature: id, span, rows } = placement;
  const panel: Panel<FeatureViews[Id]> = doc.features[id];
  const Component: PanelComponent<Id> = PANELS[id];
  switch (panel.state) {
    case "data":
      return <Component key={id} view={panel.view} doc={doc} size={size} span={span} rows={rows} error={null} />;
    case "empty":
      return <Card key={id} title={FEATURES[id].title} span={span} rows={rows} empty={EMPTY_LINES[id]} />;
    case "error":
      return panel.view === null ? (
        <Card key={id} title={FEATURES[id].title} span={span} rows={rows} error={panel.source} />
      ) : (
        <Component key={id} view={panel.view} doc={doc} size={size} span={span} rows={rows} error={panel.source} />
      );
    default:
      return assertNever(panel);
  }
}

export function renderWidget(placement: WidgetPlacement, doc: Dashboard): ReactNode {
  const { widget, span } = placement;
  switch (widget) {
    case "now":
      return <NowPanel key={widget} doc={doc} span={span} />;
    case "latest":
      return <LatestPanel key={widget} doc={doc} span={span} />;
    case "runs":
      return <RunsPanel key={widget} doc={doc} span={span} />;
    default:
      return assertNever(widget);
  }
}

export function renderPlacement(placement: Placement, doc: Dashboard, size: PanelSize): ReactNode {
  return "widget" in placement ? renderWidget(placement, doc) : renderPanel(placement, doc, size);
}

/** The strip has no title: it is the page's own lead, not a card about a feature. */
const WIDGET_TITLES: Readonly<Record<WidgetId, string | undefined>> = { now: undefined, latest: "Latest decisions", runs: "Runs today" };

export function loadingCard(placement: Placement): ReactNode {
  if ("widget" in placement) {
    const title = WIDGET_TITLES[placement.widget];
    return <Card key={placement.widget} {...(title === undefined ? { label: "Now" } : { title })} span={placement.span} loading />;
  }
  return <Card key={placement.feature} title={FEATURES[placement.feature].title} span={placement.span} rows={placement.rows} loading />;
}
