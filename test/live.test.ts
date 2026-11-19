import { describe, expect, it } from "vitest";
import { FEATURES, type Dashboard, type FeatureId } from "../src/contract/dashboard";
import { createLiveHandler, memoryStore, type CacheStore, type LiveHandlerOptions } from "../src/portable/live";
import { fakeQoder, worldFrom, type FakeQoder, type World } from "./helpers/fake-qoder";
import { at, fixtureEvidence } from "./helpers/fixtures";

const TOKEN = "pat-live-0123456789";
const ACCOUNT = "5551234";
const evening = at("2026-11-18T22:00:00-05:00");
const MINUTE = 60_000;

function mutableWorld(): World & { sessions: unknown[] } {
  const world = worldFrom(fixtureEvidence());
  return { ...world, sessions: [...world.sessions] };
}

function handlerOf(api: FakeQoder, store: CacheStore, extra: Partial<LiveHandlerOptions> = {}): (request: Request) => Promise<Response> {
  return createLiveHandler({ pat: TOKEN, accountId: ACCOUNT, store, fetch: api.fetch, budgetMs: 10_000, now: () => evening, ...extra });
}

const get = (path: string, headers: Record<string, string> = {}): Request => new Request(`https://site.example${path}`, { headers });
const firstSessionPages = (api: FakeQoder): number => api.requests.filter((request) => request.url.pathname.endsWith("/sessions") && !request.url.searchParams.has("after_id")).length;

/** Every operation, the lease's release included, waits `delayMs` first, as a database would. */
function slowStore(store: CacheStore, delayMs: number): CacheStore {
  const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, delayMs));
  return {
    read: async (key) => (await pause(), store.read(key)),
    write: async (key, value) => (await pause(), store.write(key, value)),
    remove: async (key) => (await pause(), store.remove(key)),
    list: async (prefix) => (await pause(), store.list(prefix)),
    lease: async (name, ttlMs) => {
      await pause();
      const lease = await store.lease(name, ttlMs);
      return lease === null ? null : { release: async () => (await pause(), lease.release()) };
    },
  };
}

async function bytesOf(response: Response): Promise<string> {
  return `${JSON.stringify([...response.headers])}\n${await response.text()}`;
}

describe("live handler", () => {
  it("answers 503 while a cold cache syncs under a small budget, keeps every call near the budget, and converges", async () => {
    const api = fakeQoder(mutableWorld());
    const handler = handlerOf(api, memoryStore(), { budgetMs: 25 });
    const calls: { status: number; ms: number; retryAfter: string | null; body: unknown }[] = [];
    while (calls.at(-1)?.status !== 200 && calls.length < 200) {
      const started = Date.now();
      const response = await handler(get("/api/data/dashboard.json"));
      calls.push({ status: response.status, ms: Date.now() - started, retryAfter: response.headers.get("retry-after"), body: await response.json() });
    }
    expect(calls.length).toBeGreaterThan(2);
    expect(calls.slice(0, -1).map((call) => [call.status, call.retryAfter, call.body])).toEqual(calls.slice(0, -1).map(() => [503, "5", { error: "syncing" }]));
    expect(Math.max(...calls.map((call) => call.ms))).toBeLessThan(25 + 1_000);
    const dashboard = calls.at(-1)?.body as Dashboard;
    for (const id of Object.keys(FEATURES) as FeatureId[]) expect([id, dashboard.features[id].state]).toEqual([id, "data"]);
    expect(dashboard.account.label).toBe("Paper ••34");
  });

  it("ends each call over a slow store within the budget and a few store operations, and converges", { timeout: 30_000 }, async () => {
    const delayMs = 5;
    const budgetMs = 200;
    const handler = handlerOf(fakeQoder(mutableWorld()), slowStore(memoryStore(), delayMs), { budgetMs });
    const calls: { status: number; ms: number }[] = [];
    while (calls.at(-1)?.status !== 200 && calls.length < 100) {
      const started = Date.now();
      const response = await handler(get("/dashboard.json"));
      calls.push({ status: response.status, ms: Date.now() - started });
    }
    expect(calls.at(-1)?.status).toBe(200);
    expect(calls.length).toBeGreaterThan(1);
    expect(Math.max(...calls.map((call) => call.ms))).toBeLessThan(budgetMs + 8 * delayMs + 100);
  });

  it("lets one of two instances over one store sync while the other answers 503, then serves both from the store", async () => {
    const api = fakeQoder(mutableWorld());
    const store = memoryStore();
    const [a, b] = [handlerOf(api, store), handlerOf(api, store)];
    const statuses = (await Promise.all([a(get("/dashboard.json")), b(get("/dashboard.json"))])).map((response) => response.status).sort();
    expect(statuses).toEqual([200, 503]);
    expect(firstSessionPages(api)).toBe(1);
    const before = api.requests.length;
    expect((await b(get("/dashboard.json"))).status).toBe(200);
    expect(api.requests.length).toBe(before);
  });

  it("shares one refresh between concurrent requests to one instance", async () => {
    const api = fakeQoder(mutableWorld());
    const handler = handlerOf(api, memoryStore());
    const responses = await Promise.all([handler(get("/dashboard.json")), handler(get("/dashboard.json")), handler(get("/decisions/2026-11-18.json"))]);
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
    expect(firstSessionPages(api)).toBe(1);
  });

  it("serves a fresh publication without calling Qoder, and refreshes once it is due", async () => {
    const api = fakeQoder(mutableWorld());
    let clock: number = evening;
    const handler = handlerOf(api, memoryStore(), { now: () => clock });
    const first = await handler(get("/dashboard.json"));
    const firstTag = first.headers.get("etag");
    const synced = api.requests.length;

    clock += MINUTE / 2;
    const fresh = await handler(get("/dashboard.json"));
    expect([fresh.status, fresh.headers.get("etag"), api.requests.length]).toEqual([200, firstTag, synced]);

    clock += 16 * MINUTE;
    const due = await handler(get("/dashboard.json"));
    expect(api.requests.length).toBeGreaterThan(synced);
    expect(due.headers.get("etag")).not.toBe(firstTag);
    expect(((await due.json()) as Dashboard).generatedAt).toBe(clock);
  });

  it("answers a due publication at once and refreshes it after the response when the host offers waitUntil", async () => {
    const api = fakeQoder(mutableWorld());
    let clock: number = evening;
    const work: Promise<unknown>[] = [];
    const handler = handlerOf(api, memoryStore(), { now: () => clock, waitUntil: (promise) => work.push(promise) });
    const firstTag = (await handler(get("/dashboard.json"))).headers.get("etag");
    expect(work).toEqual([]);

    clock += 16 * MINUTE;
    const stale = await handler(get("/dashboard.json"));
    expect(stale.headers.get("etag")).toBe(firstTag);
    expect(work).toHaveLength(1);
    await Promise.all(work);
    const refreshed = await handler(get("/dashboard.json"));
    expect(refreshed.headers.get("etag")).not.toBe(firstTag);
    expect(((await refreshed.json()) as Dashboard).generatedAt).toBe(clock);
  });

  it("tries a first sync that ended in an error again a minute later, not fifteen", async () => {
    const api = fakeQoder(mutableWorld());
    api.intercept = (url) => (url.pathname.endsWith("/sessions") ? new Response("", { status: 401 }) : null);
    let clock: number = evening;
    const handler = handlerOf(api, memoryStore(), { now: () => clock });
    const failed = (await (await handler(get("/dashboard.json"))).json()) as Dashboard;
    expect(failed.sources.map((source) => source.error)).toEqual([null, "unauthorised"]);

    api.intercept = () => null;
    clock += 2 * MINUTE;
    const recovered = (await (await handler(get("/dashboard.json"))).json()) as Dashboard;
    expect(recovered.sources.map((source) => source.error)).toEqual([null, null]);
  });

  it("answers 304 to a matching If-None-Match, weak or strong, and 200 to another", async () => {
    const handler = handlerOf(fakeQoder(mutableWorld()), memoryStore());
    const etag = (await handler(get("/dashboard.json"))).headers.get("etag") ?? "";
    expect(etag).toMatch(/^"[0-9a-f]{32}"$/);
    const strong = await handler(get("/dashboard.json", { "if-none-match": etag }));
    expect([strong.status, await strong.text(), strong.headers.get("etag")]).toEqual([304, "", etag]);
    expect((await handler(get("/dashboard.json", { "if-none-match": `"other", W/${etag}` }))).status).toBe(304);
    expect((await handler(get("/dashboard.json", { "if-none-match": '"other"' }))).status).toBe(200);
  });

  it("refuses every method but GET without calling Qoder", async () => {
    const api = fakeQoder(mutableWorld());
    const handler = handlerOf(api, memoryStore());
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) {
      const response = await handler(new Request("https://site.example/dashboard.json", { method }));
      expect([method, response.status, response.headers.get("allow")]).toEqual([method, 405, "GET"]);
    }
    expect(api.requests).toEqual([]);
  });

  it("matches the resource by the end of the path, whatever the prefix", async () => {
    const handler = handlerOf(fakeQoder(mutableWorld()), memoryStore());
    for (const path of ["/dashboard.json", "/api/data/dashboard.json", "/fn/live/decisions/2026-11-18.json"]) expect([path, (await handler(get(path))).status]).toEqual([path, 200]);
    for (const path of ["/data/decisions/1999-01-01.json", "/data/notdashboard.json", "/data/dashboard.jsonp", "/data.js", "/"]) {
      const response = await handler(get(path));
      expect([path, response.status, response.headers.get("content-type"), await response.json()]).toEqual([path, 404, "application/json; charset=utf-8", { error: "not-found" }]);
    }
  });

  it("refuses to publish when the account id survives redaction, and keeps serving the last publication", async () => {
    const world = mutableWorld();
    const api = fakeQoder(world);
    const [head, ...rest] = world.sessions as Record<string, unknown>[];
    const leaky = [{ ...head, usage: { total_credits: Number(ACCOUNT) } }, ...rest];

    const cold = handlerOf(fakeQoder({ ...world, sessions: leaky }), memoryStore());
    const refused = await cold(get("/dashboard.json"));
    expect([refused.status, await refused.json()]).toEqual([500, { error: "publish-refused" }]);

    let clock: number = evening;
    const handler = handlerOf(api, memoryStore(), { now: () => clock });
    const good = await handler(get("/dashboard.json"));
    world.sessions = leaky;
    clock += 16 * MINUTE;
    const kept = await handler(get("/dashboard.json"));
    expect([kept.status, kept.headers.get("etag")]).toEqual([200, good.headers.get("etag")]);
    expect(await bytesOf(kept)).not.toMatch(new RegExp(`(?<![0-9])${ACCOUNT}(?![0-9])`));
  });

  it("keeps the token out of every response, even when Qoder echoes it back", async () => {
    const api = fakeQoder(mutableWorld());
    api.intercept = () => new Response(`denied for Bearer ${TOKEN}`, { status: 401, headers: { "x-detail": TOKEN } });
    const handler = handlerOf(api, memoryStore(), { allowOrigin: "https://site.example" });
    const responses = [await handler(get("/dashboard.json")), await handler(get("/x/decisions/1999-01-01.json")), await handler(new Request("https://site.example/dashboard.json", { method: "POST" }))];
    const first = responses[0];
    expect(first?.status).toBe(200);
    expect(first?.headers.get("access-control-allow-origin")).toBe("https://site.example");
    expect(first?.headers.get("access-control-expose-headers")).toBe("etag");
    const bytes = (await Promise.all(responses.map(bytesOf))).join("\n");
    expect(bytes).not.toContain(TOKEN);
    expect(bytes).toContain('"error":"unauthorised"');
    expect(new Set(api.requests.map((request) => request.method))).toEqual(new Set(["GET"]));
  });

  it("refuses to start without a token", () => {
    expect(() => createLiveHandler({ pat: " ", accountId: null, store: memoryStore() })).toThrow(/pat is empty/);
  });
});
