import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { openBooks } from "../src/core/books";
import { detailNeeds, executorThreadIds } from "../src/core/runs";
import { isMirrored } from "../src/core/store";
import type { SourceStatus } from "../src/contract/dashboard";
import { fileStore } from "../src/node/file-store";
import { openMirror, pruneBlobs, type Mirror } from "../src/portable/mirror";
import { Secret } from "../src/portable/secret";
import { fakeQoder, worldFrom, type FakeQoder } from "./helpers/fake-qoder";
import { at, fixtureEvidence, pinnedConfig } from "./helpers/fixtures";

const config = pinnedConfig();
const TOKEN = "pat-test-0123456789";
const evening = at("2026-11-18T22:00:00-05:00");
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "dashboard-mirror-"));
  dirs.push(dir);
  return dir;
}

const sleeps: number[] = [];

function mirrorOf(cacheDir: string, api: FakeQoder | null): Mirror {
  return openMirror({
    store: fileStore(cacheDir),
    credentials: api === null ? null : { pat: new Secret(TOKEN), memoryStoreId: config.qoder.memoryStoreId },
    wanted: isMirrored,
    detailNeeds: (sessions) => detailNeeds(sessions, config),
    executorThreads: (threads) => executorThreadIds(threads, config),
    now: () => evening,
    ...(api === null ? {} : { fetch: api.fetch }),
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
  });
}

async function sync(mirror: Mirror): Promise<readonly SourceStatus[]> {
  const writer = await mirror.writer(60_000);
  if (writer === null) throw new Error("another writer holds the cache");
  try {
    return (await writer.sync()).sources;
  } finally {
    await writer.release();
  }
}

const world = worldFrom(fixtureEvidence());
const countKeys = async (store: { list: (prefix: string) => Promise<readonly string[]> }): Promise<number> => (await store.list("v1/")).length;
const wantedMemories = world.memories.filter((memory) => isMirrored(memory.path)).length;
const isContentFetch = (url: URL): boolean => /\/memories\/[^/]+$/.test(url.pathname);
const isDetailFetch = (url: URL): boolean => /\/sessions\/[^/]+\//.test(url.pathname);

describe("mirror", () => {
  it("downloads every wanted file once, and nothing on the second sync", async () => {
    const api = fakeQoder(world);
    const mirror = mirrorOf(tempDir(), api);
    const first = await sync(mirror);
    expect(first.map((status) => [status.source, status.error, status.syncedAt])).toEqual([
      ["memory-store", null, evening],
      ["sessions", null, evening],
    ]);
    expect(api.requests.filter((request) => isContentFetch(request.url))).toHaveLength(wantedMemories);
    expect(api.requests.filter((request) => isDetailFetch(request.url)).length).toBeGreaterThan(164);

    const before = api.requests.length;
    await sync(mirror);
    const second = api.requests.slice(before);
    expect(second.filter((request) => isContentFetch(request.url) || isDetailFetch(request.url))).toEqual([]);
    expect(second.map((request) => request.url.pathname.replace(/^\/api\/v1\/forward/, "").replace(/\/memory_stores\/[^/]+/, "/memory_stores/{store}"))).toEqual(
      expect.arrayContaining(["/memory_stores/{store}/memories", "/sessions", "/schedules"]),
    );
  });

  it("sends only GET, with no body, never more than four at a time", async () => {
    const api = fakeQoder(world);
    await sync(mirrorOf(tempDir(), api));
    expect(new Set(api.requests.map((request) => request.method))).toEqual(new Set(["GET"]));
    expect(api.requests.some((request) => request.hasBody)).toBe(false);
    expect(api.maxInFlight()).toBeLessThanOrEqual(4);
    expect(api.maxInFlight()).toBeGreaterThan(1);
  });

  it("serves the same books from the mirrored envelopes as from the fixtures directly", async () => {
    const cacheDir = tempDir();
    await sync(mirrorOf(cacheDir, fakeQoder(world)));
    const mirrored = openBooks(await mirrorOf(cacheDir, null).read(), config, evening);
    const direct = openBooks(fixtureEvidence(), config, evening);
    expect(mirrored.trades).toEqual(direct.trades);
    expect(mirrored.runs.runs).toEqual(direct.runs.runs);
    expect(mirrored.account).toEqual(direct.account);
  });

  it("reads each memory file and each complete session file once per mirror, and every other key on each read", async () => {
    const cacheDir = tempDir();
    await sync(mirrorOf(cacheDir, fakeQoder(world)));
    const files = fileStore(cacheDir);
    const read: string[] = [];
    const counted = { ...files, read: (key: string) => (read.push(key), files.read(key)) };
    const mirror = openMirror({ store: counted, credentials: null, wanted: isMirrored, detailNeeds: () => new Map(), executorThreads: () => [], now: () => evening });

    const open = (await files.list("v1/sessions/")).find((key) => key.endsWith("/events.json")) ?? "";
    const openId = open.split("/")[2] ?? "";
    const final = JSON.parse((await files.read("v1/sessions/final.json")) ?? "{}") as Record<string, Record<string, boolean>>;
    await files.write("v1/sessions/final.json", JSON.stringify({ ...final, [openId]: { ...final[openId], events: false } }));

    const first = await mirror.read();
    const firstKeys = read.splice(0);
    await files.write(open, JSON.stringify([{ id: "evt_new", type: "session.status_running" }]));

    const second = await mirror.read();
    const secondKeys = read.splice(0);
    expect(secondKeys.some((key) => key.startsWith("v1/memory/blobs/"))).toBe(false);
    expect(secondKeys.length).toBeLessThan(firstKeys.length / 4);
    expect(secondKeys).toContain(open);
    expect(second.memory).toEqual(first.memory);
    expect(second.runs.events.get(openId)).toEqual([{ id: "evt_new", type: "session.status_running" }]);
  });

  it("resolves null once a read's budget is gone, and the next read continues from what it kept", async () => {
    const cacheDir = tempDir();
    await sync(mirrorOf(cacheDir, fakeQoder(world)));
    const files = fileStore(cacheDir);
    let reads = 0;
    const slow = {
      ...files,
      read: async (key: string) => {
        reads += 1;
        await new Promise((resolve) => setTimeout(resolve, 2));
        return files.read(key);
      },
    };
    const mirror = openMirror({ store: slow, credentials: null, wanted: isMirrored, detailNeeds: () => new Map(), executorThreads: () => [], now: () => evening });
    expect(await mirror.read(5)).toBeNull();
    const partial = reads;
    expect(partial).toBeGreaterThan(0);
    const whole = await mirror.read();
    expect(openBooks(whole, config, evening).trades).toEqual(openBooks(await mirrorOf(cacheDir, null).read(), config, evening).trades);
    expect(reads - partial).toBeLessThan(await countKeys(files));
  });

  it("resumes an interrupted sync without fetching anything twice", async () => {
    const cacheDir = tempDir();
    const api = fakeQoder(world);
    let contentFetches = 0;
    api.intercept = (url) => {
      if (!isContentFetch(url)) return null;
      contentFetches += 1;
      return contentFetches > 20 ? new Response("upstream down", { status: 503 }) : null;
    };
    const interrupted = await sync(mirrorOf(cacheDir, api));
    expect(interrupted.find((status) => status.source === "memory-store")).toMatchObject({ error: "unreachable", syncedAt: null });
    const served = new Set(api.requests.filter((request) => isContentFetch(request.url)).slice(0, 20).map((request) => request.url.pathname));

    api.intercept = () => null;
    const before = api.requests.length;
    const resumed = await sync(mirrorOf(cacheDir, api));
    expect(resumed.find((status) => status.source === "memory-store")?.error).toBeNull();
    const refetched = api.requests.slice(before).filter((request) => isContentFetch(request.url));
    expect(refetched.some((request) => served.has(request.url.pathname))).toBe(false);
    expect(new Set([...served, ...refetched.map((request) => request.url.pathname)]).size).toBe(wantedMemories);
  });

  it("stops a pass at its budget with no error on any source, and converges over later passes", async () => {
    const cacheDir = tempDir();
    const api = fakeQoder(world);
    const budgetMs = 25;
    const passes: { complete: boolean; ms: number; sources: readonly SourceStatus[] }[] = [];
    while (passes.at(-1)?.complete !== true && passes.length < 200) {
      const writer = await mirrorOf(cacheDir, api).writer(60_000);
      if (writer === null) throw new Error("another writer holds the cache");
      const started = Date.now();
      const result = await writer.sync(budgetMs);
      passes.push({ ...result, ms: Date.now() - started });
      await writer.release();
    }
    expect(passes.length).toBeGreaterThan(2);
    expect(passes.at(-1)?.complete).toBe(true);
    expect(passes.flatMap((pass) => pass.sources).filter((status) => status.error !== null)).toEqual([]);
    expect(passes.filter((pass) => !pass.complete).map((pass) => pass.sources.find((status) => status.source === "sessions")?.syncedAt)).not.toContain(evening);
    expect(Math.max(...passes.map((pass) => pass.ms))).toBeLessThan(budgetMs + 500);

    const contentFetches = api.requests.filter((request) => isContentFetch(request.url)).length;
    expect(contentFetches).toBeGreaterThanOrEqual(wantedMemories);
    expect(contentFetches).toBeLessThanOrEqual(wantedMemories + 4 * passes.length);
    const mirrored = openBooks(await mirrorOf(cacheDir, null).read(), config, evening);
    const direct = openBooks(fixtureEvidence(), config, evening);
    expect(mirrored.trades).toEqual(direct.trades);
    expect(mirrored.runs.runs).toEqual(direct.runs.runs);
  });

  it("stops at the budget, with no error, when a retry's backoff would end past it", async () => {
    sleeps.length = 0;
    const api = fakeQoder(world);
    api.intercept = (url) => (url.pathname.endsWith("/memories") ? new Response("", { status: 503 }) : null);
    const writer = await mirrorOf(tempDir(), api).writer(60_000);
    const result = await writer?.sync(300);
    await writer?.release();
    expect(result?.complete).toBe(false);
    expect(result?.sources.find((status) => status.source === "memory-store")).toMatchObject({ error: null, syncedAt: null });
    expect(sleeps).toEqual([]);
  });

  it("reports rate-limited when Qoder asks for a wait longer than the budget, since every pass would stop there", async () => {
    sleeps.length = 0;
    const api = fakeQoder(world);
    api.intercept = (url) => (url.pathname.endsWith("/memories") ? new Response("", { status: 429, headers: { "retry-after": "30" } }) : null);
    const writer = await mirrorOf(tempDir(), api).writer(60_000);
    const result = await writer?.sync(5_000);
    await writer?.release();
    expect(result?.complete).toBe(true);
    expect(result?.sources.map((status) => [status.source, status.error])).toEqual([
      ["memory-store", "rate-limited"],
      ["sessions", null],
    ]);
    expect(sleeps).toEqual([]);
  });

  it("continues an event log from its last event after a failure on the second page", async () => {
    const cacheDir = tempDir();
    const api = fakeQoder(world);
    const entryId = "sess_00vvxam40yxvk8up84yk";
    api.intercept = (url) => (url.pathname.endsWith(`/sessions/${entryId}/events`) && url.searchParams.has("after_id") ? new Response("", { status: 500 }) : null);
    const interrupted = await sync(mirrorOf(cacheDir, api));
    expect(interrupted.find((status) => status.source === "sessions")?.error).toBe("unreachable");
    const partial = JSON.parse(readFileSync(join(cacheDir, "v1", "sessions", entryId, "events.json"), "utf8")) as { id: string }[];
    expect(partial).toHaveLength(100);

    api.intercept = () => null;
    const before = api.requests.length;
    await sync(mirrorOf(cacheDir, api));
    const resumedEvents = api.requests.slice(before).filter((request) => request.url.pathname.endsWith(`/sessions/${entryId}/events`));
    expect(resumedEvents.map((request) => request.url.searchParams.get("after_id"))).toEqual([partial.at(-1)?.id]);
    const full = JSON.parse(readFileSync(join(cacheDir, "v1", "sessions", entryId, "events.json"), "utf8")) as unknown[];
    expect(full).toEqual(world.events.get(entryId));
  });

  it("keeps asking for a log the listing calls idle until the log itself shows the session stopped", async () => {
    const cacheDir = tempDir();
    const entryId = "sess_00vvxam40yxvk8up84yk";
    const full = world.events.get(entryId) ?? [];
    const events = new Map(world.events);
    events.set(entryId, full.slice(0, -1));
    const api = fakeQoder({ ...world, events });
    const eventCalls = (from: number): number => api.requests.slice(from).filter((request) => request.url.pathname.endsWith(`/sessions/${entryId}/events`)).length;
    await sync(mirrorOf(cacheDir, api));
    let before = api.requests.length;
    await sync(mirrorOf(cacheDir, api));
    expect(eventCalls(before)).toBe(1);

    events.set(entryId, full);
    before = api.requests.length;
    await sync(mirrorOf(cacheDir, api));
    expect(eventCalls(before)).toBe(1);
    before = api.requests.length;
    await sync(mirrorOf(cacheDir, api));
    expect(eventCalls(before)).toBe(0);
    expect(JSON.parse(readFileSync(join(cacheDir, "v1", "sessions", entryId, "events.json"), "utf8"))).toEqual(full);
  });

  it("retries a 429 with backoff that honours Retry-After", async () => {
    sleeps.length = 0;
    const api = fakeQoder(world);
    api.intercept = (url, attempt) => (url.pathname.endsWith("/sessions") && attempt <= 2 ? new Response("", { status: 429, headers: { "retry-after": "2" } }) : null);
    const statuses = await sync(mirrorOf(tempDir(), api));
    expect(statuses.every((status) => status.error === null)).toBe(true);
    expect(sleeps.slice(0, 2).every((ms) => ms >= 2000)).toBe(true);
  });

  it("reduces a refusal to a fixed code, so no header, body or token reaches the status", async () => {
    const cacheDir = tempDir();
    const api = fakeQoder(world);
    api.intercept = () => new Response(`denied for Bearer ${TOKEN} BODY-SECRET`, { status: 401, headers: { "x-detail": TOKEN } });
    const statuses = await sync(mirrorOf(cacheDir, api));
    expect(statuses.map((status) => status.error)).toEqual(["unauthorised", "unauthorised"]);
    const written = readFileSync(join(cacheDir, "v1", "status.json"), "utf8");
    expect(written).not.toContain(TOKEN);
    expect(written).not.toContain("BODY-SECRET");
    expect(JSON.stringify(statuses)).not.toContain(TOKEN);
  });

  it("reads the cache offline and reports a cold cache without a token as no-credentials", async () => {
    const cold = await sync(mirrorOf(tempDir(), null));
    expect(cold.map((status) => status.error)).toEqual(["no-credentials", "no-credentials"]);
    const cacheDir = tempDir();
    await sync(mirrorOf(cacheDir, fakeQoder(world)));
    const offline = mirrorOf(cacheDir, null);
    expect((await sync(offline)).map((status) => [status.error, status.syncedAt])).toEqual([
      [null, evening],
      [null, evening],
    ]);
    const evidence = await offline.read();
    expect(evidence.memory).toHaveLength(wantedMemories);
    expect(evidence.runs.sessions).toHaveLength(164);
  });

  it("lets one writer hold the cache and recovers a lock left by a dead process", async () => {
    const cacheDir = tempDir();
    mkdirSync(join(cacheDir, "v1"), { recursive: true });
    writeFileSync(join(cacheDir, "v1", "lock"), `${process.pid} other-writer`);
    const api = fakeQoder(world);
    expect(await mirrorOf(cacheDir, api).writer(60_000)).toBeNull();
    expect(api.requests).toEqual([]);

    writeFileSync(join(cacheDir, "v1", "lock"), "999999 crashed-writer");
    const statuses = await sync(mirrorOf(cacheDir, api));
    expect(statuses.every((status) => status.error === null)).toBe(true);
    expect(api.requests.length).toBeGreaterThan(0);
  });

  it("prunes blobs the index no longer names", async () => {
    const cacheDir = tempDir();
    await sync(mirrorOf(cacheDir, fakeQoder(world)));
    writeFileSync(join(cacheDir, "v1", "memory", "blobs", `mem_9999.${"0".repeat(64)}`), "old");
    expect(await pruneBlobs(fileStore(cacheDir))).toEqual({ kept: wantedMemories, removed: 1 });
  });

  it("keeps the token out of every printed form of a Secret", () => {
    const secret = new Secret(TOKEN);
    expect([String(secret), `${String(secret)}`, JSON.stringify({ secret }), inspect(secret), inspect({ secret })].join(" ")).not.toContain(TOKEN);
    expect(secret.reveal()).toBe(TOKEN);
  });
});
