import type { LivePosition, LiveView } from "../../contract/dashboard";
import { stopsOnFile, type BrokerObservation } from "../broker";
import type { Books } from "../books";

/**
 * Feature 9.
 *   obs = latest broker-fidelity observation (from the newest Watchdog session with a trace)
 *   stops = stopsOnFile(state.plans[obs.date], obs.orders)
 *   distanceToStop = long: (price − stop) / price; short: (stop − price) / price
 *   openOrders = obs.orders in phase "working"
 *   asOf = obs.asOf. Before any Watchdog session is mirrored the view is empty, never a guess from files.
 */
export function deriveLive(books: Books): LiveView {
  const observation = books.account.filter((candidate): candidate is BrokerObservation => candidate.fidelity === "broker").at(-1);
  if (observation === undefined) return { asOf: null, runId: null, equity: null, positions: [], openOrders: [] };
  const stops = stopsOnFile(books.state.plans.get(observation.date) ?? new Map(), observation.orders);
  const positions: LivePosition[] = observation.positions.map((position) => {
    const costPrice = position.costPrice ?? position.price;
    const stop = stops.get(position.ticker) ?? null;
    const long = position.qty > 0;
    return {
      ticker: position.ticker,
      qty: position.qty,
      costPrice,
      price: position.price,
      unrealisedPnlUsd: position.unrealisedPnlUsd ?? (position.price - costPrice) * position.qty,
      weight: Math.abs(position.qty * position.price) / observation.equity,
      stop,
      distanceToStop: stop === null ? null : (long ? position.price - stop.price : stop.price - position.price) / position.price,
      tradeId: books.trades.find((trade) => trade.ticker === position.ticker && trade.exit === null)?.id ?? null,
    };
  });
  return {
    asOf: observation.asOf,
    runId: observation.runId,
    equity: observation.equity,
    positions,
    openOrders: observation.orders.filter((order) => order.status.phase === "working"),
  };
}
