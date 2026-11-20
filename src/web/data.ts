/**
 * An export carries the data as `window.__DASHBOARD__` and `window.__DECISIONS__`. A `file://` page cannot
 * fetch, so there the embedded copy is all it shows. Over http the embedded copy is only the first paint:
 * the page still polls its data base, so a host whose data changes shows the change without a reload.
 * The data base is `data/` beside the page, or `window.__DATA_BASE__` when the export set one.
 * `?sample` is behind `import.meta.env.DEV`, so a production bundle holds no fixture.
 */

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { decisionsPath, type Dashboard, type DecisionFilter, type DecisionPage } from "../contract/dashboard";
import { parseSessionDate, type Instant, type SessionDate } from "../contract/time";
import { parseDecisionFilter } from "./filter";
import { patchParams, useRoute } from "./route";
import { defaultDay } from "./session";
import type * as SampleFixture from "../../test/fixtures/dashboard.sample";

declare global {
  interface Window {
    __DASHBOARD__?: Dashboard;
    __DECISIONS__?: Readonly<Record<string, DecisionPage>>;
    __DATA_BASE__?: string;
  }
}

export interface Loaded<T> {
  readonly data: T | null;
  readonly checkedAt: Instant | null;
  readonly unreachable: boolean;
}

const POLL_MILLISECONDS = 15_000;

function canFetch(): boolean {
  return location.protocol !== "file:";
}

function dataUrl(path: string): URL {
  return new URL(path, new URL(window.__DATA_BASE__ ?? "data/", document.baseURI));
}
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

/** Non-zero only for a sample scenario, which pins the page to the moment the fixture describes. */
let clockOffsetMilliseconds = 0;

function browserNow(): Instant {
  return (Date.now() + clockOffsetMilliseconds) as Instant;
}

/** One second, so the countdowns tick. `useNow` floors to its own step, so a slower reader does not render each tick. */
const CLOCK_TICK_MILLISECONDS = 1_000;

const clockStore = createStore<Instant>(browserNow(), () => {
  const tick = (): void => {
    if (document.visibilityState === "visible") clockStore.set(browserNow());
  };
  const timer = window.setInterval(tick, CLOCK_TICK_MILLISECONDS);
  document.addEventListener("visibilitychange", tick);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", tick);
  };
});

export function useNow(everySeconds = 30): Instant {
  const step = everySeconds * 1000;
  return useSyncExternalStore(clockStore.subscribe, () => (Math.floor(clockStore.get() / step) * step) as Instant);
}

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

let etag: string | null = null;

function isDashboard(value: unknown): value is Dashboard {
  return typeof value === "object" && value !== null && (value as { schema?: unknown }).schema === 1 && "features" in value;
}

function isDecisionPage(value: unknown): value is DecisionPage {
  return typeof value === "object" && value !== null && (value as { schema?: unknown }).schema === 1 && "rows" in value;
}

async function pollDashboard(): Promise<void> {
  try {
    const response = await fetch(dataUrl("dashboard.json"), { cache: "no-cache" });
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
  if (import.meta.env.DEV) {
    const sample = requestedSample();
    if (sample !== null) {
      void loadSample(sample);
      return () => undefined;
    }
  }
  const embedded = window.__DASHBOARD__;
  if (embedded !== undefined) {
    dashboardStore.set({ data: embedded, checkedAt: browserNow(), unreachable: false });
    if (!canFetch()) return () => undefined;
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

export function useDashboard(): Loaded<Dashboard> {
  return useSyncExternalStore(dashboardStore.subscribe, dashboardStore.get);
}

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
    const sample = samplePages.get(date);
    const embedded = window.__DECISIONS__?.[date];
    const offline = sample ?? (canFetch() ? undefined : embedded);
    if (offline !== undefined) {
      put({ data: offline, checkedAt: browserNow(), unreachable: false });
      return;
    }
    if (requestedSample() !== null) return;
    if (embedded !== undefined && held?.data == null) put({ data: embedded, checkedAt: browserNow(), unreachable: false });
    const response = await fetch(dataUrl(decisionsPath(date)), { cache: "no-cache" });
    if (!response.ok) throw new Error(`${decisionsPath(date)} answered ${response.status}`);
    const body: unknown = await response.json();
    if (!isDecisionPage(body)) throw new Error("not a decision page");
    put({ data: body, checkedAt: browserNow(), unreachable: false });
  } catch {
    const kept = pageStore.get()[date];
    put({ data: kept?.data ?? null, checkedAt: kept?.checkedAt ?? null, unreachable: true });
  } finally {
    inFlight.delete(key);
  }
}

/** A past session never changes, so it is fetched once. The focus session follows the dashboard. */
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

export function useSelectedDate(): readonly [SessionDate | null, (date: SessionDate) => void] {
  const { params } = useRoute();
  const { data: dashboard } = useDashboard();
  const requested = params.get("date");
  const parsed = requested === null ? null : parseSessionDate(requested);
  const selected = parsed !== null && dashboard?.calendar.sessions.includes(parsed) === true ? parsed : dashboard === null ? null : defaultDay(dashboard);
  const select = useCallback((date: SessionDate) => {
    patchParams({ date });
  }, []);
  return [selected, select];
}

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

/** What a figure needs to tell a poll from a mount or a day switch: the document it came from and the day it describes. */
export function useFeed(): { readonly epoch: number; readonly scope: string } {
  const { data } = useDashboard();
  const [date] = useSelectedDate();
  return { epoch: data?.generatedAt ?? 0, scope: date ?? "" };
}
