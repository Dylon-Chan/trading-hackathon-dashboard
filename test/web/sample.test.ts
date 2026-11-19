import { describe, expect, it } from "vitest";
import type { Dashboard, DecisionPage, FeatureId, FeatureViews } from "../../src/contract/dashboard";
import { FEATURES, decisionsPath } from "../../src/contract/dashboard";
import { sessionInFocus } from "../../src/contract/time";
import { loadSample } from "./load";

function view<Id extends FeatureId>(dashboard: Dashboard, id: Id): FeatureViews[Id] {
  const panel = dashboard.features[id];
  if (panel.state === "empty") throw new Error(`${id} is empty`);
  if (panel.view === null) throw new Error(`${id} has no view`);
  return panel.view;
}

const sample = await loadSample();
const closed = sample.sampleScenario("closed");

describe("sample scenarios", () => {
  it("builds every named scenario", () => {
    for (const name of sample.SAMPLE_NAMES) {
      const scenario = sample.sampleScenario(name);
      expect(Object.keys(scenario.dashboard.features).sort()).toEqual(Object.keys(FEATURES).sort());
    }
  });

  it("puts the clock inside the focus session of the data it describes", () => {
    for (const name of ["closed", "live", "stale", "error"]) {
      const { dashboard, now } = sample.sampleScenario(name);
      expect(sessionInFocus(now, dashboard.calendar)).toBe(dashboard.focus);
    }
  });

  it("exercises every panel state", () => {
    const states = new Set<string>();
    for (const name of sample.SAMPLE_NAMES) {
      for (const panel of Object.values(sample.sampleScenario(name).dashboard.features)) states.add(panel.state);
    }
    expect([...states].sort()).toEqual(["data", "empty", "error"]);
  });

  it("marks the sessions source failed in the error scenario and names it on each affected panel", () => {
    const { dashboard } = sample.sampleScenario("error");
    expect(dashboard.sources.find((source) => source.source === "sessions")?.error).toBe("unreachable");
    expect(dashboard.features.live).toEqual({ state: "error", source: "sessions", view: null });
    expect(dashboard.features.pipeline.state === "error" && dashboard.features.pipeline.view !== null).toBe(true);
  });
});

describe("the closed scenario carries the real figures", () => {
  const { dashboard } = closed;

  it("closes at 100,345.186 and 100,251.442", () => {
    const { days } = view(dashboard, "equity");
    expect(days.map((day) => day.close)).toEqual([100345.186, 100251.442]);
    expect(days.map((day) => day.open)).toEqual([100000, 100345.186]);
  });

  it("has the three closed trades, gross P&L as journaled", () => {
    const rows = view(dashboard, "trades").rows;
    const gross = Object.fromEntries(rows.map((trade) => [trade.ticker, trade.grossPnlUsd]));
    expect(gross).toEqual({ "US.SHAZ": 347.19, "US.TTWO": -152.725, "US.MDLN": 62.992 });
  });

  it("reconciles net P&L to the equity change, so fees explain the gap and nothing else", () => {
    const { rows, reconciliation } = view(dashboard, "trades");
    const net = rows.reduce((total, trade) => total + (trade.netPnlUsd ?? 0), 0);
    expect(net).toBeCloseTo(100251.442 - 100000, 3);
    for (const day of reconciliation) expect(day.grossPnlUsd - day.feesUsd).toBeCloseTo(day.equityChangeUsd, 3);
  });

  it("sums to 164 runs and 1405.9 credits", () => {
    const { days } = view(dashboard, "pipeline");
    expect(days.reduce((total, day) => total + day.runs.length, 0)).toBe(sample.TOTALS.runs);
    const credits = view(dashboard, "credits");
    expect(credits.total).toBeCloseTo(sample.TOTALS.credits, 1);
    expect(credits.byDay.at(-1)?.runningTotal).toBeCloseTo(sample.TOTALS.credits, 1);
    expect(days.reduce((total, day) => total + day.credits, 0)).toBeCloseTo(sample.TOTALS.credits, 1);
  });

  it("totals 9 proposals, 3 approvals, 3 fills and 3 exits across the days, and 709 skips by reason", () => {
    const { days } = view(dashboard, "funnel");
    const total = (stage: string): number => days.reduce((sum, day) => sum + (day.stages.find((entry) => entry.stage === stage)?.records ?? 0), 0);
    expect([total("proposed"), total("approved"), total("filled"), total("exited")]).toEqual([9, 3, 3, 3]);
    expect(days.find((day) => day.date === "2026-11-18")?.stages[0]?.records).toBe(20);
    const skips = days.flatMap((day) => day.stages.find((entry) => entry.stage === "proposed")?.lostBefore ?? []).reduce((sum, row) => sum + row.count, 0);
    expect(skips).toBe(709);
  });

  it("has a decision page per indexed day whose counts match its rows", () => {
    const { days } = view(dashboard, "decisions");
    expect(closed.decisionPages.map((page) => page.date).sort()).toEqual(days.map((day) => day.date).sort());
    for (const day of days) {
      const page = closed.decisionPages.find((entry) => entry.date === day.date) as DecisionPage;
      expect(day.resource).toBe(decisionsPath(day.date));
      expect(day.total).toBe(page.rows.length);
      expect(Object.values(day.byAction).reduce((sum, count) => sum + count, 0)).toBe(day.total);
    }
    const skips = closed.decisionPages.flatMap((page) => page.rows).filter((row) => row.action === "SKIP");
    expect(skips).toHaveLength(709);
  });

  it("marks the second MDLN exit as a duplicate of the first", () => {
    const exits = closed.decisionPages.flatMap((page) => page.rows).filter((row) => row.action === "EXIT" && row.ticker === "US.MDLN");
    expect(exits).toHaveLength(2);
    expect(exits[1]?.duplicateOf).toBe(exits[0]?.id);
    expect(exits[0]?.duplicateOf).toBeNull();
  });

  it("is flat at the close, and the live scenario holds one open position with its stop", () => {
    expect(view(dashboard, "live").positions).toEqual([]);
    const midday = view(sample.sampleScenario("live").dashboard, "live");
    expect(midday.positions).toHaveLength(1);
    expect(midday.positions[0]).toMatchObject({ ticker: "US.MDLN", qty: 248, stop: { price: 37.83, source: "plan" } });
    expect(midday.positions[0]?.distanceToStop).toBeGreaterThan(0);
  });

  it("reports Sharpe with its sample size and standard error", () => {
    const { sharpe } = view(dashboard, "metrics");
    expect(sharpe.n).toBe(2);
    expect(sharpe.annualised).toBeCloseTo(6.443, 2);
    expect(sharpe.standardError).toBeGreaterThan(sharpe.annualised ?? 0);
  });
});
