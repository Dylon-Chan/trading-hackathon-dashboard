/**
 * A script a reviewer can rerun. Syncs from Qoder (GET only), builds the dashboard document, then
 * independently re-reads the raw mirrored responses with plain JSON parsing, none of the dashboard's
 * readers, and asserts that
 *   (a) every `equity.csv` close equals the document's close
 *   (b) the latest Watchdog session's raw Moomoo `total_asset` equals `features.live.equity`
 *   (c) every closed trade's entry and exit fill price and quantity equal the Moomoo order list's
 *       `avg_fill_price` and `cum_qty` for its order ids
 *   (d) the sum of session `total_credits` equals `features.credits.total`
 *   (e) the published JSON contains neither the token nor the account id
 * It prints a table of check, expected, actual, pass or fail, and exits non-zero on any failure.
 *
 *   pnpm verify:live
 */

import type { Dashboard, FeatureId, FeatureViews, Panel } from "../src/contract/dashboard";
import type { Instant } from "../src/contract/time";
import { engineOptionsFromEnv, openEngine } from "../src/node/engine";
import { fileStore } from "../src/node/file-store";
import { openMirror } from "../src/portable/mirror";

interface Row {
  readonly check: string;
  readonly expected: string;
  readonly actual: string;
  readonly pass: boolean;
}

const rows: Row[] = [];
const row = (check: string, expected: string, actual: string, pass: boolean): void => {
  rows.push({ check, expected, actual, pass });
};

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const field = (value: unknown, ...path: string[]): unknown => path.reduce<unknown>((at, key) => (isObject(at) ? at[key] : undefined), value);
const sameNumber = (a: unknown, b: unknown): boolean => typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 1e-9;
const show = (value: string | number | null | undefined): string => (value === undefined || value === null ? "missing" : String(value));

function parse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function viewOf<Id extends FeatureId>(doc: Dashboard, id: Id): FeatureViews[Id] | null {
  const panel: Panel<FeatureViews[Id]> = doc.features[id];
  return panel.state === "empty" ? null : panel.view;
}

/** Text of every `agent.mcp_tool_result` whose call was `tool`, with the result's time. */
function toolResults(events: readonly unknown[], tool: string): { at: string; payload: unknown }[] {
  const calls = new Set(events.filter((event) => field(event, "type") === "agent.mcp_tool_use" && field(event, "name") === tool).map((event) => field(event, "id")));
  return events.flatMap((event) => {
    if (field(event, "type") !== "agent.mcp_tool_result" || !calls.has(field(event, "mcp_tool_use_id")) || field(event, "is_error") === true) return [];
    const text = asArray(field(event, "content"))
      .map((part) => field(part, "text"))
      .filter((part): part is string => typeof part === "string")
      .join("");
    return [{ at: String(field(event, "processed_at")), payload: parse(text) }];
  });
}

async function main(): Promise<void> {
  const options = engineOptionsFromEnv(process.env);
  if (options.qoder === null) {
    console.error("verify:live: no QODER_PAT in .env or in the trading repo's .env");
    process.exit(2);
  }
  const engine = await openEngine({ ...options, log: (line) => console.error(line) });
  const published = await engine.refresh();
  const decode = (path: string): string => new TextDecoder().decode(published.get(path)?.body ?? new Uint8Array());
  const doc = JSON.parse(decode("dashboard.json")) as Dashboard;
  const raw = await openMirror({
    store: fileStore(options.cacheDir),
    credentials: null,
    wanted: () => false,
    detailNeeds: () => new Map(),
    executorThreads: () => [],
    now: () => Date.now() as Instant,
  }).read();

  for (const source of doc.sources) {
    row(`sync ${source.source}`, "synced, no error", source.error ?? (source.syncedAt === null ? "never synced" : "synced, no error"), source.error === null && source.syncedAt !== null);
  }

  const equity = viewOf(doc, "equity");
  const csv = raw.memory.find((file) => file.path === "trader/equity.csv")?.content ?? "";
  const closes = csv.split("\n").slice(1).map((line) => line.trim().split(",")).filter((cells) => cells.length === 2);
  if (closes.length === 0) row("(a) equity.csv close", "at least one row", "none", false);
  for (const [date, value] of closes) {
    const close = equity?.days.find((day) => day.date === date)?.close;
    row(`(a) close ${date}`, show(value), show(close), sameNumber(Number(value), close));
  }

  const sessions = raw.runs.sessions;
  const watchdogCash = sessions
    .filter((session) => field(session, "template", "name") === "trader-watchdog" && field(session, "source_type") === "schedule")
    .flatMap((session) => toolResults(raw.runs.events.get(String(field(session, "id"))) ?? [], "sim_trade_cash_info").map((result) => ({ ...result, session: String(field(session, "id")) })))
    .filter((result) => field(result.payload, "data", "total_asset") !== undefined)
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const latestCash = watchdogCash.at(-1);
  const live = viewOf(doc, "live");
  const rawTotal = latestCash === undefined ? undefined : Number(field(latestCash.payload, "data", "total_asset"));
  row(
    `(b) live equity, ${latestCash === undefined ? "no Watchdog cash result" : `${latestCash.session} at ${latestCash.at}`}`,
    show(rawTotal),
    show(live?.equity),
    sameNumber(rawTotal, live?.equity),
  );

  const orders = new Map<string, { avg: number; qty: number }>();
  const addOrders = (payload: unknown): void => {
    for (const order of asArray(field(payload, "data", "orders") ?? field(payload, "orders"))) {
      const id = String(field(order, "order_id"));
      const qty = Number(field(order, "cum_qty"));
      const known = orders.get(id);
      if (known === undefined || qty >= known.qty) orders.set(id, { avg: Number(field(order, "avg_fill_price")), qty });
    }
  };
  for (const events of raw.runs.events.values()) for (const result of toolResults(events, "sim_trade_history_order_list")) addOrders(result.payload);
  for (const byThread of raw.runs.threadEvents.values()) {
    for (const events of byThread.values()) for (const result of toolResults(events, "sim_trade_history_order_list")) addOrders(result.payload);
  }
  for (const file of raw.memory) if (/^trader\/watchdog\/[^/]+\/orders\.json$/.test(file.path)) addOrders(parse(file.content));
  const trades = viewOf(doc, "trades")?.rows.filter((trade) => trade.exit !== null) ?? [];
  if (trades.length === 0) row("(c) closed trades", "at least one", "none", false);
  for (const trade of trades) {
    for (const [leg, fill] of [["entry", trade.entry], ["exit", trade.exit]] as const) {
      if (fill === null) continue;
      const order = fill.orderId === null ? undefined : orders.get(fill.orderId);
      row(
        `(c) ${trade.ticker} ${trade.date} ${leg} order ${fill.orderId ?? "none"}`,
        order === undefined ? "order in a Moomoo list" : `${order.avg} x ${order.qty}`,
        `${fill.price} x ${trade.qty}`,
        order !== undefined && sameNumber(order.avg, fill.price) && sameNumber(order.qty, trade.qty),
      );
    }
  }

  const rawCredits = sessions.reduce<number>((sum, session) => sum + Number(field(session, "usage", "total_credits") ?? 0), 0);
  const credits = viewOf(doc, "credits")?.total;
  row(`(d) credits over ${sessions.length} sessions`, rawCredits.toFixed(4), show(credits === undefined ? undefined : credits.toFixed(4)), typeof credits === "number" && Math.abs(rawCredits - credits) < 1e-6);

  const token = options.qoder.pat.reveal();
  const accountId = options.accountId?.reveal() ?? null;
  const accountPattern = accountId === null ? null : new RegExp(`(?<![0-9])${accountId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![0-9])`);
  const paths = published.paths();
  const withToken = paths.filter((path) => decode(path).includes(token));
  row(`(e) token in ${paths.length} published resources`, "absent", withToken.length === 0 ? "absent" : `present in ${withToken.join(", ")}`, withToken.length === 0);
  const withAccount = accountPattern === null ? paths : paths.filter((path) => accountPattern.test(decode(path)));
  row(
    `(e) account id in ${paths.length} published resources`,
    "absent",
    accountPattern === null ? "account id unknown, masking unverified" : withAccount.length === 0 ? "absent" : `present in ${withAccount.join(", ")}`,
    accountPattern !== null && withAccount.length === 0,
  );

  const headers = ["check", "expected", "actual", "result"] as const;
  const table = rows.map((r) => [r.check, r.expected, r.actual, r.pass ? "pass" : "FAIL"]);
  const widths = headers.map((header, index) => Math.max(header.length, ...table.map((cells) => (cells[index] ?? "").length)));
  const line = (cells: readonly string[]): string => `| ${cells.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join(" | ")} |`;
  console.log(line(headers));
  console.log(`|${widths.map((width) => "-".repeat(width + 2)).join("|")}|`);
  for (const cells of table) console.log(line(cells));
  const failed = rows.filter((r) => !r.pass).length;
  console.log(`\nverify:live: ${rows.length - failed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

await main();
