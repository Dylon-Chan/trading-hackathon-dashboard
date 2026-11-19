import { describe, expect, it } from "vitest";
import {
  FEATURES,
  FEATURE_SOURCES,
  HEARTBEAT_IDLE_HORIZON_SECONDS,
  decisionsPath,
  filterDecisions,
  heartbeatState,
  type DecisionFilter,
  type DecisionPage,
  type Heartbeat,
} from "../../src/contract/dashboard";
import type { Instant, SessionDate } from "../../src/contract/time";
import type {
  AgentRole,
  CycleId,
  Decision,
  DecisionId,
  Provenance,
  Ticker,
  UntrustedJson,
  UntrustedText,
} from "../../src/contract/vocabulary";

const day = "2026-11-18" as SessionDate;
const text = (untrusted: string): UntrustedText => ({ untrusted });
const json: UntrustedJson = { untrustedJson: "{}" };

function line(
  n: number,
  agent: AgentRole,
  action: "SKIP" | "ENTER" | "HALT",
  ticker: string | null,
  provenance: Provenance = "trading",
): Decision {
  const common = {
    id: `trader/journal/2026-11-18/${agent}.jsonl#${n}.0` as DecisionId,
    at: (1_795_000_000_000 + n) as Instant,
    date: day,
    agent,
    ticker: ticker as Ticker | null,
    leg: null,
    cycleId: null as CycleId | null,
    reason: text("r"),
    data: json,
    provenance,
    duplicateOf: null,
  };
  switch (action) {
    case "SKIP":
      return { ...common, action };
    case "ENTER":
      return { ...common, action, fill: null };
    case "HALT":
      return { ...common, action, halt: "failure" };
  }
}

const page: DecisionPage = {
  schema: 1,
  date: day,
  rows: [
    line(1, "strategist", "SKIP", "US.MDLN"),
    line(2, "executor", "ENTER", "US.TTWO"),
    line(3, "watchdog", "HALT", null),
    line(4, "analyst", "SKIP", "US.MDLN", "setup-check"),
  ],
};

const everything: DecisionFilter = { date: day, agent: null, action: null, ticker: null, includeSetupChecks: true };

describe("filterDecisions", () => {
  it("keeps every row, in order, when nothing is selected", () => {
    expect(filterDecisions(page, everything)).toEqual(page.rows);
  });

  it("hides setup checks unless asked", () => {
    const rows = filterDecisions(page, { ...everything, includeSetupChecks: false });
    expect(rows.map((row) => row.provenance)).toEqual(["trading", "trading", "trading"]);
  });

  it("filters by agent, action and ticker together", () => {
    expect(filterDecisions(page, { ...everything, agent: "strategist" })).toHaveLength(1);
    expect(filterDecisions(page, { ...everything, action: "SKIP" })).toHaveLength(2);
    expect(filterDecisions(page, { ...everything, action: "SKIP", ticker: "US.MDLN" as Ticker })).toHaveLength(2);
    expect(filterDecisions(page, { ...everything, action: "SKIP", includeSetupChecks: false })).toHaveLength(1);
    expect(filterDecisions(page, { ...everything, ticker: "US.NONE" as Ticker })).toEqual([]);
  });

  it("returns nothing for a page of another session", () => {
    expect(filterDecisions(page, { ...everything, date: "2026-11-19" as SessionDate })).toEqual([]);
  });
});

describe("heartbeatState", () => {
  const dueAt = 1_795_000_000_000;
  const grace = 240;
  const deadline = dueAt + grace * 1000;
  const base: Heartbeat = {
    lastRunId: null,
    lastBeatAt: (dueAt - 300_000) as Instant,
    lastOutcome: "ok",
    nextDueAt: dueAt as Instant,
    graceSeconds: grace,
    observedAt: (dueAt - 10_000) as Instant,
  };
  const at = (ms: number): Instant => ms as Instant;

  it("is unknown before any beat", () => {
    expect(heartbeatState({ ...base, lastBeatAt: null }, at(dueAt))).toBe("unknown");
  });

  it("is idle with nothing scheduled", () => {
    expect(heartbeatState({ ...base, nextDueAt: null }, at(dueAt))).toBe("idle");
  });

  it("is idle when the next run is more than an hour away, ok inside the hour", () => {
    const horizon = HEARTBEAT_IDLE_HORIZON_SECONDS * 1000;
    expect(heartbeatState(base, at(dueAt - horizon - 1))).toBe("idle");
    expect(heartbeatState(base, at(dueAt - horizon))).toBe("ok");
    expect(heartbeatState(base, at(dueAt - 60_000))).toBe("ok");
  });

  it("is ok through the grace period", () => {
    expect(heartbeatState(base, at(dueAt))).toBe("ok");
    expect(heartbeatState(base, at(deadline))).toBe("ok");
  });

  it("is late only when a sync looked after the deadline and saw no newer run", () => {
    const seen = { ...base, observedAt: at(deadline + 1000) };
    expect(heartbeatState(seen, at(deadline + 1))).toBe("late");
    expect(heartbeatState(seen, at(deadline + 3_600_000))).toBe("late");
  });

  it("is unknown past the deadline when no sync has looked since", () => {
    expect(heartbeatState(base, at(deadline + 1))).toBe("unknown");
    expect(heartbeatState({ ...base, observedAt: null }, at(deadline + 1))).toBe("unknown");
    expect(heartbeatState({ ...base, observedAt: at(deadline - 1) }, at(deadline + 1))).toBe("unknown");
  });

  it("is ok when the last beat is at or after the run that was due", () => {
    const beaten = { ...base, lastBeatAt: at(dueAt + 5000), observedAt: at(deadline + 1000) };
    expect(heartbeatState(beaten, at(deadline + 600_000))).toBe("ok");
  });
});

describe("feature list", () => {
  it("names a source for every feature", () => {
    expect(Object.keys(FEATURE_SOURCES).sort()).toEqual(Object.keys(FEATURES).sort());
  });

  it("builds a decisions resource path from a session date", () => {
    expect(decisionsPath(day)).toBe("decisions/2026-11-18.json");
  });
});
