import type { LiveView } from "../../contract/dashboard";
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
  throw new Error("not implemented");
}
