import { describe, expect, it } from "vitest";
import type { SessionDate } from "../../src/contract/time";
import { parseDecisionFilter } from "../../src/web/filter";
import { collapseSkips } from "../../src/web/panels/DecisionsPanel";
import * as sample from "../fixtures/dashboard.sample";
const page = sample.sampleScenario("closed").decisionPages.find((entry) => entry.date === "2026-11-18");
if (page === undefined) throw new Error("no 18 Nov page");

describe("the decision log", () => {
  it("collapses SKIP lines to one row per cycle and reason, and keeps every other line", () => {
    const display = collapseSkips(page.rows);
    const groups = display.flatMap((entry) => (entry.kind === "skips" ? [entry] : []));
    expect(groups.reduce((total, group) => total + group.rows.length, 0)).toBe(708);
    expect(display.filter((entry) => entry.kind === "decision")).toHaveLength(page.rows.length - 708);
    for (const group of groups) {
      expect(new Set(group.rows.map((row) => `${row.cycleId}|${row.reason.untrusted}`)).size).toBe(1);
    }
    expect(display.length).toBeLessThan(page.rows.length / 3);
  });

  it("puts a collapsed group where its first line happened", () => {
    const display = collapseSkips(page.rows);
    const times = display.map((entry) => (entry.kind === "decision" ? entry.row.at : entry.rows[0]!.at));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });
});

describe("the filter in the URL", () => {
  const date = "2026-11-18" as SessionDate;

  it("reads each known value", () => {
    const filter = parseDecisionFilter(new URLSearchParams("agent=risk-manager&action=REJECT&ticker=US.MDLN&setup=1"), date);
    expect(filter).toEqual({ date, agent: "risk-manager", action: "REJECT", ticker: "US.MDLN", includeSetupChecks: true });
  });

  it("falls back to no filter for an unknown value", () => {
    const filter = parseDecisionFilter(new URLSearchParams("agent=intern&action=BUY&ticker=<script>&setup=yes"), date);
    expect(filter).toEqual({ date, agent: null, action: null, ticker: null, includeSetupChecks: false });
  });
});
