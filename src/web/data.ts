/**
 * The browser's only door to data. Hooks read relative `data/…` URLs resolved against `document.baseURI`,
 * so the same bundle works behind the local server, under a sub-path, and from a folder of exported files.
 * A `file://` export carries the data as scripts instead: `window.__DASHBOARD__` and `window.__DECISIONS__`
 * (a record of pages by session date), read before any fetch.
 *
 * Nothing else in `web/` calls `fetch`. `web/` imports from `contract/` only: the build's project
 * references reject an import from `core/` or `node/`.
 *
 * In `vite dev`, `?sample` serves the fixture in `test/fixtures/dashboard.sample.ts` and never fetches.
 * The branch is behind `import.meta.env.DEV`, so a production bundle holds no fixture.
 */

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { decisionsPath, type Dashboard, type DecisionFilter, type DecisionPage } from "../contract/dashboard";
import { parseSessionDate, type Instant, type SessionDate } from "../contract/time";
import { ACTIONS, AGENT_ROLES, type Action, type AgentRole, type Ticker } from "../contract/vocabulary";
import { patchParams, useRoute } from "./route";
import type * as SampleFixture from "../../test/fixtures/dashboard.sample";

declare global {
  interface Window {
    __DASHBOARD__?: Dashboard;
    __DECISIONS__?: Readonly<Record<string, DecisionPage>>;
  }
}

export interface Loaded<T> {
  /** The last good copy. Stays on screen when a later poll fails. */
  readonly data: T | null;
  /** When this browser last received a good answer. */
  readonly checkedAt: Instant | null;
  /** True when the last poll failed. The header chip turns amber and nothing else changes. */
  readonly unreachable: boolean;
}

const POLL_MILLISECONDS = 15_000;
const NOT_LOADED: Loaded<never> = { data: null, checkedAt: null, unreachable: false };

interface Store<T> {
  readonly get: () => T;
  readonly set: (value: T) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

function createStore<T>(initial: T, onFirstSubscriber?: () => (() => void) | void): Store<T> {
  let value = initial;
  let stop: (() => void) | void;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      value = next;
      listeners.forEach((listener) => {
        listener();
      });
    },
    subscribe: (listener) => {
      if (listeners.size === 0 && onFirstSubscriber !== undefined) stop = onFirstSubscriber();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && typeof stop === "function") stop();
      };
    },
  };
}

// ── the clock ───────────────────────────────────────────────────────────────────────────────────

/** Non-zero only for a sample scenario, which pins the page to the moment the fixture describes. */
let clockOffsetMilliseconds = 0;

function browserNow(): Instant {
  return (Date.now() + clockOffsetMilliseconds) as Instant;
}

const clockStore = createStore<Instant>(browserNow(), () => {
  const timer = window.setInterval(() => {
    clockStore.set(browserNow());
  }, 5_000);
  return () => {
    window.clearInterval(timer);
  };
});

/** The browser's clock as an Instant, re-rendering on an interval. Ages and the heartbeat state are computed from this. */
export function useNow(everySeconds = 30): Instant {
  const step = everySeconds * 1000;
  return useSyncExternalStore(clockStore.subscribe, () => (Math.floor(clockStore.get() / step) * step) as Instant);
}

// ── sample scenarios (dev only) ─────────────────────────────────────────────────────────────────

const SAMPLE_NAMES = ["closed", "live", "stale", "error", "empty"] as const satisfies readonly SampleFixture.SampleName[];

function requestedSample(): SampleFixture.SampleName | null {
  if (!import.meta.env.DEV) return null;
  const value = new URLSearchParams(location.search).get("sample");
  if (value === null) return null;
  return SAMPLE_NAMES.find((name) => name === value) ?? "closed";
}

const sampleLoaders = import.meta.env.DEV ? import.meta.glob<typeof SampleFixture>("../../test/fixtures/dashboard.sample.ts") : {};
let samplePages: ReadonlyMap<string, DecisionPage> = new Map();

async function loadSample(name: SampleFixture.SampleName): Promise<void> {
  const load = Object.values(sampleLoaders)[0];
  if (load === undefined) return;
  const scenario = (await load()).sampleScenario(name);
  clockOffsetMilliseconds = scenario.now - Date.now();
  clockStore.set(browserNow());
  samplePages = new Map(scenario.decisionPages.map((page) => [page.date, page]));
  dashboardStore.set({ data: scenario.dashboard, checkedAt: scenario.dashboard.generatedAt, unreachable: false });
}

// ── the dashboard document ──────────────────────────────────────────────────────────────────────

let etag: string | null = null;

function isDashboard(value: unknown): value is Dashboard {
  return typeof value === "object" && value !== null && (value as { schema?: unknown }).schema === 1 && "features" in value;
}

function isDecisionPage(value: unknown): value is DecisionPage {
  return typeof value === "object" && value !== null && (value as { schema?: unknown }).schema === 1 && "rows" in value;
}

async function pollDashboard(): Promise<void> {
  try {
    const response = await fetch(new URL("data/dashboard.json", document.baseURI), { cache: "no-cache" });
    if (!response.ok) throw new Error(`dashboard.json answered ${response.status}`);
    const tag = response.headers.get("etag");
    const held = dashboardStore.get();
    if (tag !== null && tag === etag && held.data !== null) {
      dashboardStore.set({ ...held, checkedAt: browserNow(), unreachable: false });
      return;
    }
    const body: unknown = await response.json();
    if (!isDashboard(body)) throw new Error("dashboard.json is not a dashboard document");
    etag = tag;
    dashboardStore.set({ data: body, checkedAt: browserNow(), unreachable: false });
  } catch {
    dashboardStore.set({ ...dashboardStore.get(), unreachable: true });
  }
}

function startDashboard(): () => void {
  const sample = requestedSample();
  if (sample !== null) {
    void loadSample(sample);
    return () => undefined;
  }
  const embedded = window.__DASHBOARD__;
  if (embedded !== undefined) {
    dashboardStore.set({ data: embedded, checkedAt: browserNow(), unreachable: false });
    return () => undefined;
  }
  void pollDashboard();
  const timer = window.setInterval(() => {
    if (document.visibilityState === "visible") void pollDashboard();
  }, POLL_MILLISECONDS);
  const onVisible = (): void => {
    if (document.visibilityState === "visible") void pollDashboard();
  };
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

const dashboardStore: Store<Loaded<Dashboard>> = createStore<Loaded<Dashboard>>(NOT_LOADED, startDashboard);

/** Polls `data/dashboard.json` every 15 s while the tab is visible. A 304, or an unchanged ETag, costs no parse and no render. */
export function useDashboard(): Loaded<Dashboard> {
  return useSyncExternalStore(dashboardStore.subscribe, dashboardStore.get);
}

// ── decision pages ──────────────────────────────────────────────────────────────────────────────

type PageStoreValue = Readonly<Record<string, Loaded<DecisionPage> & { readonly version: Instant | null }>>;

const pageStore = createStore<PageStoreValue>({});
const inFlight = new Set<string>();

async function loadPage(date: SessionDate, version: Instant | null): Promise<void> {
  const held = pageStore.get()[date];
  if (held?.data != null && held.version === version) return;
  const key = `${date}@${String(version)}`;
  if (inFlight.has(key)) return;
  inFlight.add(key);
  const put = (loaded: Loaded<DecisionPage>): void => {
    pageStore.set({ ...pageStore.get(), [date]: { ...loaded, version } });
  };
  try {
    const embedded = window.__DECISIONS__?.[date] ?? samplePages.get(date);
    if (embedded !== undefined) {
      put({ data: embedded, checkedAt: browserNow(), unreachable: false });
      return;
    }
    if (requestedSample() !== null) return;
    const response = await fetch(new URL(`data/${decisionsPath(date)}`, document.baseURI), { cache: "no-cache" });
    if (!response.ok) throw new Error(`${decisionsPath(date)} answered ${response.status}`);
    const body: unknown = await response.json();
    if (!isDecisionPage(body)) throw new Error("not a decision page");
    put({ data: body, checkedAt: browserNow(), unreachable: false });
  } catch {
    put({ data: held?.data ?? null, checkedAt: held?.checkedAt ?? null, unreachable: true });
  } finally {
    inFlight.delete(key);
  }
}

/** `data/decisions/<date>.json`. A past session never changes, so it is fetched once. The focus session follows the dashboard. */
export function useDecisionPage(date: SessionDate | null): Loaded<DecisionPage> {
  const { data: dashboard } = useDashboard();
  const pages = useSyncExternalStore(pageStore.subscribe, pageStore.get);
  const version = dashboard !== null && dashboard.focus === date ? dashboard.generatedAt : null;
  const ready = dashboard !== null;
  useEffect(() => {
    if (date !== null && ready) void loadPage(date, version);
  }, [date, version, ready]);
  return (date === null ? undefined : pages[date]) ?? NOT_LOADED;
}

// ── the selected day and the decision filter ────────────────────────────────────────────────────

/** The `date` in the URL when it is a session in the calendar, else the focus session. Shared by the header pills and every panel. */
export function useSelectedDate(): readonly [SessionDate | null, (date: SessionDate) => void] {
  const { params } = useRoute();
  const { data: dashboard } = useDashboard();
  const requested = params.get("date");
  const parsed = requested === null ? null : parseSessionDate(requested);
  const selected = parsed !== null && dashboard?.calendar.sessions.includes(parsed) === true ? parsed : (dashboard?.focus ?? null);
  const select = useCallback((date: SessionDate) => {
    patchParams({ date });
  }, []);
  return [selected, select];
}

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

/** The decision log's filter, read from and written to the URL (`#/decisions?date=2026-11-18&action=HALT`). */
export function useDecisionFilter(): readonly [DecisionFilter | null, (patch: Partial<DecisionFilter>) => void] {
  const { params } = useRoute();
  const [date] = useSelectedDate();
  const filter = date === null ? null : parseDecisionFilter(params, date);
  const update = useCallback((patch: Partial<DecisionFilter>) => {
    patchParams({
      ...("date" in patch ? { date: patch.date ?? null } : {}),
      ...("agent" in patch ? { agent: patch.agent ?? null } : {}),
      ...("action" in patch ? { action: patch.action ?? null } : {}),
      ...("ticker" in patch ? { ticker: patch.ticker ?? null } : {}),
      ...("includeSetupChecks" in patch ? { setup: patch.includeSetupChecks === true ? "1" : null } : {}),
    });
  }, []);
  return [filter, update];
}
