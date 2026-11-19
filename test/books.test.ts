import { describe, expect, it } from "vitest";
import type { SessionDate } from "../src/contract/time";
import { openBooks } from "../src/core/books";
import { at, fixtureEvidence, pinnedConfig, EMPTY_EVIDENCE } from "./helpers/fixtures";

const config = pinnedConfig();
const evening = at("2026-11-18T22:00:00-05:00");
const books = openBooks(fixtureEvidence(), config, evening);
const day17 = "2026-11-17" as SessionDate;
const day18 = "2026-11-18" as SessionDate;

function trade(ticker: string) {
  const found = books.trades.find((candidate) => candidate.ticker === ticker);
  if (found === undefined) throw new Error(`no ${ticker} trade`);
  return found;
}

describe("books against the 19 Nov store fixture", () => {
  it("pairs exactly three closed trades: SHAZ on 17 Nov, TTWO and MDLN on 18 Nov", () => {
    expect(books.trades.map((t) => [t.date, t.ticker, t.exit === null ? "open" : "closed"])).toEqual([
      [day17, "US.SHAZ", "closed"],
      [day18, "US.TTWO", "closed"],
      [day18, "US.MDLN", "closed"],
    ]);
  });

  it("counts 18 Nov's MDLN close once though two Watchdog runs logged it", () => {
    const exits = books.journal.entries.filter((e) => e.decision.action === "EXIT" && e.decision.ticker === "US.MDLN");
    expect(exits.map((e) => e.decision.duplicateOf === null)).toEqual([true, false]);
    expect(exits[1]?.decision.duplicateOf).toBe(exits[0]?.decision.id);
    expect(books.journal.trading.filter((e) => e.decision.action === "EXIT")).toHaveLength(3);
    expect(trade("US.MDLN").checks).toContain("exit-logged-twice");
  });

  it("takes risk as qty × |entry fill − stop|, never the pre-fill ticket figure", () => {
    expect(trade("US.SHAZ").riskUsd).toBeCloseTo(142 * (20.545 - 19.13), 9);
    expect(trade("US.SHAZ").riskUsd).toBeCloseTo(200.93, 2);
    expect(trade("US.TTWO").riskUsd).toBeCloseTo(235.34, 2);
    expect(trade("US.MDLN").riskUsd).toBeCloseTo(232.128, 3);
  });

  it("recomputes gross P&L from fills", () => {
    expect(trade("US.SHAZ").grossPnlUsd).toBeCloseTo(347.19, 6);
    expect(trade("US.TTWO").grossPnlUsd).toBeCloseTo(-152.725, 6);
    expect(trade("US.MDLN").grossPnlUsd).toBeCloseTo(62.992, 6);
  });

  it("reads the equity closes from equity.csv", () => {
    expect(books.state.closes).toEqual([
      { date: day17, equity: 100345.186 },
      { date: day18, equity: 100251.442 },
    ]);
  });

  it("reconciles fees against the equity curve: 2.004 over 17 Nov's two fills, 4.011 over 18 Nov's four", () => {
    const fees17 = books.fees.get(day17);
    const fees18 = books.fees.get(day18);
    expect(fees17?.basis).toBe("reconciled");
    expect(fees17?.filledOrders).toBe(2);
    expect((fees17?.perOrderUsd ?? 0) * 2).toBeCloseTo(2.004, 6);
    expect(fees18?.filledOrders).toBe(4);
    expect((fees18?.perOrderUsd ?? 0) * 4).toBeCloseTo(4.011, 6);
  });

  it("makes net P&L add up to the equity curve", () => {
    const net = books.trades.reduce((sum, t) => sum + (t.netPnlUsd ?? 0), 0);
    expect(net).toBeCloseTo(100251.442 - 100000, 6);
    expect(trade("US.SHAZ").netPnlUsd).toBeCloseTo(345.186, 6);
    expect(trade("US.SHAZ").r).toBeCloseTo(345.186 / 200.93, 6);
  });

  it("leaves the Reporter's own figures as written: 4 closed and a 75% hit rate where the account closed 3 and won 2", () => {
    const report = books.state.reports.get(day18);
    expect(report?.closedTrades).toBe(4);
    expect(report?.hitRate).toBe(0.75);
    const closed = books.trades.filter((t) => t.netPnlUsd !== null);
    expect(closed).toHaveLength(3);
    expect(closed.filter((t) => (t.netPnlUsd ?? 0) > 0)).toHaveLength(2);
  });

  it("confirms fills against Moomoo order lists where one was saved after the fill", () => {
    expect(trade("US.MDLN").entry.broker).toBe("confirmed");
    expect(trade("US.MDLN").exit?.broker).toBe("confirmed");
    expect(trade("US.TTWO").exit?.broker).toBe("confirmed");
    expect(trade("US.SHAZ").entry.broker).toBe("confirmed");
    expect(trade("US.SHAZ").exit?.broker).toBe("unseen");
  });

  it("keeps 17 Nov's setup-check lines in the log and out of every trading figure", () => {
    const testScout = books.journal.entries.filter((e) => e.decision.provenance === "setup-check");
    expect(testScout.length).toBeGreaterThanOrEqual(400);
    expect(books.journal.trading.every((e) => e.decision.provenance === "trading")).toBe(true);
    expect(books.journal.trading.filter((e) => e.decision.action === "SCOUT")).toHaveLength(0);
    expect(books.journal.trading.filter((e) => e.decision.action === "PROPOSE")).toHaveLength(8);
    const analystHalts = books.journal.entries.filter((e) => e.decision.action === "HALT" && e.decision.agent === "analyst" && e.decision.date === day17);
    expect(analystHalts.map((e) => e.decision.provenance)).toEqual(["setup-check", "setup-check"]);
    expect(books.issues.find((i) => i.code === "journal.setup-check")?.count).toBe(testScout.length);
  });

  it("builds one account timeline from journal lines, Watchdog files and the broker", () => {
    const fidelities = new Set(books.account.map((o) => o.fidelity));
    expect(fidelities).toEqual(new Set(["journal", "watchdog-file", "broker"]));
    const sorted = [...books.account].sort((a, b) => a.asOf - b.asOf);
    expect(books.account.map((o) => o.asOf)).toEqual(sorted.map((o) => o.asOf));
    const broker = books.account.filter((o) => o.fidelity === "broker");
    expect(broker.at(-1)?.equity).toBe(100251.442);
  });

  it("merges order sightings by id and drops the setup-check order", () => {
    const ids = books.orders.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("3299903");
    expect(ids).not.toContain("3295723");
  });

  it("splits runs into trading and setup checks once", () => {
    expect(books.runs.runs).toHaveLength(164);
    expect(books.runs.runs.filter((r) => r.provenance === "setup-check")).toHaveLength(9);
    expect(books.runs.trading).toHaveLength(155);
  });

  it("opens empty books from empty evidence without throwing", () => {
    const empty = openBooks(EMPTY_EVIDENCE, config, evening);
    expect(empty.trades).toEqual([]);
    expect(empty.account).toEqual([]);
    expect(empty.focus).toBe(day18);
  });
});
