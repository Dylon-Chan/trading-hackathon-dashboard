import { describe, expect, it } from "vitest";
import { FEATURES, type FeatureId, type FeatureViews } from "../src/contract/dashboard";
import type { SessionDate } from "../src/contract/time";
import { openBooks, type RawEvidence } from "../src/core/books";
import { DERIVE, deriveDashboard } from "../src/core/features";
import { EMPTY_EVIDENCE, at, capturedSession, fixtureEvidence, healthySources, pinnedConfig } from "./helpers/fixtures";

const config = pinnedConfig();
const evening = at("2026-11-18T22:00:00-05:00");
const books = openBooks(fixtureEvidence(), config, evening);
const day17 = "2026-11-17" as SessionDate;
const day18 = "2026-11-18" as SessionDate;
const V1 = "50726f53eec12a8c70db6516928f2fe3b556089a";

function view<Id extends FeatureId>(id: Id, from = books): FeatureViews[Id] {
  return DERIVE[id](from);
}

function withMemory(edit: (memory: RawEvidence["memory"]) => RawEvidence["memory"]): RawEvidence {
  const evidence = fixtureEvidence();
  return { ...evidence, memory: edit(evidence.memory) };
}

function replaceFile(path: string, content: string) {
  return (memory: RawEvidence["memory"]) => memory.map((file) => (file.path === path ? { path, content } : file));
}

describe("features on the 19 Nov fixture, seen on the evening of 18 Nov", () => {
  it("equity: one day per session with its open, close, limits and intraday samples", () => {
    const equity = view("equity");
    expect(equity.days.map((day) => [day.date, day.open, day.close, day.limitsVersion.commit])).toEqual([
      [day17, 100000, 100345.186, V1],
      [day18, 100345.186, 100251.442, V1],
    ]);
    expect(equity.days[0]?.dailyStopLine).toBeCloseTo(100000 * (1 - 0.01), 6);
    expect(equity.days[1]?.killLine).toBeCloseTo(100000 * (1 - 0.04), 6);
    for (const day of equity.days) {
      expect(day.samples.length).toBeGreaterThan(10);
      expect(day.samples.every((sample) => sample.drawdownFromPeak >= 0)).toBe(true);
    }
  });

  it("funnel: scouted comes from the watchlist file and later stages from trading lines only", () => {
    const funnel = view("funnel");
    const stages = (date: SessionDate) => funnel.days.find((day) => day.date === date)?.stages ?? [];
    expect(stages(day17).map((stage) => [stage.stage, stage.records, stage.distinct])).toEqual([
      ["scouted", 10, 10],
      ["proposed", 1, 1],
      ["approved", 1, 1],
      ["filled", 1, 1],
      ["exited", 1, 1],
    ]);
    expect(stages(day18).map((stage) => [stage.stage, stage.records, stage.distinct])).toEqual([
      ["scouted", 20, 20],
      ["proposed", 7, 2],
      ["approved", 2, 2],
      ["filled", 2, 2],
      ["exited", 2, 2],
    ]);
    const skips = stages(day18)[1]?.lostBefore[0];
    expect([skips?.reason.untrusted, skips?.count]).toEqual(["relative volume below the threshold", 210]);
    expect(stages(day18)[2]?.lostBefore.map((reason) => [reason.reason.untrusted, reason.count])).toEqual([["already holding this symbol", 5]]);
  });

  it("decisions: newest day first, every line counted, setup checks counted apart", () => {
    const days = view("decisions").days;
    expect(days.map((day) => [day.date, day.resource])).toEqual([
      [day18, "decisions/2026-11-18.json"],
      [day17, "decisions/2026-11-17.json"],
    ]);
    expect(days.reduce((sum, day) => sum + day.total, 0)).toBe(922);
    expect(days[1]?.setupChecks).toBeGreaterThanOrEqual(400);
    expect(days[0]?.byAction.EXIT).toBe(3);
  });

  it("limits: 18 Nov's usage against the limits that day ran under", () => {
    const limits = view("limits");
    const gauge = (id: string) => limits.gauges.find((candidate) => candidate.id === id);
    expect(limits.date).toBe(day18);
    expect(limits.gauges.map((candidate) => candidate.limitsVersion.commit)).toEqual(Array(6).fill(V1));
    expect(gauge("largest-position")?.usage).toBe(0);
    expect(gauge("largest-position")?.peak).toBeGreaterThan(0.09);
    expect(gauge("orders-today")?.usage).toBe(4);
    expect(gauge("distinct-tickers")).toMatchObject({ usage: 3, sense: "at-least", status: "ok" });
    expect(gauge("risk-per-trade")?.usage).toBeCloseTo(235.34 / 100345.186, 9);
    expect(gauge("risk-per-trade")?.status).toBe("near");
  });

  it("risk: the day's loss, drawdown, every trading halt and the Watchdog heartbeat", () => {
    const risk = view("risk");
    expect(risk.day).toMatchObject({ date: day18, open: 100345.186, equity: 100251.442, stopAt: 0.01 });
    expect(risk.day?.pnl).toBeCloseTo(-93.744, 6);
    expect(risk.drawdown.fromStart).toBe(0);
    expect(risk.drawdown.killAt).toBe(0.04);
    expect(risk.killSwitch?.active).toBe(false);
    expect(risk.halts[0]).toMatchObject({ date: day18, agent: "watchdog", kind: "routine" });
    expect(risk.halts.some((halt) => halt.kind === "failure")).toBe(true);
    expect(risk.halts.some((halt) => halt.agent === "analyst" && halt.date === day17 && halt.at >= at("2026-11-17T11:00:00-05:00"))).toBe(false);
    expect(risk.heartbeat.lastBeatAt).toBe(at("2026-11-18T20:56:28.438Z"));
    expect(risk.heartbeat.nextDueAt).not.toBeNull();
    expect(risk.heartbeat.graceSeconds).toBe(240);
  });

  it("metrics: three closed trades and two wins, where the Reporter counted the repeated close", () => {
    const metrics = view("metrics");
    expect(metrics.sessions).toBe(2);
    expect(metrics.cumulativeReturn).toBeCloseTo(0.00251442, 9);
    expect(metrics.trades.closed).toBe(3);
    expect(metrics.trades.hitRate).toBeCloseTo(2 / 3, 9);
    expect(metrics.trades.netPnlUsd).toBeCloseTo(251.442, 6);
    expect(metrics.trades.feesUsd).toBeCloseTo(2.004 + 4.011, 6);
    const reporterSharpe = 6.4432302571653866;
    const daily = reporterSharpe / Math.sqrt(252);
    expect(metrics.sharpe.annualised).toBeCloseTo(reporterSharpe, 9);
    expect(metrics.sharpe.n).toBe(2);
    expect(metrics.sharpe.standardError).toBeCloseTo(Math.sqrt((1 + daily ** 2 / 2) / 2) * Math.sqrt(252), 9);
    expect(metrics.worstDay?.date).toBe(day18);
    expect(metrics.reporter?.differences.map((difference) => [difference.figure, difference.reporter, difference.dashboard, difference.cause])).toEqual([
      ["closed-trades", 4, 3, "duplicate-exit"],
      ["hit-rate", 0.75, 2 / 3, "duplicate-exit"],
      ["expectancy", 80.11175, expect.closeTo(251.442 / 3, 6), "duplicate-exit"],
      ["profit-factor", 3.0981961041086925, expect.any(Number), "duplicate-exit"],
    ]);
  });

  it("trades: newest first, with the fee reconciliation per session", () => {
    const trades = view("trades");
    expect(trades.rows.map((row) => row.ticker)).toEqual(["US.MDLN", "US.TTWO", "US.SHAZ"]);
    expect(trades.reconciliation.map((day) => [day.date, day.filledOrders])).toEqual([
      [day17, 2],
      [day18, 4],
    ]);
    expect(trades.reconciliation[0]?.feesUsd).toBeCloseTo(2.004, 6);
    expect(trades.reconciliation[1]?.feesUsd).toBeCloseTo(4.011, 6);
  });

  it("pipeline: every run grouped by day, setup checks kept and marked", () => {
    const pipeline = view("pipeline");
    expect(pipeline.days.map((day) => day.date)).toEqual([day18, day17]);
    expect(pipeline.days.reduce((sum, day) => sum + day.runs.length, 0)).toBe(164);
    expect(pipeline.days[1]?.runs.filter((run) => run.provenance === "setup-check")).toHaveLength(9);
    expect(pipeline.days.reduce((sum, day) => sum + day.failed, 0)).toBeGreaterThanOrEqual(10);
  });

  it("live: the latest Watchdog session's Moomoo results, flat after the close", () => {
    const live = view("live");
    expect(live).toMatchObject({ asOf: at("2026-11-18T20:55:20.765Z"), runId: "sess_00vwi9a3lx3b4w0ur638", equity: 100251.442, positions: [], openOrders: [] });
  });

  it("latency: hop medians over the entry and SPY-close cycles with an event log", () => {
    const latency = view("latency");
    expect(latency.cycles.map((cycle) => cycle.runId)).toEqual(["sess_00vvxam40yxvk8up84yk", "sess_00vwg0zwavta8dpzt68h"]);
    expect(latency.medians[0]).toEqual({ from: "session-start", to: "strategist-start", medianSeconds: (24.597 + 18.555) / 2, n: 2 });
    expect(latency.medians.at(-1)).toMatchObject({ from: "executor-start", to: "order-sent", n: 1 });
    expect(latency.endToEnd).toEqual({ medianSeconds: 291.829, n: 1 });
  });

  it("legs: cumulative R per leg against both invalidation rules", () => {
    const legs = view("legs").legs;
    const orb = legs.find((leg) => leg.leg === "orb");
    const expected = 345.186 / 200.93 + (-152.725 - 4.011 / 2) / 235.34 + (62.992 - 4.011 / 2) / 232.128;
    expect(orb?.closed).toBe(3);
    expect(orb?.cumulativeR).toBeCloseTo(expected, 9);
    expect(orb?.state).toBe("ok");
    expect(orb?.reachable).toMatchObject({ minTrades: 5, tradesShort: 2, fired: false });
    expect(legs.find((leg) => leg.leg === "spy_close")?.closed).toBe(0);
  });

  it("credits: every session's total, setup checks within it, and per closed trade", () => {
    const credits = view("credits");
    expect(credits.total).toBeCloseTo(1405.88, 6);
    expect(credits.setupChecks).toBeCloseTo(6.09 + 21.67 + 3.36 + 8.85 + 3.39 + 3.96 + 2.96 + 4.52 + 3.61, 6);
    expect(credits.perClosedTrade).toBeCloseTo((credits.total - credits.setupChecks) / 3, 9);
    expect(credits.byDay.at(-1)?.runningTotal).toBeCloseTo(credits.total, 6);
    expect(credits.byAgent.executor).toBeCloseTo(8.77, 6);
  });
});

describe("panel states", () => {
  it("publishes every panel as data on the evening of 18 Nov", () => {
    const { dashboard, decisionPages } = deriveDashboard(books);
    for (const id of Object.keys(FEATURES) as FeatureId[]) expect([id, dashboard.features[id].state]).toEqual([id, "data"]);
    expect(dashboard.focus).toBe(day18);
    expect(dashboard.account.label).toBe("Paper");
    expect(decisionPages.map((page) => [page.date, page.rows.length])).toEqual([
      [day17, expect.any(Number)],
      [day18, expect.any(Number)],
    ]);
    expect(dashboard.configOwner.limitsVersions.map((version) => version.commit)).toEqual([V1, "956e0bffb1cd75a0a35a6c4e4643e72f5f4b4b1e"]);
  });

  it("before the 19 Nov open, keeps the last observed session's limit usage and the history", () => {
    const { dashboard } = deriveDashboard(openBooks(fixtureEvidence(), config, at("2026-11-19T08:00:00-05:00")));
    expect(dashboard.focus).toBe("2026-11-19");
    expect(dashboard.features.limits.state === "data" && dashboard.features.limits.view.date).toBe(day18);
    expect(dashboard.features.live.state).toBe("data");
    expect(dashboard.features.risk.state === "data" && dashboard.features.risk.view.day?.date).toBe(day18);
    expect(dashboard.features.equity.state === "data" && dashboard.features.equity.view.days.map((day) => day.date)).toEqual([day17, day18]);
  });

  it("marks every panel empty on an empty store", () => {
    const { dashboard, decisionPages } = deriveDashboard(openBooks(EMPTY_EVIDENCE, config, evening));
    for (const id of Object.keys(FEATURES) as FeatureId[]) expect([id, dashboard.features[id].state]).toEqual([id, "empty"]);
    expect(decisionPages).toEqual([]);
  });

  it("marks the panels that read a failing source as error and keeps the cached view", () => {
    const sources = healthySources().map((status) => (status.source === "sessions" ? { ...status, error: "rate-limited" as const } : status));
    const { dashboard } = deriveDashboard(openBooks(fixtureEvidence({ sources }), config, evening));
    expect(dashboard.features.pipeline).toMatchObject({ state: "error", source: "sessions" });
    expect(dashboard.features.pipeline.state === "error" && dashboard.features.pipeline.view?.days.length).toBe(2);
    expect(dashboard.features.equity.state).toBe("data");
  });
});

describe("edge cases", () => {
  it("no closes: no returns, no Sharpe, and fees unknown", () => {
    const noCloses = openBooks(withMemory(replaceFile("trader/equity.csv", "date,equity\n")), config, evening);
    const metrics = view("metrics", noCloses);
    expect(metrics).toMatchObject({ sessions: 0, cumulativeReturn: 0, worstDay: null, sharpe: { annualised: null, n: 0, standardError: null } });
    expect(noCloses.trades.every((trade) => trade.checks.includes("fees-unknown"))).toBe(true);
    expect(metrics.trades.netPnlUsd).toBeCloseTo(347.19 - 152.725 + 62.992, 6);
    expect(view("trades", noCloses).reconciliation).toEqual([]);
  });

  it("one return: Sharpe stays null with n = 1, and the next day's fees are carried", () => {
    const one = openBooks(withMemory(replaceFile("trader/equity.csv", "date,equity\n2026-11-17,100345.186\n")), config, evening);
    expect(view("metrics", one).sharpe).toEqual({ annualised: null, n: 1, standardError: null });
    expect(one.fees.get(day18)?.basis).toBe("carried");
    expect(one.trades.find((trade) => trade.ticker === "US.MDLN")?.checks).toContain("fees-carried-from-earlier-session");
  });

  it("an open trade has no exit, no fees and no R, and is not counted as closed", () => {
    const open = openBooks(
      withMemory((memory) => memory.map((file) => (file.path === "trader/journal/2026-11-17/watchdog.jsonl" ? { ...file, content: file.content.split("\n").filter((line) => !line.includes('"action": "EXIT"')).join("\n") } : file))),
      config,
      evening,
    );
    const shaz = open.trades.find((trade) => trade.ticker === "US.SHAZ");
    expect(shaz).toMatchObject({ exit: null, grossPnlUsd: null, feesUsd: null, netPnlUsd: null, r: null });
    expect(view("metrics", open).trades.closed).toBe(2);
    expect(view("trades", open).rows).toHaveLength(3);
    expect(view("funnel", open).days.find((day) => day.date === day17)?.stages.at(-1)?.records).toBe(0);
  });
});

describe("an open position", () => {
  const evidence = fixtureEvidence();
  const executor = capturedSession("entry_with_executor");
  const executorEvents = executor.threadEvents.get(executor.threads.find((thread) => thread.name === "trader-executor")?.id ?? "") ?? [];
  const watchdogRun = "sess_synthetic_watchdog";
  const events = new Map(evidence.runs.events);
  events.delete(capturedSession("wd_last").id);
  events.set(watchdogRun, executorEvents);
  const session = {
    id: watchdogRun,
    source_type: "schedule",
    template: { name: "trader-watchdog" },
    status: "idle",
    title: "trader-watchdog",
    stats: { active_seconds: 60 },
    usage: { total_credits: 0 },
    created_at: "2026-11-18T17:03:50Z",
  };
  const open = openBooks(
    {
      ...evidence,
      memory: evidence.memory.filter(
        (file) => file.path !== "trader/journal/2026-11-18/watchdog.1435.jsonl" && !/watchdog\/2026-11-18T1[2-5]\d\d\//.test(file.path),
      ),
      runs: { ...evidence.runs, sessions: [session, ...evidence.runs.sessions], events },
    },
    config,
    evening,
  );

  it("live: weight, stop, distance to stop and the open trade, from the broker's own numbers", () => {
    const live = view("live", open);
    expect(live).toMatchObject({ runId: watchdogRun, equity: 100215.866 });
    expect(live.positions).toHaveLength(1);
    const [ttwo] = live.positions;
    expect(ttwo).toMatchObject({ ticker: "US.TTWO", qty: 41, price: 218, costPrice: 221.13, unrealisedPnlUsd: -128.33, stop: { price: 215.39, source: "plan" }, tradeId: "2026-11-18:US.TTWO" });
    expect(ttwo?.weight).toBeCloseTo(8938 / 100215.866, 12);
    expect(ttwo?.distanceToStop).toBeCloseTo((218 - 215.39) / 218, 12);
  });

  it("limits: usage read from the position, not only the day's peak", () => {
    const gauge = (id: string) => view("limits", open).gauges.find((candidate) => candidate.id === id);
    expect(gauge("largest-position")?.usage).toBeCloseTo(8938 / 100215.866, 12);
    expect(gauge("gross-exposure")?.usage).toBeCloseTo(8938 / 100215.866, 12);
    expect(gauge("open-positions")?.usage).toBe(1);
  });
});
