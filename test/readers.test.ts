import { describe, expect, it } from "vitest";
import type { SessionDate } from "../src/contract/time";
import type { BrokerOrder, OrderId, Ticker } from "../src/contract/vocabulary";
import { readCashInfo, readOrderList, readOrderText, readPositionList, readTicker, stopsOnFile } from "../src/core/broker";
import { limitsInForce } from "../src/core/config";
import { readJournal, type SetupCheckWindow } from "../src/core/journal";
import { detailNeeds, executorThreadIds, readRuns, setupCheckWindows } from "../src/core/runs";
import { classifyStorePath, isMirrored, readStore } from "../src/core/store";
import { at, capturedSession, fixtureEvidence, pinnedConfig } from "./helpers/fixtures";

const config = pinnedConfig();
const context = { calendar: config.calendar, agentNames: config.agentNames, setupChecks: [] as SetupCheckWindow[] };
const day = "2026-11-18" as SessionDate;

function line(fields: Record<string, unknown>): string {
  return JSON.stringify({ ts_et: "2026-11-18T12:00:00-05:00", agent: "trader-strategist", action: "NOTE", symbol: "US.MDLN", leg: "orb", reason: "r", data: {}, ...fields });
}

function journalOf(lines: readonly string[], setupChecks: readonly SetupCheckWindow[] = []) {
  return readJournal([{ path: "trader/journal/2026-11-18/x.1200.jsonl", date: day, content: lines.join("\n") }], { ...context, setupChecks });
}

function codes(issues: readonly { readonly code: string }[]): string[] {
  return issues.map((issue) => issue.code);
}

describe("journal reader", () => {
  it("drops a line that does not parse and keeps the rest", () => {
    const read = journalOf([line({}), "{not json", line({ action: "SKIP" })]);
    expect(read.value.entries).toHaveLength(2);
    expect(codes(read.issues)).toContain("journal.unparseable-line");
  });

  it("maps every agent spelling to one role and drops unknown agents", () => {
    const read = journalOf([line({ agent: "executor" }), line({ agent: "trader-executor" }), line({ agent: "intern" })]);
    expect(read.value.entries.map((e) => e.decision.agent)).toEqual(["executor", "executor"]);
    expect(codes(read.issues).filter((c) => c === "journal.agent-alias")).toHaveLength(1);
    expect(codes(read.issues)).toContain("journal.unknown-agent");
  });

  it("turns placeholder symbols and legs into null and prefixes bare symbols", () => {
    const read = journalOf([line({ symbol: "NONE", leg: "watchdog" }), line({ symbol: "SPY", leg: "-" }), line({ symbol: "ALL", leg: null })]);
    expect(read.value.entries.map((e) => [e.decision.ticker, e.decision.leg])).toEqual([
      [null, null],
      ["US.SPY", null],
      [null, null],
    ]);
    expect(codes(read.issues).filter((c) => c === "journal.placeholder-symbol")).toHaveLength(3);
    expect(codes(read.issues).filter((c) => c === "journal.placeholder-leg")).toHaveLength(2);
  });

  it("classifies setup checks by marker and by a window that ran the line's agent", () => {
    const window: SetupCheckWindow = { from: at("2026-11-18T11:59:00-05:00"), to: at("2026-11-18T12:01:00-05:00"), agents: ["strategist"] };
    const read = journalOf(
      [
        line({ leg: "test-scout", ts_et: "2026-11-18T09:00:00-05:00" }),
        line({ data: { cycle_id: "test-1148" }, ts_et: "2026-11-18T09:01:00-05:00" }),
        line({ data: { scratch: true }, ts_et: "2026-11-18T09:02:00-05:00" }),
        line({ action: "HALT", agent: "trader-analyst", data: { requested_date: "2026-11-19" }, ts_et: "2026-11-18T09:03:00-05:00" }),
        line({ action: "HALT", agent: "trader-analyst", data: { requested_date: "2026-11-18" }, ts_et: "2026-11-18T09:04:00-05:00" }),
        line({}),
        line({ agent: "watchdog" }),
      ],
      [window],
    );
    expect(read.value.entries.map((e) => e.decision.provenance)).toEqual([
      "setup-check",
      "setup-check",
      "setup-check",
      "setup-check",
      "trading",
      "setup-check",
      "trading",
    ]);
    expect(read.value.trading).toHaveLength(2);
  });

  it("reads fills, keeps an ENTER without a fill price out of trades, and marks a repeated close", () => {
    const read = journalOf([
      line({ action: "ENTER", agent: "executor", data: { qty: 10, avg_fill_price: "5.5", stop_price: 5, order_id: 1 } }),
      line({ action: "ENTER", agent: "executor", symbol: "US.TTWO", data: { qty: 10 } }),
      line({ action: "EXIT", agent: "watchdog", ts_et: "2026-11-18T15:51:00-05:00", data: { qty: 10, avg_fill_price: 6, order_id: "9" } }),
      line({ action: "EXIT", agent: "watchdog", ts_et: "2026-11-18T15:52:00-05:00", data: { qty: 10, avg_fill_price: 6, order_id: 9 } }),
    ]);
    const [enter, broken, first, second] = read.value.entries.map((e) => e.decision);
    expect(enter?.action === "ENTER" && enter.fill).toEqual({ orderId: "1", qty: 10, price: 5.5, limitPrice: null, stopPrice: 5, side: null });
    expect(broken?.action === "ENTER" && broken.fill).toBeNull();
    expect(codes(read.issues)).toContain("journal.fill-fields-missing");
    expect(second?.duplicateOf).toBe(first?.id);
    expect(read.value.trading.map((e) => e.decision.action)).toEqual(["ENTER", "ENTER", "EXIT"]);
  });

  it("separates a routine flatten and a loss stop from an agent failure", () => {
    const read = journalOf([
      line({ action: "HALT", agent: "watchdog", data: { halt: "end-of-day flatten" } }),
      line({ action: "HALT", agent: "watchdog", reason: "daily loss stop hit" }),
      line({ action: "KILL_SWITCH", agent: "watchdog" }),
      line({ action: "HALT", agent: "trader-strategist", reason: "opening bar missing" }),
    ]);
    expect(read.value.entries.map((e) => (e.decision.action === "HALT" || e.decision.action === "KILL_SWITCH" ? e.decision.halt : null))).toEqual([
      "routine",
      "risk",
      "risk",
      "failure",
    ]);
  });
});

const ORDER = {
  order_id: "3299903",
  symbol: "MDLN",
  side: 2,
  status: 4,
  qty: "248",
  cum_qty: "248",
  price: "38.94",
  avg_fill_price: "39.02",
  create_time: "1795035086000000",
  text: "wd-2026-11-18-US.MDLN-1551",
};

describe("broker reader", () => {
  it("reads the same orders out of all five envelopes and flags every one that is not Moomoo's own", () => {
    const envelopes = [
      { ret_code: 0, ret_msg: "success", data: { orders: [ORDER] }, pagination: { has_more: false } },
      { ret_code: 0, ret_msg: "success", data: { orders: [ORDER] } },
      { data: { orders: [ORDER] } },
      { orders: [ORDER], pagination: {} },
      { orders: [ORDER] },
    ];
    const reads = envelopes.map((envelope) => readOrderList(envelope, "x"));
    for (const read of reads) expect(read.value).toEqual(reads[0]?.value);
    expect(reads.map((read) => codes(read.issues).includes("broker.order-envelope-variant"))).toEqual([false, true, true, true, true]);
    const order = reads[0]?.value[0];
    expect(order).toMatchObject({ id: "3299903", ticker: "US.MDLN", side: "sell", qty: 248, filledQty: 248, avgFillPrice: 39.02, status: { code: 4, phase: "filled" } });
    expect(order?.tag).toEqual({ kind: "watchdog-close", date: "2026-11-18", ticker: "US.MDLN" });
    expect(codes(reads[0]?.issues ?? [])).toContain("broker.unprefixed-symbol");
  });

  it("returns nothing for an error payload and keeps unknown status codes as working", () => {
    expect(readOrderList({ ret_code: -1, data: { orders: [ORDER] } }, "x").value).toEqual([]);
    const read = readOrderList({ orders: [{ ...ORDER, status: 11, cum_qty: "0" }] }, "x");
    expect(read.value[0]?.status).toEqual({ code: 11, phase: "working" });
    expect(read.value[0]?.avgFillPrice).toBeNull();
    expect(codes(read.issues)).toContain("broker.unknown-order-status");
  });

  it("parses the order text grammar", () => {
    expect(readOrderText("2026-11-18T12:00-US.MDLN-orb stop=37.83 vwap=1")).toEqual({
      kind: "entry",
      cycleId: "2026-11-18T12:00",
      ticker: "US.MDLN",
      leg: "orb",
      stopPrice: 37.83,
      vwapExit: true,
    });
    expect(readOrderText("wd-2026-11-18-US.TTWO-1436")).toEqual({ kind: "watchdog-close", date: "2026-11-18", ticker: "US.TTWO" });
    expect(readOrderText("setup test - cancel immediately")).toEqual({ kind: "setup-check" });
    expect(readOrderText("anything else")).toEqual({ kind: "untagged" });
    expect(readOrderText(null)).toEqual({ kind: "untagged" });
  });

  it("normalises tickers", () => {
    expect(["TTWO", "US.TTWO", "NONE", "ALL", "ACCOUNT", "-", "none", "", 7].map(readTicker)).toEqual([
      "US.TTWO",
      "US.TTWO",
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it("reads cash and positions from Moomoo's string numbers and drops closed positions", () => {
    expect(readCashInfo({ ret_code: 0, data: { total_asset: "100251.442", balance: "100251.442", long_mv: "0", short_mv: "0" } }, "x").value).toEqual({
      equity: 100251.442,
      cash: 100251.442,
      longMv: 0,
      shortMv: 0,
    });
    const positions = readPositionList(
      { data: { positions: [{ symbol: "TTWO", qty: "0", cur_price: "217.55" }, { symbol: "TTWO", qty: "41", cur_price: "218", cost_price: "221.13", profit: "-128.33" }] } },
      "x",
    );
    expect(positions.value).toEqual([{ ticker: "US.TTWO", qty: 41, price: 218, costPrice: 221.13, unrealisedPnlUsd: -128.33 }]);
  });

  it("takes the plan's stop over the order text's", () => {
    const entry = readOrderList({ orders: [{ ...ORDER, side: 1, text: "2026-11-18T12:00-US.MDLN-orb stop=37.83 vwap=1" }, { ...ORDER, order_id: "2", symbol: "TTWO", side: 1, text: "2026-11-18T11:00-US.TTWO-orb stop=215.39 vwap=1" }] }, "x").value;
    const plan = new Map([["US.MDLN" as Ticker, { stopPrice: 38, vwapExit: true }]]);
    expect(Object.fromEntries(stopsOnFile(plan, entry as BrokerOrder[]))).toEqual({
      "US.MDLN": { price: 38, source: "plan" },
      "US.TTWO": { price: 215.39, source: "order-text" },
    });
  });
});

describe("store reader", () => {
  it("states the path grammar once", () => {
    expect(classifyStorePath("trader/journal/2026-11-18/executor.1200.jsonl")).toEqual({ kind: "journal", date: "2026-11-18", part: "12:00" });
    expect(classifyStorePath("trader/journal/2026-11-17/trader-executor.jsonl")).toEqual({ kind: "journal", date: "2026-11-17", part: null });
    expect(classifyStorePath("trader/watchdog/2026-11-18T1550/orders.json")).toEqual({ kind: "watchdog-check", date: "2026-11-18", clock: "15:50", file: "orders" });
    expect(classifyStorePath("trader/cycles/2026-11-18T12:00/signals.json")).toEqual({ kind: "cycle-signals", cycleId: "2026-11-18T12:00" });
    const skipped = [
      "trader/cycles/2026-11-18.static.json",
      "trader/cycles/2026-11-18T10:30/bars_1.json",
      "trader/cycles/2026-11-18T10:30/history_vol_US.AMD.json",
      "trader/cycles/2026-11-18T11:00/market_extra.json",
      "trader/watchlist/2026-11-18.notes.json",
      "trader/watchlist/snapshots.json",
      "trader/reports/2026-11-18.md",
      "trader/cycles/2026-11-18T11:00/account_verify.json",
      "elsewhere/equity.csv",
    ];
    expect(skipped.filter(isMirrored)).toEqual([]);
    expect(isMirrored("trader/equity.csv")).toBe(true);
  });

  it("drops a file it cannot read and loads the rest", () => {
    const read = readStore(
      [
        { path: "trader/equity.csv", content: "date,equity\n2026-11-17,100345.186\n" },
        { path: "trader/kill_switch.json", content: "{" },
        { path: "trader/day/2026-11-18.json", content: '{"day_start_equity": 100345.186}' },
        { path: "trader/mystery.bin", content: "?" },
      ],
      context,
    );
    expect(read.value.state.closes).toEqual([{ date: "2026-11-17", equity: 100345.186 }]);
    expect(read.value.state.killSwitch).toBeNull();
    expect(read.value.state.dayOpen.get(day)).toBe(100345.186);
    expect(codes(read.issues)).toEqual(["store.unreadable-file", "store.unknown-path"]);
  });
});

describe("runs reader", () => {
  const evidence = fixtureEvidence();
  const needs = detailNeeds(evidence.runs.sessions, config);
  const entry = capturedSession("entry_with_executor");
  const watchdogLast = capturedSession("wd_last");

  it("asks for events of entry runs, the day's last Watchdog run and terminated runs, and threads of every run", () => {
    expect(needs.size).toBe(164);
    expect([...needs.values()].every((need) => need.threads)).toBe(true);
    expect(needs.get(entry.id)).toEqual({ threads: true, events: true, threadEvents: true, settled: true });
    expect(needs.get(watchdogLast.id)?.events).toBe(true);
    const watchdogEvents = [...needs.entries()].filter(([, need]) => need.events && !need.threadEvents).length;
    expect(watchdogEvents).toBeLessThan(40);
  });

  it("finds the Executor thread by name", () => {
    expect(executorThreadIds(entry.threads, config)).toEqual(["sthr_00vvxm91og000st5vvv0"]);
    expect(executorThreadIds({ data: entry.threads }, config)).toEqual(["sthr_00vvxm91og000st5vvv0"]);
  });

  it("never stretches a setup-check window over duration_seconds", () => {
    const windows = setupCheckWindows(evidence.runs, config);
    expect(windows).toHaveLength(9);
    for (const window of windows) expect(window.to - window.from).toBeLessThan(15 * 60_000);
  });

  it("reads kinds, outcomes and milestones", () => {
    const journal = readStore(evidence.memory, context).value.journal;
    const book = readRuns(evidence.runs, { config, journal }).value;
    const run = book.runs.find((candidate) => candidate.id === entry.id);
    expect(run).toMatchObject({ kind: "entries", template: "orchestrator", schedule: "trader-entries-12", cycleId: "2026-11-18T12:00", outcome: { kind: "ok" } });
    expect(run?.agents.map((agent) => agent.agent)).toEqual(["orchestrator", "strategist", "risk-manager", "executor"]);
    expect(book.traces.get(run?.id ?? ("" as never))?.reached.map((t) => (t === null ? null : new Date(t).toISOString()))).toEqual([
      "2026-11-18T17:00:00.701Z",
      "2026-11-18T17:00:25.298Z",
      "2026-11-18T17:01:53.824Z",
      "2026-11-18T17:02:16.865Z",
      "2026-11-18T17:03:29.529Z",
      "2026-11-18T17:03:37.954Z",
      "2026-11-18T17:04:52.530Z",
    ]);
    expect(book.runs.find((candidate) => candidate.id === capturedSession("terminated").id)?.outcome.kind).toBe("terminated");
    const account = book.traces.get(watchdogLast.id as never)?.account;
    expect(account?.equity).toBe(100251.442);
    expect(account?.orders.map((order) => order.id)).toEqual(["3299285", "3299525", "3299769", "3299903"] as OrderId[]);
  });

  it("drops a session it cannot read", () => {
    const read = readRuns({ ...evidence.runs, sessions: [{ id: "x" }] }, { config, journal: readStore([], context).value.journal });
    expect(read.value.runs).toEqual([]);
    expect(codes(read.issues)).toEqual(["runs.unreadable-session"]);
  });
});

describe("trading config", () => {
  it("judges a day by the limits committed before it", () => {
    expect(limitsInForce(config, at("2026-11-18T09:30:00-05:00")).ref.commit).toBe("50726f53eec12a8c70db6516928f2fe3b556089a");
    expect(limitsInForce(config, at("2026-11-19T09:30:00-05:00")).ref.commit).toBe("956e0bffb1cd75a0a35a6c4e4643e72f5f4b4b1e");
    expect(limitsInForce(config, at("2020-01-01T00:00:00Z")).ref.commit).toBe("50726f53eec12a8c70db6516928f2fe3b556089a");
  });
});
