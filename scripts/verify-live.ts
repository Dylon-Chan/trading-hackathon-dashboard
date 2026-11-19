/**
 * A script a reviewer can rerun. Syncs from Qoder, builds the dashboard document, then independently
 * re-reads raw sources and asserts that
 *   (a) every `equity.csv` close equals the document's close
 *   (b) the latest Watchdog session's raw Moomoo `total_asset` equals `features.live.equity`
 *   (c) every closed trade's entry and exit fill price and quantity equal the Moomoo order list's
 *       `avg_fill_price` and `cum_qty` for its order ids
 *   (d) the sum of session `total_credits` equals `features.credits.total`
 *   (e) the published JSON contains neither the token nor the account id
 * It prints a table of check, expected, actual, pass or fail, and exits non-zero on any failure.
 */

throw new Error("not implemented");
