import type { Instant } from "../contract/time";
import type { Books } from "./books";

const MINUTE = 60_000;
const ACTIVE_INTERVAL_MS = MINUTE;
const IDLE_INTERVAL_MS = 15 * MINUTE;
const ACTIVE_WINDOW_MS = 10 * MINUTE;

/**
 * How long a publication stays current: about a minute while trading is on or a source reports an
 * error, fifteen minutes otherwise. "On" comes from what Qoder reports, not from hard-coded market
 * hours: a session is running, or a schedule ran or is due within ten minutes. An idle wait still ends
 * a minute before the next scheduled run. A failed first sync has no schedules to go by, so without
 * the error rule it would wait the full fifteen minutes.
 */
export function refreshInterval(books: Books, now: Instant): number {
  if (books.sources.some((source) => source.error !== null)) return ACTIVE_INTERVAL_MS;
  if (books.runs.runs.some((run) => run.outcome.kind === "running")) return ACTIVE_INTERVAL_MS;
  const upcoming = books.runs.schedules.filter((schedule) => schedule.active).flatMap((schedule) => schedule.upcomingRunsAt);
  if (upcoming.some((at) => Math.abs(at - now) <= ACTIVE_WINDOW_MS)) return ACTIVE_INTERVAL_MS;
  const next = Math.min(...upcoming.filter((at) => at > now));
  if (!Number.isFinite(next)) return IDLE_INTERVAL_MS;
  return Math.min(IDLE_INTERVAL_MS, Math.max(ACTIVE_INTERVAL_MS, next - now - MINUTE));
}
