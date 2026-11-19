import type { HaltRow, Heartbeat, RiskView } from "../../contract/dashboard";
import type { Instant } from "../../contract/time";
import type { Run, RunId } from "../../contract/vocabulary";
import type { Books } from "../books";
import type { Schedule } from "../runs";
import { accountDate, dayOpenEquity, limitsOn, observationsOn } from "./math";

function runOf(books: Books, at: Instant, agent: HaltRow["agent"]): RunId | null {
  const matches = books.runs.trading.filter(
    (run) =>
      run.startedAt <= at &&
      at <= (run.endedAt ?? Number.POSITIVE_INFINITY) &&
      (run.template === agent || run.agents.some((thread) => thread.agent === agent)),
  );
  return matches.at(-1)?.id ?? null;
}

function heartbeatOf(books: Books): Heartbeat {
  const beatOf = (run: Run): Instant => run.endedAt ?? run.startedAt;
  const last = books.runs.trading
    .filter((run) => run.template === "watchdog")
    .reduce<Run | null>((latest, run) => (latest === null || beatOf(run) > beatOf(latest) ? run : latest), null);
  const schedules = books.runs.schedules.filter((schedule) => schedule.template === "watchdog" && schedule.active);
  let next: { at: Instant; schedule: Schedule } | null = null;
  for (const schedule of schedules) {
    for (const at of schedule.upcomingRunsAt) if (next === null || at < next.at) next = { at, schedule };
  }
  const fallbackGrace = Math.max(0, ...schedules.map((schedule) => schedule.timeoutSeconds));
  return {
    lastRunId: last?.id ?? null,
    lastBeatAt: last === null ? null : beatOf(last),
    lastOutcome: last?.outcome.kind ?? null,
    nextDueAt: next?.at ?? null,
    graceSeconds: next?.schedule.timeoutSeconds ?? fallbackGrace,
    observedAt: books.sources.find((source) => source.source === "sessions")?.syncedAt ?? null,
  };
}

/**
 * Feature 5.
 *   limitsVersion = the limits in force at `accountDate`'s open; stopAt and killAt come from it
 *   killSwitch = state.killSwitch
 *   day        = latest observation on `accountDate` vs that day's open, so before the open it is the last session, dated
 *   drawdown   = fromStart on latest equity; fromPeak against the highest equity ever observed
 *   halts      = trading HALT and KILL_SWITCH lines, newest first, runId = the run whose window and agents contain the line
 *   heartbeat  = the trading Watchdog run that ended last, against the earliest upcoming Watchdog schedule run
 */
export function deriveRisk(books: Books): RiskView {
  const { config, state } = books;
  const date = accountDate(books);
  const version = limitsOn(date, books);
  const { design } = version.limits;

  const today = observationsOn(date, books).at(-1);
  const open = dayOpenEquity(date, books);
  const latestEquity = books.account.at(-1)?.equity ?? state.closes.at(-1)?.equity ?? config.startEquity;
  const peak = Math.max(config.startEquity, ...books.account.map((observation) => observation.equity), ...state.closes.map((close) => close.equity));

  const halts: HaltRow[] = [];
  for (const { decision } of books.journal.trading) {
    if (decision.action !== "HALT" && decision.action !== "KILL_SWITCH") continue;
    halts.push({
      decisionId: decision.id,
      kind: decision.halt,
      at: decision.at,
      date: decision.date,
      agent: decision.agent,
      reason: decision.reason,
      cycleId: decision.cycleId,
      runId: runOf(books, decision.at, decision.agent),
    });
  }
  halts.reverse();

  return {
    limitsVersion: version.ref,
    killSwitch: state.killSwitch,
    day:
      today === undefined
        ? null
        : {
            date,
            open,
            equity: today.equity,
            asOf: today.asOf,
            pnl: today.equity - open,
            pnlRatio: (today.equity - open) / open,
            stopAt: design.dailyLossStop,
          },
    drawdown: {
      fromStart: Math.max(0, 1 - latestEquity / config.startEquity),
      killAt: design.killSwitchDrawdown,
      fromPeak: Math.max(0, 1 - latestEquity / peak),
    },
    halts,
    heartbeat: heartbeatOf(books),
  };
}
