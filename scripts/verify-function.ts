/**
 * A script a reviewer can rerun. Loads the built `dist/function/live.mjs`, not the sources, gives it the
 * real token and a fresh `memoryStore()`, and calls it the way a host would. It checks that
 *   (a) a cold store answers 200 after a few calls, and no call runs past the budget by more than 5 s
 *   (b) a warm call sends nothing to Qoder, and a matching If-None-Match gets 304
 *   (c) the function's dashboard agrees with the Node engine's on every panel, apart from
 *       `generatedAt` and sync times. The engine starts from an empty cache too: the mirror keeps the
 *       event log of each Watchdog run it saw as the latest, so a cache that has run all day holds
 *       logs a cold sync never fetches. Both then refresh at once, on one frozen clock moved past any
 *       refresh interval, and try again a few times if Qoder changed between the two syncs.
 *   (d) no response byte holds the token or the account id
 *   (e) every request to Qoder was a GET with no body
 * It prints one table of calls and one of checks, and exits non-zero on any failure. The token comes
 * from the same place the server reads it and is never printed.
 *
 *   pnpm verify:function [--budget-ms <ms>]
 */

import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { FEATURES, type Dashboard, type FeatureId } from "../src/contract/dashboard";
import type { Instant } from "../src/contract/time";
import { engineOptionsFromEnv, openEngine } from "../src/node/engine";
import type * as Live from "../src/portable/live";

const BUNDLE = resolve("dist/function/live.mjs");
const SLACK_MS = 5_000;
const MAX_COLD_CALLS = 40;
const COMPARE_ATTEMPTS = 4;
const PAST_ANY_CADENCE_MS = 16 * 60_000;
const URL_BASE = "https://function.invalid/api/data/";

const flag = process.argv.indexOf("--budget-ms");
const budgetMs = flag === -1 ? 20_000 : Number(process.argv[flag + 1]);
if (!(budgetMs > 0)) {
  console.error("verify:function: --budget-ms takes a positive number of milliseconds");
  process.exit(2);
}
if (!existsSync(BUNDLE)) {
  console.error("verify:function: dist/function/live.mjs is missing. Run pnpm build:function.");
  process.exit(2);
}
const options = engineOptionsFromEnv(process.env);
if (options.qoder === null) {
  console.error("verify:function: no QODER_PAT in .env or in the trading repo's .env");
  process.exit(2);
}
const token = options.qoder.pat.reveal();
const accountId = options.accountId?.reveal() ?? null;

const live = (await import(pathToFileURL(BUNDLE).href)) as typeof Live;

const upstream: { readonly method: string; readonly hasBody: boolean }[] = [];
const recordingFetch: typeof fetch = (input, init) => {
  upstream.push({ method: init?.method ?? (input instanceof Request ? input.method : "GET"), hasBody: init?.body !== undefined && init.body !== null });
  return fetch(input, init);
};

const io = { reads: 0, writes: 0, largestWrite: 0 };
const memory = live.memoryStore();
const store: Live.CacheStore = {
  read: (key) => {
    io.reads += 1;
    return memory.read(key);
  },
  write: (key, value) => {
    io.writes += 1;
    io.largestWrite = Math.max(io.largestWrite, value.length);
    return memory.write(key, value);
  },
  remove: (key) => memory.remove(key),
  list: (prefix) => memory.list(prefix),
  lease: (name, ttlMs) => memory.lease(name, ttlMs),
};

let offset = 0;
let frozen: number | null = null;
const clock = (): Instant => (frozen ?? Date.now() + offset) as Instant;
const handler = live.createLiveHandler({ pat: token, accountId, store, budgetMs, fetch: recordingFetch, now: clock });

interface Call {
  readonly label: string;
  readonly status: number;
  readonly ms: number;
  readonly gets: number;
  readonly reads: number;
  readonly writes: number;
  readonly largestWrite: number;
  readonly body: string;
  readonly etag: string | null;
}
const calls: Call[] = [];
const responseBytes: string[] = [];

async function call(label: string, path: string, headers: Record<string, string> = {}): Promise<Call> {
  const before = { gets: upstream.length, reads: io.reads, writes: io.writes };
  io.largestWrite = 0;
  const started = performance.now();
  const response = await handler(new Request(URL_BASE + path, { headers }));
  const body = await response.text();
  const ms = Math.round(performance.now() - started);
  responseBytes.push(JSON.stringify([...response.headers]), body);
  const done: Call = {
    label,
    status: response.status,
    ms,
    gets: upstream.length - before.gets,
    reads: io.reads - before.reads,
    writes: io.writes - before.writes,
    largestWrite: io.largestWrite,
    body,
    etag: response.headers.get("etag"),
  };
  calls.push(done);
  return done;
}

interface Row {
  readonly check: string;
  readonly expected: string;
  readonly actual: string;
  readonly pass: boolean;
}
const rows: Row[] = [];
const diagnostics: string[] = [];
const row = (check: string, expected: string, actual: string, pass: boolean): void => {
  rows.push({ check, expected, actual, pass });
};

function table(headers: readonly string[], cells: readonly (readonly string[])[]): void {
  const widths = headers.map((header, index) => Math.max(header.length, ...cells.map((line) => (line[index] ?? "").length)));
  const line = (values: readonly string[]): string => `| ${values.map((value, index) => value.padEnd(widths[index] ?? 0)).join(" | ")} |`;
  console.log(line(headers));
  console.log(`|${widths.map((width) => "-".repeat(width + 2)).join("|")}|`);
  for (const values of cells) console.log(line(values));
}

/** Up to `limit` leaf paths where two published documents differ, with both values. */
function differences(a: unknown, b: unknown, path: string, found: string[] = [], limit = 6): string[] {
  if (found.length >= limit || isDeepStrictEqual(a, b)) return found;
  if (typeof a === "object" && a !== null && typeof b === "object" && b !== null) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) differences((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], `${path}.${key}`, found, limit);
    return found;
  }
  found.push(`${path}: function ${JSON.stringify(a) ?? "missing"}, engine ${JSON.stringify(b) ?? "missing"}`);
  return found;
}

/** The document without the fields that differ between two syncs a few seconds apart. */
function comparable(document: Dashboard): unknown {
  const { generatedAt: _generatedAt, sources, features: _features, ...rest } = document;
  return { ...rest, sources: sources.map(({ source, error }) => ({ source, error })) };
}

let cold: Call | undefined;
for (let index = 1; index <= MAX_COLD_CALLS && cold?.status !== 200; index += 1) {
  cold = await call(`cold ${index}`, "dashboard.json");
  if (cold.status !== 200 && cold.status !== 503) break;
}
const coldCalls = calls.filter((entry) => entry.label.startsWith("cold"));
row("(a) cold store answers 200", "200", `${cold?.status ?? "none"} after ${coldCalls.length} call(s), ${coldCalls.reduce((sum, entry) => sum + entry.gets, 0)} GETs`, cold?.status === 200);
const slowest = Math.max(...coldCalls.map((entry) => entry.ms));
row(`(a) slowest cold call, budget ${budgetMs} ms`, `<= ${budgetMs + SLACK_MS} ms`, `${slowest} ms`, slowest <= budgetMs + SLACK_MS);

if (cold?.status === 200) {
  const warm = await call("warm", "dashboard.json");
  row("(b) warm call", "200, 0 GETs", `${warm.status}, ${warm.gets} GETs`, warm.status === 200 && warm.gets === 0);
  const unchanged = await call("If-None-Match", "dashboard.json", { "if-none-match": warm.etag ?? "" });
  row("(b) matching If-None-Match", "304, 0 GETs", `${unchanged.status}, ${unchanged.gets} GETs`, unchanged.status === 304 && unchanged.gets === 0);
  const focus = (JSON.parse(warm.body) as Dashboard).focus;
  if (focus !== null) {
    const page = await call("decision page", `decisions/${focus}.json`);
    row(`(b) decisions/${focus}.json`, "200", String(page.status), page.status === 200);
  }

  const engineCache = mkdtempSync(join(tmpdir(), "verify-function-"));
  try {
    const engine = await openEngine({ ...options, cacheDir: engineCache, now: clock, log: () => undefined });
    await engine.refresh();
    let functionDoc = JSON.parse(warm.body) as Dashboard;
    let engineDoc: Dashboard | null = null;
    let attempts = 0;
    while (attempts < COMPARE_ATTEMPTS) {
      attempts += 1;
      offset += PAST_ANY_CADENCE_MS;
      frozen = Date.now() + offset;
      const [refreshed] = await Promise.all([call(`compare ${attempts}`, "dashboard.json"), engine.refresh()]);
      functionDoc = JSON.parse(refreshed.body) as Dashboard;
      engineDoc = JSON.parse(new TextDecoder().decode(engine.current().get("dashboard.json")?.body)) as Dashboard;
      if (isDeepStrictEqual(functionDoc.features, engineDoc.features) && isDeepStrictEqual(comparable(functionDoc), comparable(engineDoc))) break;
    }
    const tried = `${attempts} attempt(s)`;
    for (const id of Object.keys(FEATURES) as FeatureId[]) {
      const same = isDeepStrictEqual(functionDoc.features[id], engineDoc?.features[id]);
      row(`(c) panel ${id}`, "same as the engine", same ? `same, ${functionDoc.features[id].state}` : `differs after ${tried}`, same);
      if (!same) diagnostics.push(...differences(functionDoc.features[id], engineDoc?.features[id], id));
    }
    const rest = engineDoc !== null && isDeepStrictEqual(comparable(functionDoc), comparable(engineDoc));
    row("(c) rest of the document", "same as the engine", rest ? `same, ${tried}` : `differs after ${tried}`, rest);
  } finally {
    rmSync(engineCache, { recursive: true, force: true });
  }
}

const everything = responseBytes.join("\n");
row(`(d) token in ${calls.length} responses`, "absent", everything.includes(token) ? "present" : "absent", !everything.includes(token));
const accountPattern = accountId === null ? null : new RegExp(`(?<![0-9])${accountId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![0-9])`);
row(
  `(d) account id in ${calls.length} responses`,
  "absent",
  accountPattern === null ? "account id unknown, masking unverified" : accountPattern.test(everything) ? "present" : "absent",
  accountPattern !== null && !accountPattern.test(everything),
);
const methods = [...new Set(upstream.map((request) => request.method))];
row(`(e) methods sent to Qoder in ${upstream.length} requests`, "GET, no body", `${methods.join(", ")}${upstream.some((request) => request.hasBody) ? ", with a body" : ""}`, methods.length === 1 && methods[0] === "GET" && !upstream.some((request) => request.hasBody));

const kib = (bytes: number): string => (bytes === 0 ? "" : `${(bytes / 1024).toFixed(0)} KiB`);
table(
  ["call", "status", "ms", "GETs", "store reads", "store writes", "largest write"],
  calls.map((entry) => [entry.label, String(entry.status), String(entry.ms), String(entry.gets), String(entry.reads), String(entry.writes), kib(entry.largestWrite)]),
);
console.log("");
table(
  ["check", "expected", "actual", "result"],
  rows.map((entry) => [entry.check, entry.expected, entry.actual, entry.pass ? "pass" : "FAIL"]),
);
if (diagnostics.length > 0) console.log(`\nwhere the documents differ:\n${diagnostics.join("\n")}`);
const keys = await memory.list("");
const bytes = (await Promise.all(keys.map((key) => memory.read(key)))).reduce((sum, value) => sum + (value?.length ?? 0), 0);
const failed = rows.filter((entry) => !entry.pass).length;
console.log(`\nstore after the run: ${keys.length} keys, ${(bytes / 1024 / 1024).toFixed(1)} MiB of text`);
console.log(`verify:function: ${rows.length - failed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
