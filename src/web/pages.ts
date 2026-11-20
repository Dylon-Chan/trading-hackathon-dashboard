import type { Exact } from "../contract/assert";
import type { FeatureId } from "../contract/dashboard";

export type Span = 3 | 4 | 5 | 6 | 7 | 8 | 12;

/** `tile` is the compact form on the overview. `full` is the form on the feature's own page. */
export type PanelSize = "tile" | "full";

export interface FeaturePlacement {
  readonly feature: FeatureId;
  readonly span: Span;
  readonly rows?: 2;
}

/** A card the web page composes from several features. The contract has no feature for it. */
export type WidgetId = "now" | "latest" | "runs";

export interface WidgetPlacement {
  readonly widget: WidgetId;
  readonly span: Span;
}

export type Placement = FeaturePlacement | WidgetPlacement;

export interface PageSpec {
  readonly title: string;
  readonly path: string;
  readonly icon: "grid" | "list" | "trend" | "shield" | "flow";
  readonly panels: readonly Placement[];
  readonly size: PanelSize;
}

/** In rail order. */
export const PAGES = {
  overview: {
    title: "Overview",
    path: "/",
    icon: "grid",
    size: "tile",
    panels: [
      { widget: "now", span: 12 },
      { feature: "equity", span: 8 },
      { feature: "metrics", span: 4 },
      { feature: "risk", span: 4 },
      { feature: "live", span: 4 },
      { feature: "funnel", span: 4 },
      { widget: "latest", span: 8 },
      { widget: "runs", span: 4 },
    ],
  },
  decisions: {
    title: "Decisions",
    path: "/decisions",
    icon: "list",
    size: "full",
    panels: [
      { feature: "funnel", span: 12 },
      { feature: "decisions", span: 12 },
    ],
  },
  trades: {
    title: "Trades",
    path: "/trades",
    icon: "trend",
    size: "full",
    panels: [
      { feature: "trades", span: 12 },
      { feature: "legs", span: 6 },
    ],
  },
  risk: {
    title: "Risk",
    path: "/risk",
    icon: "shield",
    size: "full",
    panels: [
      { feature: "limits", span: 12 },
      { feature: "risk", span: 12 },
    ],
  },
  agents: {
    title: "Agents",
    path: "/agents",
    icon: "flow",
    size: "full",
    panels: [
      { feature: "pipeline", span: 8, rows: 2 },
      { feature: "latency", span: 4 },
      { feature: "credits", span: 4 },
    ],
  },
} as const satisfies Record<string, PageSpec>;

export type PageId = keyof typeof PAGES;

type PlacedFeatures = Extract<(typeof PAGES)[PageId]["panels"][number], { readonly feature: FeatureId }>["feature"];
/** Fails to compile when a feature is placed on no page. */
export const everyFeatureHasAPage: Exact<PlacedFeatures, FeatureId> = true;

export function pageIdForPath(path: string): PageId {
  const found = (Object.keys(PAGES) as PageId[]).find((id) => PAGES[id].path === path);
  return found ?? "overview";
}
