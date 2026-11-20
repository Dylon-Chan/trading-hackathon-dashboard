import { describe, expect, it } from "vitest";
import { MILESTONES } from "../../src/contract/dashboard";
import type { EquityView } from "../../src/contract/dashboard";
import type { Run } from "../../src/contract/vocabulary";
import { instantFromIso } from "../../src/contract/time";
import { barPath } from "../../src/web/charts/BarChart";
import { equityPoints, spreadLabels } from "../../src/web/charts/EquityChart";
import { polylineLength } from "../../src/web/charts/EquityPlot";
import { hopSeries } from "../../src/web/charts/hops";
import { laneOf } from "../../src/web/charts/PipelineTimeline";
import { sessionFraction } from "../../src/web/charts/time";
import * as sample from "../fixtures/dashboard.sample";

const { dashboard } = sample.sampleScenario("closed");

function equityView(): EquityView {
  const panel = dashboard.features.equity;
  if (panel.state !== "data") throw new Error("sample equity is not data");
  return panel.view;
}

describe("equity points", () => {
  const view = equityView();
  const { points, width } = equityPoints(view.days, dashboard.calendar, view.startEquity);

  it("collapses overnight: each session is one unit wide and the gap between them is small", () => {
    expect(width).toBeGreaterThan(2);
    expect(width).toBeLessThan(2.2);
    const firstOfSecond = points.find((point) => point.date === "2026-11-18");
    expect(firstOfSecond?.x).toBeGreaterThan(1);
    expect(firstOfSecond?.x).toBeLessThan(1.1);
  });

  it("measures one day's peak from that day alone", () => {
    const day = view.days[view.days.length - 1]!;
    const lifted = { ...day, samples: day.samples.map((sample) => ({ ...sample, drawdownFromPeak: 0.5 })) };
    const alone = equityPoints([lifted], dashboard.calendar, view.startEquity, true).points;
    let high = day.open;
    for (const point of alone) {
      high = Math.max(high, point.equity);
      expect(point.peak).toBe(high);
    }
  });

  it("runs left to right", () => {
    for (let index = 1; index < points.length; index += 1) expect(points[index]!.x).toBeGreaterThanOrEqual(points[index - 1]!.x);
  });

  it("carries the running peak across sessions, never below the equity", () => {
    let previous = view.startEquity;
    for (const point of points) {
      expect(point.peak).toBeGreaterThanOrEqual(point.equity - 1e-6);
      expect(point.peak).toBeGreaterThanOrEqual(previous - 1e-6);
      previous = point.peak;
    }
  });

  it("ends each closed session on its close", () => {
    const closes = points.filter((point) => point.kind === "close").map((point) => point.equity);
    expect(closes).toEqual([100345.186, 100251.442]);
  });

  it("places the open at 09:30 and the close at 16:00", () => {
    const at = (clock: string) => {
      const instant = instantFromIso(`2026-11-18T${clock}-05:00`);
      if (instant === null) throw new Error(clock);
      return instant;
    };
    expect(sessionFraction(at("09:30:00"), dashboard.calendar)).toBe(0);
    expect(sessionFraction(at("12:45:00"), dashboard.calendar)).toBe(0.5);
    expect(sessionFraction(at("16:00:00"), dashboard.calendar)).toBe(1);
    expect(sessionFraction(at("16:40:00"), dashboard.calendar)).toBe(1);
  });
});

describe("bars", () => {
  it("rounds the data end and leaves the baseline square, whichever way the bar points", () => {
    const up = barPath(0, 100, 50, 24, 4);
    expect(up.startsWith("M0,100L0,54Q0,50")).toBe(true);
    expect(up.endsWith("L24,100Z")).toBe(true);
    const down = barPath(0, 100, 150, 24, 4);
    expect(down.startsWith("M0,100L0,146Q0,150")).toBe(true);
  });

  it("does not round past the bar's own height", () => {
    expect(barPath(0, 100, 99, 24, 4)).toContain("Q0,99 1,99");
  });
});

describe("the pipeline lanes", () => {
  const runs = (): readonly Run[] => {
    const panel = dashboard.features.pipeline;
    if (panel.state !== "data") throw new Error("sample pipeline is not data");
    return panel.view.days.flatMap((day) => day.runs);
  };

  it("puts every run in a lane, and setup checks only in the setup lane", () => {
    for (const run of runs()) {
      const lane = laneOf(run);
      expect(["scout", "entries", "spy_close", "watchdog", "report", "setup"]).toContain(lane);
      expect(run.provenance === "setup-check").toBe(lane === "setup");
    }
  });

  it("files prepare with scout and an unknown kind with the setup checks", () => {
    const base = runs()[0] as Run;
    expect(laneOf({ ...base, kind: "prepare", provenance: "trading" })).toBe("scout");
    expect(laneOf({ ...base, kind: "unknown", provenance: "trading" })).toBe("setup");
  });
});

describe("hop series", () => {
  it("assigns every milestone but the last to a series", () => {
    const assigned = MILESTONES.map((milestone) => hopSeries(milestone));
    expect(assigned.slice(0, -1).every((series) => series !== null)).toBe(true);
    expect(assigned.at(-1)).toBeNull();
    expect(new Set(assigned.filter((series) => series !== null)).size).toBe(4);
  });
});

describe("direct labels", () => {
  it("leaves labels that already clear each other where they are", () => {
    expect(spreadLabels([40, 120], 18, 10, 200)).toEqual([40, 120]);
  });

  it("pushes apart two labels that would collide, whatever order they arrive in", () => {
    const [first, second] = spreadLabels([100, 96], 18, 10, 200);
    expect(Math.abs((first ?? 0) - (second ?? 0))).toBeGreaterThanOrEqual(18);
    expect(first).toBeGreaterThan(second ?? 0);
  });

  it("keeps every label inside the plot, even when they are crowded against the bottom", () => {
    const placed = spreadLabels([196, 198, 199], 18, 10, 200);
    expect(Math.max(...placed)).toBeLessThanOrEqual(200);
    expect(Math.min(...placed)).toBeGreaterThanOrEqual(10);
    expect(new Set(placed).size).toBe(3);
  });
});

describe("the length of a drawn line", () => {
  it("adds the straight segments between the points it passes through", () => {
    expect(polylineLength([{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 3, y: 14 }])).toBe(15);
  });

  it("is zero for no line and for a single point", () => {
    expect(polylineLength([])).toBe(0);
    expect(polylineLength([{ x: 5, y: 5 }])).toBe(0);
  });
});
