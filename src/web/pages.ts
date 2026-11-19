/**
 * The five pages and where each feature sits on them. Spans are columns of the 12-column bento grid.
 * A panel that renders several cards splits its placement itself. The placement is also the size of the
 * bare card `renderPanel` draws for the empty and error states, so the grid keeps its shape in both.
 *
 * `PAGES` is typed by `FeatureId`, so a feature placed on no page does not compile.
 */

import type { Exact } from "../contract/assert";
import type { FeatureId } from "../contract/dashboard";

export type Span = 3 | 4 | 5 | 6 | 7 | 8 | 12;

/** `tile` is the compact form on the overview. `full` is the form on the feature's own page. */
export type PanelSize = "tile" | "full";

export interface Placement {
  readonly feature: FeatureId;
  readonly span: Span;
  readonly rows?: 2;
}

export interface PageSpec {
  readonly title: string;
  /** Hash route. `/` is the overview. */
  readonly path: string;
  /** Name of an icon in the rail. */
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
      { feature: "equity", span: 8 },
      { feature: "metrics", span: 4 },
      { feature: "risk", span: 4 },
      { feature: "live", span: 4 },
      { feature: "funnel", span: 4 },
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

type PlacedFeatures = (typeof PAGES)[PageId]["panels"][number]["feature"];
/** Fails to compile when a feature is placed on no page. */
export const everyFeatureHasAPage: Exact<PlacedFeatures, FeatureId> = true;

export function pageIdForPath(path: string): PageId {
  const found = (Object.keys(PAGES) as PageId[]).find((id) => PAGES[id].path === path);
  return found ?? "overview";
}
