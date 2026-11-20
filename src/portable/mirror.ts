/**
 * A verbatim mirror of the parts of Qoder the dashboard reads, kept in a `CacheStore`.
 *
 * Owns: the Forward API's paging and auth, rate and retry behaviour, what "changed" means for
 * each collection, and the cache layout. It stores response items as received and reads only
 * the bookkeeping fields (ids, paths, hashes, paging). Two callbacks from `core/` tell it which
 * paths and which sessions are worth fetching. Because the bytes are kept raw, a parser fix for a
 * new data defect re-reads the cache and needs no refetch.
 *
 * Only GET is ever sent. There is no method parameter anywhere in this module.
 *
 * Cache layout, as store keys (`fileStore` writes each key to the file at that path):
 *
 *   v1/
 *     lock                              the single writer's lease
 *     status.json                       per-source syncedAt and last error code
 *     memory/index.json                 path → { id, sha256 }, replaced whole after a complete pass
 *     memory/blobs/<id>.<sha256>        content, never rewritten
 *     sessions/index.json               the session list, replaced whole each sync
 *     sessions/final.json               which details of a settled session are complete
 *     sessions/<id>/threads.json
 *     sessions/<id>/events.json         grows past a cursor, the last event id it holds
 *     sessions/<id>/thread.<thread_id>.events.json   the same, per Executor thread
 *     schedules.json
 */

import { z } from "zod";
import type { SourceStatus } from "../contract/dashboard";
import type { Instant } from "../contract/time";
import type { RawEvidence } from "../core/books";
import type { DetailNeed } from "../core/runs";
import type { StoreFile } from "../core/store";
import type { Secret } from "./secret";
import type { CacheStore, Lease } from "./store";

export const QODER_FORWARD_API = "https://api.qoder.com/api/v1/forward";

export interface MirrorOptions {
  readonly store: CacheStore;
  /** Null runs from the cache alone: a machine without the token. */
  readonly credentials: { readonly pat: Secret; readonly memoryStoreId: string } | null;
  /** From `core/store.ts`. A path that is not wanted is never downloaded. */
  readonly wanted: (path: string) => boolean;
  /** From `core/runs.ts`. */
  readonly detailNeeds: (sessions: readonly unknown[]) => ReadonlyMap<string, DetailNeed>;
  /** From `core/runs.ts`: the thread ids in a session's `/threads` items whose own events are wanted. */
  readonly executorThreads: (threads: readonly unknown[]) => readonly string[];
  readonly now: () => Instant;
  /** Injected in tests. Defaults to global fetch. */
  readonly fetch?: typeof fetch;
  /** Injected in tests so retries do not wait. */
  readonly sleep?: (ms: number) => Promise<void>;
  readonly baseUrl?: string;
}

export interface Mirror {
  /**
   * The cache's single writer. Resolves null while another writer's lease is fresh. Hold it across
   * everything that must not interleave with another writer, and release it when done.
   */
  writer(ttlMs: number): Promise<MirrorWriter | null>;
  /**
   * Everything mirrored so far. Reads only the store, so it works offline. The memory files and the
   * session files `final.json` marks complete never change, so each is read once per mirror.
   *
   * With a budget, it starts no store read once `budgetMs` has gone and resolves null. What it read
   * is kept, so the next call continues from there.
   */
  read(): Promise<RawEvidence>;
  read(budgetMs: number): Promise<RawEvidence | null>;
}

export interface MirrorWriter extends Lease {
  /**
   * One incremental pass over both sources. Idempotent. Safe to interrupt at any point.
   * Remote failures do not throw. They come back as an error code on the source's status,
   * and the cache keeps what it had.
   *
   * With a budget, the pass stops sending requests once `budgetMs` of wall-clock time has gone and
   * aborts the ones in flight. It keeps everything it saved, leaves the statuses of the sources it did
   * not finish as they were, and returns `complete: false`. The next pass continues from there.
   */
  sync(budgetMs?: number): Promise<SyncResult>;
}

export interface SyncResult {
  readonly complete: boolean;
  readonly sources: readonly SourceStatus[];
}

// ── transport ────────────────────────────────────────────────────────────────────────────────

type FailureCode = Exclude<SourceStatus["error"], null> | "not-found" | "out-of-time";

/** Carries a fixed code, the HTTP status and a path template. Never a header, a body or an id. */
class MirrorError extends Error {
  constructor(
    readonly code: FailureCode,
    readonly status: number | null,
    readonly route: string,
  ) {
    super(`${code} (${status ?? "no response"}) on ${route}`);
  }
}

const MAX_IN_FLIGHT = 4;
const MAX_ATTEMPTS = 5;
const TIMEOUT_MS = 20_000;
const BACKOFF_BASE_MS = 500;
const BACKOFF_CAP_MS = 30_000;
const PAGE_SIZE = "100";

function codeFor(status: number): FailureCode {
  if (status === 401 || status === 403) return "unauthorised";
  if (status === 429) return "rate-limited";
  if (status === 404) return "not-found";
  return "unreachable";
}

const pageSchema = z.object({ data: z.array(z.unknown()), last_id: z.string().nullish(), has_more: z.boolean().nullish() });

/** An abort signal that fires after `ms`. `done` clears the timer once the work it guards has finished. */
function timeout(ms: number): { readonly signal: AbortSignal; readonly done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

/** One pass's connection to Qoder: at most four requests in flight, none sent after `deadline`. */
class Transport {
  #inFlight = 0;
  readonly #waiting: (() => void)[] = [];
  readonly #fetch: typeof fetch;
  readonly #sleep: (ms: number) => Promise<void>;

  constructor(
    readonly baseUrl: string,
    readonly pat: Secret,
    fetchImpl: typeof fetch,
    sleep: (ms: number) => Promise<void>,
    readonly deadline: number,
  ) {
    this.#fetch = fetchImpl;
    this.#sleep = sleep;
  }

  async #slot<T>(work: () => Promise<T>): Promise<T> {
    while (this.#inFlight >= MAX_IN_FLIGHT) await new Promise<void>((resolve) => this.#waiting.push(resolve));
    this.#inFlight += 1;
    try {
      return await work();
    } finally {
      this.#inFlight -= 1;
      this.#waiting.shift()?.();
    }
  }

  /** GET with retry on 429, 5xx and network failure. `route` is the path with ids replaced, for errors. */
  async get(path: string, query: Readonly<Record<string, string>>, route: string): Promise<unknown> {
    const url = new URL(this.baseUrl + path);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    let failure = new MirrorError("unreachable", null, route);
    let retryAfterMs = 0;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      if (attempt > 0) {
        const exponential = BACKOFF_BASE_MS * 2 ** (attempt - 1) + Math.random() * BACKOFF_BASE_MS;
        const wait = Math.min(BACKOFF_CAP_MS, Math.max(exponential, retryAfterMs));
        // A Retry-After longer than the budget fails every pass the same way, so it is reported, not resumed.
        if (Date.now() + wait >= this.deadline) throw Date.now() + retryAfterMs >= this.deadline ? failure : new MirrorError("out-of-time", null, route);
        await this.#sleep(wait);
      }
      const outcome = await this.#slot(async () => {
        const remaining = this.deadline - Date.now();
        if (remaining <= 0) return { error: new MirrorError("out-of-time", null, route), retryAfterMs: 0 };
        const limit = timeout(Math.min(TIMEOUT_MS, remaining));
        try {
          const response = await this.#fetch(url, {
            method: "GET",
            headers: { authorization: `Bearer ${this.pat.reveal()}`, accept: "application/json" },
            signal: limit.signal,
          });
          if (!response.ok) {
            const hint = Number(response.headers.get("retry-after"));
            await response.body?.cancel();
            return { error: new MirrorError(codeFor(response.status), response.status, route), retryAfterMs: Number.isFinite(hint) && hint > 0 ? hint * 1000 : 0 };
          }
          const body: unknown = await response.json();
          return { body };
        } catch {
          return { error: new MirrorError(Date.now() >= this.deadline ? "out-of-time" : "unreachable", null, route), retryAfterMs: 0 };
        } finally {
          limit.done();
        }
      });
      if ("body" in outcome) return outcome.body;
      ({ error: failure, retryAfterMs } = outcome);
      const retryable = failure.code === "rate-limited" || (failure.code === "unreachable" && (failure.status === null || failure.status >= 500));
      if (!retryable) throw failure;
    }
    throw failure;
  }

  /** Each page of a paged list in turn, following `after_id` until `has_more` is false. */
  async *pages(path: string, query: Readonly<Record<string, string>>, route: string, after: string | null = null): AsyncGenerator<unknown[]> {
    let cursor = after;
    for (;;) {
      const page = pageSchema.safeParse(await this.get(path, { ...query, limit: PAGE_SIZE, ...(cursor === null ? {} : { after_id: cursor }) }, route));
      if (!page.success) throw new MirrorError("unreachable", 200, route);
      yield page.data.data;
      if (page.data.has_more !== true || page.data.last_id === null || page.data.last_id === undefined) return;
      cursor = page.data.last_id;
    }
  }

  async list(path: string, query: Readonly<Record<string, string>>, route: string): Promise<unknown[]> {
    const items: unknown[] = [];
    for await (const page of this.pages(path, query, route)) items.push(...page);
    return items;
  }
}

/** Runs `work` over `items` with a few workers. Stops taking new items after the first failure and rethrows it. */
async function pool<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const failures: Error[] = [];
  const worker = async (): Promise<void> => {
    while (failures.length === 0 && next < items.length) {
      const item = items[next] as T;
      next += 1;
      try {
        await work(item);
      } catch (error) {
        failures.push(error instanceof Error ? error : new Error("pool worker failed"));
      }
    }
  };
  await Promise.all(Array.from({ length: MAX_IN_FLIGHT }, worker));
  const [first] = failures;
  if (first !== undefined) throw first;
}

const READ_CONCURRENCY = 8;

/** `work` over every item, a few at a time, results in input order. */
async function mapConcurrently<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await work(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: READ_CONCURRENCY }, worker));
  return results;
}

// ── cache layout ─────────────────────────────────────────────────────────────────────────────

const WRITER_LEASE = "v1/lock";
const PRUNE_LEASE_MS = 60_000;
const STATUS = "v1/status.json";
const MEMORY_INDEX = "v1/memory/index.json";
const BLOBS = "v1/memory/blobs/";
const SESSIONS = "v1/sessions/";
const SESSION_INDEX = "v1/sessions/index.json";
const FINAL = "v1/sessions/final.json";
const SCHEDULES = "v1/schedules.json";
const SESSION_FILE = /^v1\/sessions\/([A-Za-z0-9_-]+)\/(threads\.json|events\.json|thread\.([A-Za-z0-9_-]+)\.events\.json)$/;

const blobKey = (id: string, sha256: string): string => `${BLOBS}${id}.${sha256}`;
const sessionKey = (sessionId: string, file: string): string => `${SESSIONS}${sessionId}/${file}`;

const memoryItemSchema = z.object({ id: z.string().min(1), path: z.string(), content_sha256: z.string().regex(/^[0-9a-f]{64}$/) });
const memoryBodySchema = z.object({ content: z.string() });
const memoryIndexSchema = z.record(z.string(), z.object({ id: z.string(), sha256: z.string() }));
const finalSchema = z.record(z.string(), z.object({ threads: z.boolean(), events: z.boolean(), threadEvents: z.boolean() }).partial());
const errorCodeSchema = z.enum(["unauthorised", "rate-limited", "unreachable", "no-credentials"]);
const statusSchema = z.record(z.string(), z.object({ syncedAt: z.number().nullable(), error: errorCodeSchema.nullable() }));
const idSchema = z.object({ id: z.string().min(1) });
const SOURCES = ["memory-store", "sessions"] as const satisfies readonly SourceStatus["source"][];
const SAFE_ID = /^[A-Za-z0-9_-]+$/;

type Final = z.infer<typeof finalSchema>;
type StoredStatus = Record<SourceStatus["source"], { syncedAt: Instant | null; error: SourceStatus["error"] }>;
/** The store as `read` uses it: each call checks the read's budget first. */
type Gate = Pick<CacheStore, "read" | "list">;

class ReadOutOfTime extends Error {}

async function readJson<T>(store: Pick<CacheStore, "read">, key: string, schema: z.ZodType<T>, fallback: T): Promise<T> {
  const text = await store.read(key);
  if (text === null) return fallback;
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(store: CacheStore, key: string, value: unknown): Promise<void> {
  return store.write(key, JSON.stringify(value));
}

async function readStatus(store: Pick<CacheStore, "read">): Promise<StoredStatus> {
  const stored = await readJson(store, STATUS, statusSchema, {});
  const one = (source: SourceStatus["source"]): StoredStatus[SourceStatus["source"]] => {
    const entry = stored[source];
    return { syncedAt: (entry?.syncedAt ?? null) as Instant | null, error: entry?.error ?? null };
  };
  return { "memory-store": one("memory-store"), sessions: one("sessions") };
}

function statusesOf(stored: StoredStatus, hasCredentials: boolean): readonly SourceStatus[] {
  return SOURCES.map((source) => {
    const { syncedAt, error } = stored[source];
    return { source, syncedAt, error: hasCredentials ? error : syncedAt === null ? "no-credentials" : null };
  });
}

const typeSchema = z.object({ type: z.string() });

/**
 * Events past the last one the log holds. Each page is saved before the next is asked for, so a failure
 * loses nothing already fetched. Returns whether the log itself says the session stopped: its last
 * session-level status is not `running`. A listing that says `idle` is not trusted alone, because a log
 * marked final is never fetched again.
 */
async function extendEvents(store: CacheStore, transport: Transport, key: string, path: string, route: string): Promise<boolean> {
  let events = await readJson(store, key, z.array(z.unknown()), []);
  const last = idSchema.safeParse(events.at(-1));
  if (events.length === 0) await writeJson(store, key, events);
  for await (const page of transport.pages(path, {}, route, last.success ? last.data.id : null)) {
    if (page.length === 0) continue;
    events = [...events, ...page];
    await writeJson(store, key, events);
  }
  const statuses = events.flatMap((event) => {
    const parsed = typeSchema.safeParse(event);
    return parsed.success && parsed.data.type.startsWith("session.status_") ? [parsed.data.type] : [];
  });
  const lastStatus = statuses.at(-1);
  return lastStatus !== undefined && lastStatus !== "session.status_running";
}

export function openMirror(options: MirrorOptions): Mirror {
  const { store, credentials } = options;

  async function syncMemory(api: Transport, storeId: string): Promise<void> {
    const listPath = `/memory_stores/${storeId}/memories`;
    const listed = (await api.list(listPath, { path_prefix: "trader/" }, "/memory_stores/{store}/memories")).flatMap((item) => {
      const parsed = memoryItemSchema.safeParse(item);
      return parsed.success && SAFE_ID.test(parsed.data.id) && options.wanted(parsed.data.path) ? [parsed.data] : [];
    });
    const held = new Set(await store.list(BLOBS));
    const missing = listed.filter((item) => !held.has(blobKey(item.id, item.content_sha256)));
    await pool(missing, async (item) => {
      const body = memoryBodySchema.safeParse(await api.get(`${listPath}/${item.id}`, {}, "/memory_stores/{store}/memories/{id}"));
      if (!body.success) throw new MirrorError("unreachable", 200, "/memory_stores/{store}/memories/{id}");
      await store.write(blobKey(item.id, item.content_sha256), body.data.content);
    });
    await writeJson(store, MEMORY_INDEX, Object.fromEntries(listed.map((item) => [item.path, { id: item.id, sha256: item.content_sha256 }])));
  }

  async function syncSessions(api: Transport): Promise<void> {
    const items = await api.list("/sessions", {}, "/sessions");
    await writeJson(store, SESSION_INDEX, items);
    const final: Final = await readJson(store, FINAL, finalSchema, {});
    // Saved after each session, so an invocation killed mid-pass keeps what it finished. Sessions that
    // finish while a save is in flight share the next save, so a slow store writes it far fewer times.
    let saving = Promise.resolve();
    let queued: Promise<void> | null = null;
    const saveFinal = (): Promise<void> => {
      if (queued === null) {
        saving = saving.then(() => {
          queued = null;
          return writeJson(store, FINAL, final);
        });
        queued = saving;
      }
      return queued;
    };
    const needs = options.detailNeeds(items);
    const started = new Set(await store.list(SESSIONS));
    const work: { id: string; need: DetailNeed; startedEvents: boolean }[] = [];
    for (const item of items) {
      const parsed = idSchema.safeParse(item);
      if (!parsed.success || !SAFE_ID.test(parsed.data.id)) continue;
      const id = parsed.data.id;
      const need = needs.get(id);
      if (need === undefined) continue;
      work.push({ id, need, startedEvents: started.has(sessionKey(id, "events.json")) });
    }

    await pool(work, async ({ id, need, startedEvents }) => {
      const done = { ...final[id] };
      const gone = (error: unknown): boolean => error instanceof MirrorError && error.code === "not-found";
      try {
        if (need.threads && done.threads !== true) {
          const threads = await api.list(`/sessions/${id}/threads`, {}, "/sessions/{id}/threads");
          await writeJson(store, sessionKey(id, "threads.json"), threads);
          if (need.settled) done.threads = true;
        }
        let logStopped = need.settled;
        if ((need.events || startedEvents) && done.events !== true) {
          logStopped = await extendEvents(store, api, sessionKey(id, "events.json"), `/sessions/${id}/events`, "/sessions/{id}/events");
          if (need.settled && logStopped) done.events = true;
        }
        if (need.threadEvents && done.threadEvents !== true) {
          const threads = await readJson(store, sessionKey(id, "threads.json"), z.array(z.unknown()), []);
          for (const threadId of options.executorThreads(threads)) {
            if (!SAFE_ID.test(threadId)) continue;
            await extendEvents(
              store,
              api,
              sessionKey(id, `thread.${threadId}.events.json`),
              `/sessions/${id}/threads/${threadId}/events`,
              "/sessions/{id}/threads/{thread}/events",
            );
          }
          if (need.settled && logStopped) done.threadEvents = true;
        }
      } catch (error) {
        if (!gone(error)) throw error;
        Object.assign(done, { threads: true, events: true, threadEvents: true });
      } finally {
        const before = final[id] ?? {};
        if (done.threads !== before.threads || done.events !== before.events || done.threadEvents !== before.threadEvents) {
          final[id] = done;
          await saveFinal();
        }
      }
    });

    const schedules = await api.list("/schedules", {}, "/schedules");
    await writeJson(store, SCHEDULES, schedules);
  }

  /** False when the budget ran out, which leaves the source's status as it was. */
  async function syncSource(source: SourceStatus["source"], run: () => Promise<void>, stored: StoredStatus): Promise<boolean> {
    try {
      await run();
      stored[source] = { syncedAt: options.now(), error: null };
      return true;
    } catch (error) {
      const code = error instanceof MirrorError ? error.code : "unreachable";
      if (code === "out-of-time") return false;
      stored[source] = { syncedAt: stored[source].syncedAt, error: code === "not-found" ? "unreachable" : code };
      return true;
    }
  }

  async function sync(budgetMs?: number): Promise<SyncResult> {
    const deadline = budgetMs === undefined ? Number.POSITIVE_INFINITY : Date.now() + budgetMs;
    const stored = await readStatus(store);
    if (credentials === null) return { complete: true, sources: statusesOf(stored, false) };
    const transport = new Transport(
      options.baseUrl ?? QODER_FORWARD_API,
      credentials.pat,
      options.fetch ?? fetch,
      options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
      deadline,
    );
    // The two sources share no key, so their list pages overlap instead of adding up before any detail is fetched.
    const finished = await Promise.all([
      syncSource("memory-store", () => syncMemory(transport, credentials.memoryStoreId), stored),
      syncSource("sessions", () => syncSessions(transport), stored),
    ]);
    await writeJson(store, STATUS, stored);
    return { complete: finished.every(Boolean), sources: statusesOf(stored, true) };
  }

  const blobs = new Map<string, string>();
  const settled = new Map<string, readonly unknown[]>();

  async function readMemory(gate: Gate): Promise<StoreFile[]> {
    const index = Object.entries(await readJson(gate, MEMORY_INDEX, memoryIndexSchema, {}));
    const files = await mapConcurrently(index, async ([path, { id, sha256 }]): Promise<StoreFile | null> => {
      const key = blobKey(id, sha256);
      const content = blobs.get(key) ?? (await gate.read(key));
      if (content === null) return null;
      blobs.set(key, content);
      return { path, content };
    });
    const named = new Set(index.map(([, { id, sha256 }]) => blobKey(id, sha256)));
    for (const key of blobs.keys()) if (!named.has(key)) blobs.delete(key);
    return files.filter((file) => file !== null);
  }

  async function readRuns(gate: Gate): Promise<RawEvidence["runs"]> {
    // final.json is read before the files it vouches for: a session's files are written before it is marked complete.
    const [final, listed] = await Promise.all([readJson(gate, FINAL, finalSchema, {}), gate.list(SESSIONS)]);
    const files = listed.flatMap((key) => {
      const match = SESSION_FILE.exec(key);
      if (match === null) return [];
      const file = match[2] as string;
      const part = file === "threads.json" ? "threads" : file === "events.json" ? "events" : "threadEvents";
      return [{ key, id: match[1] as string, file, threadId: match[3] ?? null, part } as const];
    });
    files.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const [contents, sessions, schedules] = await Promise.all([
      mapConcurrently(files, async ({ key, id, part }) => {
        const held = settled.get(key);
        if (held !== undefined) return held;
        const items = await readJson(gate, key, z.array(z.unknown()), []);
        if (final[id]?.[part] === true) settled.set(key, items);
        return items;
      }),
      readJson(gate, SESSION_INDEX, z.array(z.unknown()), []),
      readJson(gate, SCHEDULES, z.array(z.unknown()), []),
    ]);
    const present = new Set(files.map((file) => file.key));
    for (const key of settled.keys()) if (!present.has(key)) settled.delete(key);
    const threads = new Map<string, unknown>();
    const events = new Map<string, readonly unknown[]>();
    const threadEvents = new Map<string, Map<string, readonly unknown[]>>();
    files.forEach(({ id, file, threadId }, position) => {
      const items = contents[position] ?? [];
      if (file === "threads.json") threads.set(id, items);
      else if (file === "events.json") events.set(id, items);
      else if (threadId !== null) {
        const byThread = threadEvents.get(id) ?? new Map<string, readonly unknown[]>();
        byThread.set(threadId, items);
        threadEvents.set(id, byThread);
      }
    });
    return { sessions, threads, events, threadEvents, schedules };
  }

  function read(): Promise<RawEvidence>;
  function read(budgetMs: number): Promise<RawEvidence | null>;
  async function read(budgetMs?: number): Promise<RawEvidence | null> {
    const until = budgetMs === undefined ? Number.POSITIVE_INFINITY : Date.now() + budgetMs;
    const open = (): void => {
      if (Date.now() >= until) throw new ReadOutOfTime();
    };
    const gate: Gate = {
      read: async (key) => {
        open();
        return store.read(key);
      },
      list: async (prefix) => {
        open();
        return store.list(prefix);
      },
    };
    try {
      const [memory, runs, stored] = await Promise.all([readMemory(gate), readRuns(gate), readStatus(gate)]);
      return { memory, runs, sources: statusesOf(stored, credentials !== null) };
    } catch (error) {
      if (error instanceof ReadOutOfTime) return null;
      throw error;
    }
  }

  return {
    async writer(ttlMs) {
      const lease = await store.lease(WRITER_LEASE, ttlMs);
      return lease === null ? null : { sync, release: () => lease.release() };
    },

    read,
  };
}

/** `pnpm cache:prune`: deletes memory blobs the index no longer points to. Null while a writer holds the cache. */
export async function pruneBlobs(store: CacheStore): Promise<{ readonly kept: number; readonly removed: number } | null> {
  const lease = await store.lease(WRITER_LEASE, PRUNE_LEASE_MS);
  if (lease === null) return null;
  try {
    const index = await readJson(store, MEMORY_INDEX, memoryIndexSchema, {});
    const referenced = new Set(Object.values(index).map(({ id, sha256 }) => blobKey(id, sha256)));
    let removed = 0;
    for (const key of await store.list(BLOBS)) {
      if (referenced.has(key)) continue;
      await store.remove(key);
      removed += 1;
    }
    return { kept: referenced.size, removed };
  } finally {
    await lease.release();
  }
}
