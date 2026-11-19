import type { Dashboard, DecisionFilter, DecisionPage, EquityDay } from "../../src/contract/dashboard";
import type { Instant, SessionDate } from "../../src/contract/time";
import type { Decision, Run } from "../../src/contract/vocabulary";

/**
 * The tools project that type-checks `test/` does not reference `src/web`, so a literal import of web code or of
 * the sample fixture is a TS6307 error. A computed specifier is not resolved by the compiler: the shapes below are
 * the whole surface these tests use, typed from the contract.
 */
export interface SampleModule {
  readonly SAMPLE_NAMES: readonly string[];
  readonly TOTALS: { readonly runs: number; readonly credits: number };
  readonly sampleScenario: (name: string) => {
    readonly dashboard: Dashboard;
    readonly decisionPages: readonly DecisionPage[];
    readonly now: Instant;
  };
}

export async function loadSample(): Promise<SampleModule> {
  const specifier = "../fixtures/dashboard.sample";
  return (await import(specifier)) as SampleModule;
}

export interface FormatModule {
  readonly MINUS: string;
  readonly formatSigned: (value: number, format: "usd" | "percent" | "r") => { readonly text: string; readonly direction: -1 | 0 | 1 };
  readonly formatUsd: (value: number, places?: number) => string;
  readonly formatRatio: (value: number, places?: number) => string;
  readonly formatSeconds: (seconds: number) => string;
  readonly formatAge: (seconds: number) => string;
  readonly formatDay: (date: string) => string;
  readonly formatClock: (at: number, timezone: string, seconds?: boolean) => string;
  readonly humanise: (code: string) => string;
}

export async function loadFormat(): Promise<FormatModule> {
  const specifier = "../../src/web/format";
  return (await import(specifier)) as FormatModule;
}

export interface SessionModule {
  readonly marketIsOpen: (now: Instant, calendar: Dashboard["calendar"]) => boolean;
  readonly daysWithData: (doc: Dashboard) => ReadonlySet<string>;
  readonly dataChip: (doc: Dashboard, now: Instant, unreachable: boolean) => { readonly tone: "live" | "stale" | "closed"; readonly ageSeconds: number | null };
}

export async function loadSession(): Promise<SessionModule> {
  const specifier = "../../src/web/session";
  return (await import(specifier)) as SessionModule;
}

export interface ChartsModule {
  readonly equityPoints: (
    days: readonly EquityDay[],
    calendar: Dashboard["calendar"],
    startEquity: number,
  ) => { readonly points: readonly { readonly x: number; readonly equity: number; readonly peak: number; readonly kind: string; readonly date: string }[]; readonly width: number };
  readonly sessionFraction: (at: Instant, calendar: Dashboard["calendar"]) => number;
  readonly barPath: (x: number, baseline: number, end: number, width: number, corner: number) => string;
  readonly laneOf: (run: Run) => string;
  readonly hopSeries: (from: string) => string | null;
}

export async function loadCharts(): Promise<ChartsModule> {
  const equity = "../../src/web/charts/EquityChart";
  const bars = "../../src/web/charts/BarChart";
  const timeline = "../../src/web/charts/PipelineTimeline";
  const hops = "../../src/web/charts/hops";
  const time = "../../src/web/charts/time";
  const modules: object[] = [];
  for (const specifier of [equity, bars, timeline, hops, time]) modules.push((await import(specifier)) as object);
  return Object.assign({}, ...modules) as ChartsModule;
}

export interface DecisionsModule {
  readonly collapseSkips: (rows: readonly Decision[]) => readonly (
    | { readonly kind: "decision"; readonly id: string; readonly row: Decision }
    | { readonly kind: "skips"; readonly id: string; readonly rows: readonly Decision[] }
  )[];
  readonly parseDecisionFilter: (params: URLSearchParams, date: SessionDate) => DecisionFilter;
}

export async function loadDecisions(): Promise<DecisionsModule> {
  const panel = "../../src/web/panels/DecisionsPanel";
  const filter = "../../src/web/filter";
  return Object.assign({}, (await import(panel)) as object, (await import(filter)) as object) as DecisionsModule;
}
