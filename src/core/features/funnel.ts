import type { FunnelDay, FunnelStage, FunnelView, ReasonCount } from "../../contract/dashboard";
import { sessionDateOf, type SessionDate } from "../../contract/time";
import type { Action, Decision, Leg } from "../../contract/vocabulary";
import type { Books } from "../books";
import type { TradingEntry } from "../journal";

function distinct(items: readonly { readonly ticker: string | null; readonly leg: Leg | null }[]): number {
  return new Set(items.map(({ ticker, leg }) => `${ticker ?? "-"}|${leg ?? "-"}`)).size;
}

function reasons(lines: readonly Decision[]): ReasonCount[] {
  const counts = new Map<string, { reason: string; leg: Leg | null; count: number }>();
  for (const line of lines) {
    const key = `${line.leg ?? "-"}|${line.reason.untrusted}`;
    const entry = counts.get(key) ?? { reason: line.reason.untrusted, leg: line.leg, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || (a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : 0))
    .map(({ reason, leg, count }) => ({ reason: { untrusted: reason }, leg, count }));
}

function stage(stageId: FunnelStage["stage"], lines: readonly Decision[], lostBefore: readonly ReasonCount[]): FunnelStage {
  return { stage: stageId, records: lines.length, distinct: distinct(lines), lostBefore };
}

/**
 * Feature 2. Per date, from books.journal.trading and books.state:
 *   scouted   records = distinct = watchlist.candidates.length      lostBefore = watchlist.dropped
 *             The journal cannot supply this stage: its only SCOUT lines are 17 Nov setup checks.
 *   proposed  PROPOSE lines                                         lostBefore = Strategist SKIP lines by (reason, leg)
 *   approved  APPROVE lines                                         lostBefore = REJECT lines by reason
 *   filled    ENTER lines                                           lostBefore = CANCEL lines by reason
 *   exited    books.trades closed on the date                       lostBefore = []
 * distinct = distinct (ticker, leg) at each stage. MDLN on 18 Nov: 6 PROPOSE records, 1 distinct.
 */
export function deriveFunnel(books: Books): FunnelView {
  const { journal, state, focus } = books;
  const dates = [...new Set<SessionDate>([...journal.dates, ...state.watchlists.keys()])].filter((date) => focus === null || date <= focus).sort();
  const days: FunnelDay[] = dates.map((date) => {
    const lines = journal.trading.filter((entry) => entry.decision.date === date);
    const of = (action: Action, agent?: Decision["agent"]): Decision[] =>
      lines.filter((entry: TradingEntry) => entry.decision.action === action && (agent === undefined || entry.decision.agent === agent)).map((entry) => entry.decision);
    const watchlist = state.watchlists.get(date);
    const scouted = watchlist?.candidates.length ?? 0;
    const exited = books.trades.filter((trade) => trade.exit !== null && sessionDateOf(trade.exit.at, books.config.calendar) === date);
    return {
      date,
      stages: [
        { stage: "scouted", records: scouted, distinct: scouted, lostBefore: watchlist?.dropped ?? [] },
        stage("proposed", of("PROPOSE"), reasons(of("SKIP", "strategist"))),
        stage("approved", of("APPROVE"), reasons(of("REJECT"))),
        stage("filled", of("ENTER"), reasons(of("CANCEL"))),
        { stage: "exited", records: exited.length, distinct: distinct(exited), lostBefore: [] },
      ],
    };
  });
  return { days };
}
