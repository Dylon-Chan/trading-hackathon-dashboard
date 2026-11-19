import type { FunnelView } from "../../contract/dashboard";
import type { Books } from "../books";

/**
 * Feature 2. Per date, from books.journal.trading and books.state:
 *   scouted   records = distinct = watchlist.candidates.length      lostBefore = watchlist.dropped
 *             The journal cannot supply this stage: its only SCOUT lines are 17 Nov setup checks.
 *   proposed  PROPOSE lines                                         lostBefore = Strategist SKIP lines by (reason, leg)
 *             The journal owns skip counts. signals.json agrees (39 and 274) but is a hand-off file.
 *   approved  APPROVE lines                                         lostBefore = REJECT lines by reason
 *   filled    ENTER lines                                           lostBefore = CANCEL lines by reason
 *   exited    books.trades closed on the date                       lostBefore = []
 * distinct = distinct (ticker, leg) at each stage. MDLN on 18 Nov: 6 PROPOSE records, 1 distinct.
 */
export function deriveFunnel(books: Books): FunnelView {
  throw new Error("not implemented");
}
