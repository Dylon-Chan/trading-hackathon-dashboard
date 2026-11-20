import { describe, expect, it } from "vitest";
import { instantFromIso } from "../../src/contract/time";
import * as session from "../../src/web/session";
import * as sample from "../fixtures/dashboard.sample";
import type { SampleName } from "../fixtures/dashboard.sample";

function at(iso: string) {
  const instant = instantFromIso(iso);
  if (instant === null) throw new Error(iso);
  return instant;
}

describe("market hours", () => {
  const { calendar } = sample.sampleScenario("closed").dashboard;

  it("is open between 09:30 and 16:00 exchange time on a session", () => {
    expect(session.marketIsOpen(at("2026-11-18T09:30:00-05:00"), calendar)).toBe(true);
    expect(session.marketIsOpen(at("2026-11-18T15:59:00-05:00"), calendar)).toBe(true);
    expect(session.marketIsOpen(at("2026-11-18T16:00:00-05:00"), calendar)).toBe(false);
    expect(session.marketIsOpen(at("2026-11-18T09:29:00-05:00"), calendar)).toBe(false);
  });

  it("is closed on a day that is not a session, and at 13:00 on a half day", () => {
    expect(session.marketIsOpen(at("2026-11-21T11:00:00-05:00"), calendar)).toBe(false);
    expect(session.marketIsOpen(at("2026-11-27T12:59:00-05:00"), calendar)).toBe(true);
    expect(session.marketIsOpen(at("2026-11-27T13:00:00-05:00"), calendar)).toBe(false);
  });
});

describe("the data chip", () => {
  const tone = (name: SampleName, unreachable = false) => {
    const { dashboard, now } = sample.sampleScenario(name);
    return session.dataChip(dashboard, now, unreachable).tone;
  };

  it("is green when fresh in market hours, amber when stale, grey when the market is closed", () => {
    expect(tone("live")).toBe("live");
    expect(tone("stale")).toBe("stale");
    expect(tone("closed")).toBe("closed");
  });

  it("is amber when a source failed, even if the sync is recent", () => {
    expect(tone("error")).toBe("stale");
  });

  it("says unreachable when the last poll failed, in market hours or not, and keeps the data's own age", () => {
    for (const name of ["live", "stale", "closed", "error"] as const) expect([name, tone(name, true)]).toEqual([name, "unreachable"]);
    const { dashboard, now } = sample.sampleScenario("closed");
    expect(session.dataChip(dashboard, now, true).ageSeconds).toBe(session.dataChip(dashboard, now, false).ageSeconds);
  });

  it("measures age from the stalest source", () => {
    const { dashboard, now } = sample.sampleScenario("error");
    const chip = session.dataChip(dashboard, now, false);
    expect(chip.ageSeconds).toBeGreaterThan(30 * 60);
  });
});

describe("session days", () => {
  it("lists only days with an equity day, a decision file or runs", () => {
    const days = session.daysWithData(sample.sampleScenario("closed").dashboard);
    expect([...days].sort()).toEqual(["2026-11-17", "2026-11-18"]);
    expect(session.daysWithData(sample.sampleScenario("empty").dashboard).size).toBe(0);
  });
});

describe("the day selected by default", () => {
  const { dashboard } = sample.sampleScenario("closed");
  const nextDay = dashboard.calendar.sessions.find((date) => date > "2026-11-18");

  it("is the focus session when it has data", () => {
    expect(session.defaultDay(dashboard)).toBe("2026-11-18");
  });

  it("is the newest session with data when the focus has none yet", () => {
    expect(nextDay).toBeDefined();
    expect(session.defaultDay({ ...dashboard, focus: nextDay ?? null })).toBe("2026-11-18");
  });

  it("is the focus session when no day has data", () => {
    const empty = sample.sampleScenario("empty").dashboard;
    expect(session.defaultDay(empty)).toBe(empty.focus);
  });
});

describe("the session state", () => {
  const { calendar } = sample.sampleScenario("closed").dashboard;
  const state = (iso: string) => session.sessionState(calendar, at(iso));
  const open = (date: string, clock: string) => at(`${date}T${clock}-05:00`);

  it("is pre-market before the open, with the open as its next boundary", () => {
    expect(state("2026-11-18T08:00:00-05:00")).toEqual({ kind: "pre-market", next: open("2026-11-18", "09:30:00") });
    expect(state("2026-11-18T09:29:59-05:00").kind).toBe("pre-market");
  });

  it("is open from 09:30 to 16:00, with the close as its next boundary", () => {
    expect(state("2026-11-18T09:30:00-05:00")).toEqual({ kind: "open", next: open("2026-11-18", "16:00:00") });
    expect(state("2026-11-18T15:59:59-05:00").kind).toBe("open");
  });

  it("is closed from 16:00, and the next boundary is the next session's open", () => {
    expect(state("2026-11-18T16:00:00-05:00")).toEqual({ kind: "closed", next: open("2026-11-19", "09:30:00") });
  });

  it("skips a weekend: Friday evening and Saturday both wait for Monday", () => {
    const monday = open("2026-11-23", "09:30:00");
    expect(state("2026-11-20T17:00:00-05:00")).toEqual({ kind: "closed", next: monday });
    expect(state("2026-11-21T11:00:00-05:00")).toEqual({ kind: "closed", next: monday });
  });

  it("skips a holiday that is not in the calendar", () => {
    expect(state("2026-11-26T11:00:00-05:00")).toEqual({ kind: "closed", next: open("2026-11-27", "09:30:00") });
  });

  it("closes a half day at 13:00 and says so while it is open", () => {
    expect(state("2026-11-27T12:59:59-05:00")).toEqual({ kind: "half-day-open", next: open("2026-11-27", "13:00:00") });
    expect(state("2026-11-27T09:00:00-05:00").kind).toBe("pre-market");
    expect(state("2026-11-27T13:00:00-05:00").kind).toBe("closed");
  });

  it("has no next open after the last session in the calendar", () => {
    expect(state("2026-11-27T13:00:00-05:00")).toEqual({ kind: "closed", next: null });
    expect(state("2026-12-01T10:00:00-05:00")).toEqual({ kind: "closed", next: null });
  });

  it("is closed before the first session, and its next boundary is that session's open", () => {
    expect(state("2026-11-16T14:00:00-05:00")).toEqual({ kind: "closed", next: open("2026-11-17", "09:30:00") });
  });

  it("builds a boundary on the other side of a daylight-saving change from the right offset", () => {
    const spring = { timezone: "America/New_York", sessions: ["2026-03-06", "2026-03-09"] as unknown as typeof calendar.sessions, halfDays: [] };
    expect(session.sessionState(spring, at("2026-03-06T17:00:00-05:00"))).toEqual({ kind: "closed", next: at("2026-03-09T09:30:00-04:00") });
    expect(session.sessionState(spring, at("2026-03-09T09:30:00-04:00"))).toEqual({ kind: "open", next: at("2026-03-09T16:00:00-04:00") });
  });
});
