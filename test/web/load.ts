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
