/**
 * The browser's only door to data. Two hooks, both reading relative `data/…` URLs resolved
 * against `document.baseURI`, so the same bundle works behind the local server, under a sub-path,
 * and from a folder of exported files.
 *
 * Nothing else in `web/` calls `fetch`. `web/` imports from `contract/` only: the build's project
 * references reject an import from `core/` or `node/`.
 */

import type { Dashboard, DecisionFilter, DecisionPage } from "../contract/dashboard";
import type { Instant, SessionDate } from "../contract/time";

export interface Loaded<T> {
  /** The last good copy. Stays on screen when a later poll fails. */
  readonly data: T | null;
  /** When this browser last received a 200 or a 304. */
  readonly checkedAt: Instant | null;
  /** True when the last poll failed. The rail shows the data age in the accent colour and nothing else changes. */
  readonly unreachable: boolean;
}

/**
 * Polls `data/dashboard.json` every 15 s while the tab is visible, with If-None-Match.
 * A 304 costs no parse and no render. Backed by TanStack Query with one key.
 */
export function useDashboard(): Loaded<Dashboard> {
  throw new Error("not implemented");
}

/** `data/decisions/<date>.json`. A past session never changes, so it is fetched once. The focus session follows the dashboard's etag. */
export function useDecisionPage(date: SessionDate | null): Loaded<DecisionPage> {
  throw new Error("not implemented");
}

/** The browser's clock as an Instant, re-rendering on an interval. Ages and the heartbeat state are computed from this. */
export function useNow(everySeconds?: number): Instant {
  throw new Error("not implemented");
}

/**
 * The decision log's filter, read from and written to the URL's search parameters
 * (`#/decisions?date=2026-11-18&action=HALT`). Unknown values fall back to no filter.
 */
export function useDecisionFilter(): readonly [DecisionFilter | null, (patch: Partial<DecisionFilter>) => void] {
  throw new Error("not implemented");
}
