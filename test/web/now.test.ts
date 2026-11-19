import { describe, expect, it } from "vitest";
import type { Dashboard, Heartbeat } from "../../src/contract/dashboard";
import { instantFromIso } from "../../src/contract/time";
import { lastClosedTrade, nextRun, nowFigures } from "../../src/web/now";
import * as sample from "../fixtures/dashboard.sample";
import type { SampleName } from "../fixtures/dashboard.sample";

function at(iso: string) {
  const instant = instantFromIso(iso);
  if (instant === null) throw new Error(iso);
  return instant;
}

const dashboard = (name: SampleName): Dashboard => sample.sampleScenario(name).dashboard;

describe("what the strip says is happening now", () => {
  it("reads the day's P&L, the equity and the exposure from a live session", () => {
    const figures = nowFigures(dashboard("live"));
    expect(figures.equity).toBe(100252.646);
    expect(figures.today).toEqual({ date: "2026-11-18", pnl: -92.54, ratio: -0.000922 });
    expect(figures.exposure?.count).toBe(1);
    expect(figures.exposure?.gross).toBeCloseTo(0.0963, 6);
  });

  it("reads a flat account as zero positions and zero exposure, not as a missing figure", () => {
    expect(nowFigures(dashboard("closed")).exposure).toEqual({ count: 0, gross: 0 });
  });

  it("leaves exposure unknown when the sessions source failed, and keeps the figures the memory store still gives", () => {
    const figures = nowFigures(dashboard("error"));
    expect(figures.exposure).toBeNull();
    expect(figures.equity).toBe(100252.646);
    expect(figures.today?.pnl).toBe(-92.54);
  });

  it("has nothing to say before the first session", () => {
    expect(nowFigures(dashboard("empty"))).toEqual({ equity: null, today: null, exposure: null, heartbeat: null });
  });

  it("names the last closed trade by its exit time, and none when nothing closed", () => {
    expect(lastClosedTrade(dashboard("closed"))?.ticker).toBe("US.MDLN");
    expect(lastClosedTrade(dashboard("empty"))).toBeNull();
  });
});

describe("the next run", () => {
  const beat = (patch: Partial<Heartbeat>): Heartbeat => ({ lastRunId: null, lastBeatAt: at("2026-11-18T14:00:00-05:00"), lastOutcome: "ok", nextDueAt: at("2026-11-18T14:10:00-05:00"), graceSeconds: 240, observedAt: at("2026-11-18T14:05:00-05:00"), ...patch });

  it("counts down to the due time while it is near", () => {
    const due = at("2026-11-18T14:10:00-05:00");
    expect(nextRun(beat({}), at("2026-11-18T14:07:19-05:00"))).toEqual({ kind: "in", at: due });
  });

  it("says due once the time has come and the grace has not run out", () => {
    expect(nextRun(beat({}), at("2026-11-18T14:11:00-05:00"))).toEqual({ kind: "due" });
  });

  it("says late once a sync that looked after the deadline saw no newer run", () => {
    expect(nextRun(beat({ observedAt: at("2026-11-18T14:20:00-05:00") }), at("2026-11-18T14:20:00-05:00"))).toEqual({ kind: "late" });
  });

  it("says idle when the next run is more than an hour off, or none is scheduled, or it already ran", () => {
    expect(nextRun(beat({ nextDueAt: at("2026-11-19T09:25:00-05:00") }), at("2026-11-18T16:42:00-05:00"))).toEqual({ kind: "idle" });
    expect(nextRun(beat({ nextDueAt: null }), at("2026-11-18T14:05:00-05:00"))).toEqual({ kind: "idle" });
    expect(nextRun(beat({ lastBeatAt: at("2026-11-18T14:10:30-05:00") }), at("2026-11-18T14:11:00-05:00"))).toEqual({ kind: "idle" });
  });

  it("says unknown when no beat has been seen", () => {
    expect(nextRun(beat({ lastBeatAt: null }), at("2026-11-18T14:05:00-05:00"))).toEqual({ kind: "unknown" });
  });
});
