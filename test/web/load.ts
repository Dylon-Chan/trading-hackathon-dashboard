import type { Dashboard, DecisionPage } from "../../src/contract/dashboard";
import type { Instant } from "../../src/contract/time";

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
