import type { EquityDay, EquitySample, EquityView } from "../../contract/dashboard";
import type { AccountObservation } from "../broker";
import type { Books } from "../books";
import { dayOpenEquity, groupBy, limitsOn } from "./math";

const FIDELITY_RANK: Readonly<Record<AccountObservation["fidelity"], number>> = { broker: 0, "watchdog-file": 1, journal: 2 };

/**
 * Feature 1.
 *   days: every session up to the focus session with a day-open, a close or an observation
 *     open          = state.dayOpen[date] ?? previous close ?? startEquity
 *     close         = state.closes[date] ?? null
 *     limitsVersion = the limits in force at that date's open
 *     dailyStopLine = open × (1 − dailyLossStop of that version)
 *     killLine      = startEquity × (1 − killSwitchDrawdown of that version)
 *     samples       = books.account on that date, one per minute at the best fidelity
 *   drawdownFromPeak: running peak starts at startEquity and carries across days
 */
export function deriveEquity(books: Books): EquityView {
  const { config, state, focus } = books;
  const startEquity = config.startEquity;
  if (focus === null) return { startEquity, days: [] };
  const closes = new Map(state.closes.map(({ date, equity }) => [date, equity]));
  const byDate = groupBy(books.account, (observation) => observation.date);
  let peak = startEquity;
  const days: EquityDay[] = [];
  for (const date of config.calendar.sessions) {
    if (date > focus) break;
    const observed = byDate.get(date) ?? [];
    const close = closes.get(date) ?? null;
    if (!state.dayOpen.has(date) && close === null && observed.length === 0) continue;
    const open = dayOpenEquity(date, books);
    const version = limitsOn(date, books);
    const samples: EquitySample[] = [];
    for (const minute of groupBy(observed, (observation) => Math.floor(observation.asOf / 60_000)).values()) {
      const best = [...minute].sort((a, b) => FIDELITY_RANK[a.fidelity] - FIDELITY_RANK[b.fidelity] || a.asOf - b.asOf)[0];
      if (best === undefined) continue;
      peak = Math.max(peak, best.equity);
      samples.push({ at: best.asOf, equity: best.equity, drawdownFromPeak: Math.max(0, 1 - best.equity / peak) });
    }
    days.push({
      date,
      open,
      close,
      limitsVersion: version.ref,
      dailyStopLine: open * (1 - version.limits.design.dailyLossStop),
      killLine: startEquity * (1 - version.limits.design.killSwitchDrawdown),
      halfDay: config.calendar.halfDays.includes(date),
      samples,
    });
  }
  return { startEquity, days };
}
