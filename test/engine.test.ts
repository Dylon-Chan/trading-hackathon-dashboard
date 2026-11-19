import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it } from "vitest";
import { FEATURES, type Dashboard, type FeatureId } from "../src/contract/dashboard";
import type { Instant } from "../src/contract/time";
import { openBooks, type RawEvidence } from "../src/core/books";
import { deriveDashboard } from "../src/core/features";
import { createApp } from "../src/node/app";
import { refreshInterval } from "../src/core/cadence";
import { engineOptionsFromEnv, openEngine } from "../src/node/engine";
import { dataBaseOf, writeSite } from "../src/node/site";
import { Published, PublishRefused } from "../src/portable/publish";
import { Secret } from "../src/portable/secret";
import { fakeQoder, worldFrom, type World } from "./helpers/fake-qoder";
import { at, fixtureEvidence, pinnedConfig } from "./helpers/fixtures";

const config = pinnedConfig();
const evening = at("2026-11-18T22:00:00-05:00");
const ACCOUNT = "5551234";
const TOKEN = "pat-test-abcdef";
const secrets = { token: new Secret(TOKEN), accountId: new Secret(ACCOUNT) };
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "dashboard-engine-"));
  dirs.push(dir);
  return dir;
}

const LEAKY_LINE = JSON.stringify({
  ts_et: "2026-11-18T12:30:00-05:00",
  agent: "trader-executor",
  action: "NOTE",
  symbol: "NONE",
  leg: null,
  reason: `placed on account ${ACCOUNT} with token ${TOKEN}`,
  data: { acc_id: ACCOUNT, other_id: `1${ACCOUNT}`, at_ms: `1795${ACCOUNT}000`, qty: 248 },
});

function leakyEvidence(): RawEvidence {
  const evidence = fixtureEvidence();
  return { ...evidence, memory: [...evidence.memory, { path: "trader/journal/2026-11-18/executor.1230.jsonl", content: LEAKY_LINE }] };
}

function text(published: Published, path: string): string {
  const resource = published.get(path);
  if (resource === null) throw new Error(`no ${path}`);
  return new TextDecoder().decode(resource.body);
}

describe("publish", async () => {
  const { dashboard, decisionPages } = deriveDashboard(openBooks(leakyEvidence(), config, evening));
  const published = await Published.publish(dashboard, decisionPages, secrets);

  it("masks the account id and removes the token in agent text, and leaves numbers and longer digit runs alone", () => {
    const page = text(published, "decisions/2026-11-18.json");
    expect(page).not.toContain(TOKEN);
    expect(page).not.toMatch(new RegExp(`(?<![0-9])${ACCOUNT}(?![0-9])`));
    expect(page).toContain("placed on account ••34 with token [redacted]");
    expect(page).toContain(`1${ACCOUNT}`);
    expect(page).toContain(`1795${ACCOUNT}000`);
    expect(JSON.parse(text(published, "dashboard.json"))).toMatchObject({ account: { label: "Paper ••34", startEquity: 100000 } });
  });

  it("publishes the dashboard and one page per session, each with its own etag", async () => {
    expect(published.paths()).toEqual(["dashboard.json", "decisions/2026-11-17.json", "decisions/2026-11-18.json"]);
    expect(published.get("dashboard.json")?.etag).toMatch(/^"[0-9a-f]{32}"$/);
    expect(published.get("../secret")).toBeNull();
    const again = await Published.publish(dashboard, decisionPages, secrets);
    for (const path of published.paths()) expect(again.get(path)?.etag).toBe(published.get(path)?.etag);
  });

  it("refuses to publish when a secret survives redaction, and names no value", async () => {
    const numeric: Dashboard = { ...dashboard, account: { ...dashboard.account, startEquity: Number(ACCOUNT) } };
    await expect(Published.publish(numeric, [], secrets)).rejects.toThrow(PublishRefused);
    const keyed = { ...dashboard, [TOKEN]: true } as Dashboard;
    await expect(Published.publish(keyed, [], secrets)).rejects.toThrow(/dashboard\.json: the token survived/);
    const refusal: unknown = await Published.publish(numeric, [], secrets).catch((error: unknown) => error);
    expect(String(refusal)).not.toContain(ACCOUNT);
  });

  it("labels the account without digits when no account id is known", async () => {
    expect(JSON.parse(text(await Published.publish(dashboard, [], { token: null, accountId: null }), "dashboard.json"))).toMatchObject({ account: { label: "Paper" } });
  });
});

function mutableWorld(): World & { sessions: unknown[] } {
  const world = worldFrom(fixtureEvidence());
  return { ...world, sessions: [...world.sessions] };
}

describe("engine", () => {
  it("starts empty on a cold cache, fills on refresh, and keeps the last publication when a refresh is refused", async () => {
    const world = mutableWorld();
    const api = fakeQoder(world);
    const logs: string[] = [];
    const engine = await openEngine({
      cacheDir: tempDir(),
      qoder: { pat: new Secret(TOKEN) },
      accountId: new Secret(ACCOUNT),
      config,
      now: () => evening,
      fetch: api.fetch,
      log: (line) => logs.push(line),
    });
    const cold = JSON.parse(text(engine.current(), "dashboard.json")) as Dashboard;
    for (const id of Object.keys(FEATURES) as FeatureId[]) expect(cold.features[id].state).toBe("empty");

    const first = await engine.refresh();
    expect(engine.current()).toBe(first);
    const warm = JSON.parse(text(first, "dashboard.json")) as Dashboard;
    for (const id of Object.keys(FEATURES) as FeatureId[]) expect([id, warm.features[id].state]).toEqual([id, "data"]);

    const [head, ...rest] = world.sessions as Record<string, unknown>[];
    world.sessions = [{ ...head, usage: { total_credits: Number(ACCOUNT) } }, ...rest];
    await expect(engine.refresh()).rejects.toThrow(PublishRefused);
    expect(engine.current()).toBe(first);
    expect(logs.join("\n")).not.toContain(TOKEN);
  });

  it("shares one pass between concurrent refreshes", async () => {
    const api = fakeQoder(mutableWorld());
    const engine = await openEngine({ cacheDir: tempDir(), qoder: { pat: new Secret(TOKEN) }, accountId: null, config, now: () => evening, fetch: api.fetch, log: () => undefined });
    const [a, b] = await Promise.all([engine.refresh(), engine.refresh()]);
    expect(a).toBe(b);
    const firstPages = api.requests.filter((request) => request.url.pathname.endsWith("/sessions") && !request.url.searchParams.has("after_id"));
    expect(firstPages).toHaveLength(1);
  });

  it("serves the current publication with etags and 304s", async () => {
    const engine = await openEngine({ cacheDir: tempDir(), qoder: { pat: new Secret(TOKEN) }, accountId: null, config, now: () => evening, fetch: fakeQoder(mutableWorld()).fetch, log: () => undefined });
    await engine.refresh();
    const app = createApp(engine);
    const response = await app.request("/data/dashboard.json");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    const etag = response.headers.get("etag") ?? "";
    expect(((await response.json()) as Dashboard).schema).toBe(1);
    expect((await app.request("/data/dashboard.json", { headers: { "if-none-match": etag } })).status).toBe(304);
    expect((await app.request("/data/decisions/2026-11-18.json")).status).toBe(200);
    expect((await app.request("/data/decisions/1999-01-01.json")).status).toBe(404);
  });
});

describe("refresh cadence", () => {
  const books = openBooks(fixtureEvidence(), config, evening);
  const next = Math.min(...books.runs.schedules.flatMap((schedule) => schedule.upcomingRunsAt)) as Instant;
  const minutes = (n: number): number => n * 60_000;

  it("refreshes every minute around scheduled runs and every fifteen minutes otherwise", () => {
    expect(refreshInterval(books, (next - minutes(5)) as Instant)).toBe(minutes(1));
    expect(refreshInterval(books, (next + minutes(5)) as Instant)).toBe(minutes(1));
    expect(refreshInterval(books, (next - minutes(12)) as Instant)).toBe(minutes(11));
    expect(refreshInterval(books, (next - minutes(180)) as Instant)).toBe(minutes(15));
  });

  it("refreshes every minute while a source reports an error", () => {
    const failing = openBooks(fixtureEvidence({ sources: [{ source: "memory-store", syncedAt: null, error: "unreachable" }, { source: "sessions", syncedAt: evening, error: null }] }), config, evening);
    expect(refreshInterval(failing, (next - minutes(180)) as Instant)).toBe(minutes(1));
  });

  it("refreshes every minute while a session is running", () => {
    const evidence = fixtureEvidence();
    const [head, ...rest] = evidence.runs.sessions as Record<string, unknown>[];
    const running = openBooks({ ...evidence, runs: { ...evidence.runs, sessions: [{ ...head, status: "running" }, ...rest] } }, config, evening);
    expect(refreshInterval(running, (next - minutes(180)) as Instant)).toBe(minutes(1));
  });
});

describe("options from the environment", () => {
  function tradingRepo(files: Record<string, string>): string {
    const dir = tempDir();
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(join(dir, path, ".."), { recursive: true });
      writeFileSync(join(dir, path), content);
    }
    return dir;
  }

  it("takes the token from this repo's environment, else from the trading repo's .env, and the account id from config/account.json", () => {
    const repo = tradingRepo({ ".env": "QODER_PAT=from-trading-repo\nMOOMOO_VAULT_ID=x\n", "config/account.json": `{"account_id": "${ACCOUNT}"}` });
    const fallback = engineOptionsFromEnv({ TRADING_REPO_DIR: repo, QODER_PAT: "" });
    expect(fallback.qoder?.pat.reveal()).toBe("from-trading-repo");
    expect(fallback.accountId?.reveal()).toBe(ACCOUNT);
    expect(fallback.cacheDir).toBe(resolve(".cache/qoder"));
    expect(engineOptionsFromEnv({ TRADING_REPO_DIR: repo, QODER_PAT: "own" }).qoder?.pat.reveal()).toBe("own");
    expect(JSON.stringify(fallback)).not.toContain("from-trading-repo");
  });

  it("runs from the cache alone when there is no token and no account file", () => {
    const options = engineOptionsFromEnv({ TRADING_REPO_DIR: tradingRepo({}), DASHBOARD_CACHE_DIR: "/tmp/elsewhere" });
    expect(options.qoder).toBeNull();
    expect(options.accountId).toBeNull();
    expect(options.cacheDir).toBe("/tmp/elsewhere");
  });
});

describe("static export", async () => {
  const { dashboard, decisionPages } = deriveDashboard(openBooks(fixtureEvidence(), config, evening));
  const published = await Published.publish(dashboard, decisionPages, secrets);

  function webBuild(bundle: string): string {
    const dir = tempDir();
    mkdirSync(join(dir, "assets"));
    writeFileSync(join(dir, "assets", "index-abc.js"), bundle);
    writeFileSync(
      join(dir, "index.html"),
      '<!doctype html>\n<html>\n  <head>\n    <script type="module" crossorigin src="./assets/index-abc.js"></script>\n    <link rel="stylesheet" crossorigin href="./assets/index.css">\n  </head>\n  <body></body>\n</html>\n',
    );
    return dir;
  }

  it("writes data.js with the dashboard and the pages by date, loads it first, and turns a self-contained bundle into a classic script", async () => {
    const out = join(tempDir(), "site");
    const report = await writeSite(published, webBuild('var a=1;document.title="x";'), out);
    expect(report).toEqual({ resources: 3, opensFromDisk: true });
    const html = readFileSync(join(out, "index.html"), "utf8");
    expect(html.indexOf('<script src="data.js"></script>')).toBeLessThan(html.indexOf('<script defer src="./assets/index-abc.classic.js"></script>'));
    expect(html).not.toContain("crossorigin");
    const window: { __DASHBOARD__?: unknown; __DECISIONS__?: Record<string, unknown> } = {};
    runInNewContext(readFileSync(join(out, "data.js"), "utf8"), { window });
    expect(window.__DASHBOARD__).toEqual(JSON.parse(readFileSync(join(out, "data", "dashboard.json"), "utf8")));
    expect(Object.keys(window.__DECISIONS__ ?? {})).toEqual(["2026-11-17", "2026-11-18"]);
    expect(window.__DECISIONS__?.["2026-11-18"]).toEqual(JSON.parse(readFileSync(join(out, "data", "decisions", "2026-11-18.json"), "utf8")));
    expect(readFileSync(join(out, "data.js"), "utf8")).not.toContain(TOKEN);
  });

  it("points the page at another data base when given one, and still embeds the data for the first paint", async () => {
    const run = (out: string): { __DATA_BASE__?: string; __DASHBOARD__?: unknown } => {
      const window: { __DATA_BASE__?: string; __DASHBOARD__?: unknown } = {};
      runInNewContext(readFileSync(join(out, "data.js"), "utf8"), { window });
      return window;
    };
    const elsewhere = join(tempDir(), "site");
    await writeSite(published, webBuild("var a=1;"), elsewhere, "/api/data/");
    expect(run(elsewhere).__DATA_BASE__).toBe("/api/data/");
    expect(run(elsewhere).__DASHBOARD__).toEqual(JSON.parse(readFileSync(join(elsewhere, "data", "dashboard.json"), "utf8")));
    const beside = join(tempDir(), "site");
    await writeSite(published, webBuild("var a=1;"), beside);
    expect("__DATA_BASE__" in run(beside)).toBe(false);
  });

  it("reads DASHBOARD_DATA_BASE as a path or an http(s) URL that ends in a slash", () => {
    expect(dataBaseOf(undefined)).toBeNull();
    expect(dataBaseOf(" ")).toBeNull();
    expect(dataBaseOf("/api/data")).toBe("/api/data/");
    expect(dataBaseOf("api/data/")).toBe("api/data/");
    expect(dataBaseOf("https://fn.example.com/data")).toBe("https://fn.example.com/data/");
    expect(() => dataBaseOf("javascript:alert(1)")).toThrow(/not an http or https location/);
  });

  it("leaves a bundle with dynamic imports as a module and says it needs a web server", async () => {
    const out = join(tempDir(), "site");
    const report = await writeSite(published, webBuild('const p=import("./chunk.js");'), out);
    expect(report.opensFromDisk).toBe(false);
    expect(readFileSync(join(out, "index.html"), "utf8")).toContain('<script type="module" src="./assets/index-abc.js"></script>');
  });
});
