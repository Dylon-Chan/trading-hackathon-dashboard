/**
 * A local, verbatim mirror of the parts of Qoder the dashboard reads.
 *
 * Owns: the Forward API's paging and auth, rate and retry behaviour, what "changed" means for
 * each collection, and the cache directory. It stores response items as received and reads only
 * the bookkeeping fields (ids, paths, hashes, paging). Two callbacks from `core/` tell it which
 * paths and which sessions are worth fetching. Because the bytes are kept raw, a parser fix for a
 * new data defect re-reads the cache and needs no refetch.
 *
 * Only GET is ever sent. There is no method parameter anywhere in this module.
 *
 * Cache layout (every write is temp-file-then-rename, so a reader never sees half a file):
 *
 *   <cacheDir>/v1/
 *     lock                              the single writer's pid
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

import { randomBytes } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { inspect } from "node:util";
import { z } from "zod";
import type { SourceStatus } from "../contract/dashboard";
import type { Instant } from "../contract/time";
import type { RawEvidence } from "../core/books";
import type { DetailNeed } from "../core/runs";
import type { StoreFile } from "../core/store";

/**
 * A value that must not reach a log, an error or the browser. `String(secret)`, template literals,
 * `JSON.stringify` and `util.inspect` all give "[secret]". Only `reveal()` returns the value, and
 * it has two callers: the Authorization header here and the redactor in `engine.ts`.
 */
export class Secret {
  readonly #value: string;
  constructor(value: string) {
    this.#value = value;
  }
  reveal(): string {
    return this.#value;
  }
  toString(): string {
    return "[secret]";
  }
  toJSON(): string {
    return "[secret]";
  }
  [inspect.custom](): string {
    return "[secret]";
  }
}

export const QODER_FORWARD_API = "https://api.qoder.com/api/v1/forward";

export interface MirrorOptions {
  readonly cacheDir: string;
  /** Null runs from the cache alone: a hosted read-only build, or a machine without the token. */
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
   * One incremental pass over both sources. Idempotent. Safe to interrupt at any point.
   * Remote failures do not throw. They come back as an error code on the source's status,
   * and the cache keeps what it had. When another process holds the cache, the pass is skipped.
   */
  sync(): Promise<readonly SourceStatus[]>;
  /** Everything mirrored so far. Reads only the cache directory, so it works offline. */
  read(): Promise<RawEvidence>;
}

// ── transport ────────────────────────────────────────────────────────────────────────────────

type FailureCode = Exclude<SourceStatus["error"], null> | "not-found";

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
        await this.#sleep(Math.min(BACKOFF_CAP_MS, Math.max(exponential, retryAfterMs)));
      }
      const outcome = await this.#slot(async () => {
        try {
          const response = await this.#fetch(url, {
            method: "GET",
            headers: { authorization: `Bearer ${this.pat.reveal()}`, accept: "application/json" },
            signal: AbortSignal.timeout(TIMEOUT_MS),
          });
          if (!response.ok) {
            const hint = Number(response.headers.get("retry-after"));
            await response.body?.cancel();
            return { error: new MirrorError(codeFor(response.status), response.status, route), retryAfterMs: Number.isFinite(hint) && hint > 0 ? hint * 1000 : 0 };
          }
          const body: unknown = await response.json();
          return { body };
        } catch {
          return { error: new MirrorError("unreachable", null, route), retryAfterMs: 0 };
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

// ── cache directory ──────────────────────────────────────────────────────────────────────────

const STALE_LOCK_MS = 10 * 60_000;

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

class Cache {
  readonly root: string;
  constructor(cacheDir: string) {
    this.root = join(cacheDir, "v1");
  }

  path(...parts: string[]): string {
    return join(this.root, ...parts);
  }

  blob(id: string, sha256: string): string {
    return this.path("memory", "blobs", `${id}.${sha256}`);
  }

  sessionFile(sessionId: string, file: string): string {
    return this.path("sessions", sessionId, file);
  }

  async write(file: string, content: string): Promise<void> {
    await mkdir(dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(temp, content);
    await rename(temp, file);
  }

  async writeJson(file: string, value: unknown): Promise<void> {
    await this.write(file, JSON.stringify(value));
  }

  async readText(file: string): Promise<string | null> {
    try {
      return await readFile(file, "utf8");
    } catch {
      return null;
    }
  }

  async readJson<T>(file: string, schema: z.ZodType<T>, fallback: T): Promise<T> {
    const text = await this.readText(file);
    if (text === null) return fallback;
    try {
      const parsed = schema.safeParse(JSON.parse(text));
      return parsed.success ? parsed.data : fallback;
    } catch {
      return fallback;
    }
  }

  async exists(file: string): Promise<boolean> {
    try {
      await stat(file);
      return true;
    } catch {
      return false;
    }
  }

  /** One writer at a time: an `O_EXCL` lock file holding the pid. A lock whose process is gone, or that is old, is stale. */
  async lock(): Promise<(() => Promise<void>) | null> {
    const file = this.path("lock");
    await mkdir(this.root, { recursive: true });
    const token = `${process.pid} ${randomBytes(6).toString("hex")}`;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const handle = await open(file, "wx");
        await handle.writeFile(token);
        await handle.close();
        return async () => {
          if ((await this.readText(file)) === token) await unlink(file).catch(() => undefined);
        };
      } catch {
        if (!(await this.#isStale(file))) return null;
        await unlink(file).catch(() => undefined);
      }
    }
    return null;
  }

  async #isStale(file: string): Promise<boolean> {
    const holder = Number((await this.readText(file))?.split(" ")[0]);
    const age = await stat(file).then(
      (info) => Date.now() - info.mtimeMs,
      () => Number.POSITIVE_INFINITY,
    );
    if (age > STALE_LOCK_MS || !Number.isInteger(holder) || holder <= 0) return true;
    try {
      process.kill(holder, 0);
      return false;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ESRCH";
    }
  }

  async status(): Promise<StoredStatus> {
    const stored = await this.readJson(this.path("status.json"), statusSchema, {});
    const one = (source: SourceStatus["source"]): StoredStatus[SourceStatus["source"]] => {
      const entry = stored[source];
      return { syncedAt: (entry?.syncedAt ?? null) as Instant | null, error: entry?.error ?? null };
    };
    return { "memory-store": one("memory-store"), sessions: one("sessions") };
  }
}

function statusesOf(stored: StoredStatus, hasCredentials: boolean): readonly SourceStatus[] {
  return SOURCES.map((source) => {
    const { syncedAt, error } = stored[source];
    return { source, syncedAt, error: hasCredentials ? error : syncedAt === null ? "no-credentials" : null };
  });
}

const typeSchema = z.object({ type: z.string() });

/**
 * Events past the last one the file holds. Each page is saved before the next is asked for, so a failure
 * loses nothing already fetched. Returns whether the log itself says the session stopped: its last
 * session-level status is not `running`. A listing that says `idle` is not trusted alone, because a log
 * marked final is never fetched again.
 */
async function extendEvents(cache: Cache, transport: Transport, file: string, path: string, route: string): Promise<boolean> {
  let events = await cache.readJson(file, z.array(z.unknown()), []);
  const last = idSchema.safeParse(events.at(-1));
  if (events.length === 0) await cache.writeJson(file, events);
  for await (const page of transport.pages(path, {}, route, last.success ? last.data.id : null)) {
    if (page.length === 0) continue;
    events = [...events, ...page];
    await cache.writeJson(file, events);
  }
  const statuses = events.flatMap((event) => {
    const parsed = typeSchema.safeParse(event);
    return parsed.success && parsed.data.type.startsWith("session.status_") ? [parsed.data.type] : [];
  });
  const lastStatus = statuses.at(-1);
  return lastStatus !== undefined && lastStatus !== "session.status_running";
}

export function openMirror(options: MirrorOptions): Mirror {
  const cache = new Cache(options.cacheDir);
  const credentials = options.credentials;
  const transport =
    credentials === null
      ? null
      : new Transport(
          options.baseUrl ?? QODER_FORWARD_API,
          credentials.pat,
          options.fetch ?? fetch,
          options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
        );

  async function syncMemory(api: Transport, storeId: string): Promise<void> {
    const listPath = `/memory_stores/${storeId}/memories`;
    const listed = (await api.list(listPath, { path_prefix: "trader/" }, "/memory_stores/{store}/memories")).flatMap((item) => {
      const parsed = memoryItemSchema.safeParse(item);
      return parsed.success && SAFE_ID.test(parsed.data.id) && options.wanted(parsed.data.path) ? [parsed.data] : [];
    });
    const missing: typeof listed = [];
    for (const item of listed) if (!(await cache.exists(cache.blob(item.id, item.content_sha256)))) missing.push(item);
    await pool(missing, async (item) => {
      const body = memoryBodySchema.safeParse(await api.get(`${listPath}/${item.id}`, {}, "/memory_stores/{store}/memories/{id}"));
      if (!body.success) throw new MirrorError("unreachable", 200, "/memory_stores/{store}/memories/{id}");
      await cache.write(cache.blob(item.id, item.content_sha256), body.data.content);
    });
    await cache.writeJson(
      cache.path("memory", "index.json"),
      Object.fromEntries(listed.map((item) => [item.path, { id: item.id, sha256: item.content_sha256 }])),
    );
  }

  async function syncSessions(api: Transport): Promise<void> {
    const items = await api.list("/sessions", {}, "/sessions");
    await cache.writeJson(cache.path("sessions", "index.json"), items);
    const final: Final = await cache.readJson(cache.path("sessions", "final.json"), finalSchema, {});
    const needs = options.detailNeeds(items);
    const work: { id: string; need: DetailNeed; startedEvents: boolean }[] = [];
    for (const item of items) {
      const parsed = idSchema.safeParse(item);
      if (!parsed.success || !SAFE_ID.test(parsed.data.id)) continue;
      const id = parsed.data.id;
      const need = needs.get(id);
      if (need === undefined) continue;
      work.push({ id, need, startedEvents: await cache.exists(cache.sessionFile(id, "events.json")) });
    }

    await pool(work, async ({ id, need, startedEvents }) => {
      const done = final[id] ?? {};
      const gone = (error: unknown): boolean => error instanceof MirrorError && error.code === "not-found";
      try {
        if (need.threads && done.threads !== true) {
          const threads = await api.list(`/sessions/${id}/threads`, {}, "/sessions/{id}/threads");
          await cache.writeJson(cache.sessionFile(id, "threads.json"), threads);
          if (need.settled) done.threads = true;
        }
        let logStopped = need.settled;
        if ((need.events || startedEvents) && done.events !== true) {
          logStopped = await extendEvents(cache, api, cache.sessionFile(id, "events.json"), `/sessions/${id}/events`, "/sessions/{id}/events");
          if (need.settled && logStopped) done.events = true;
        }
        if (need.threadEvents && done.threadEvents !== true) {
          const threads = await cache.readJson(cache.sessionFile(id, "threads.json"), z.array(z.unknown()), []);
          for (const threadId of options.executorThreads(threads)) {
            if (!SAFE_ID.test(threadId)) continue;
            await extendEvents(
              cache,
              api,
              cache.sessionFile(id, `thread.${threadId}.events.json`),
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
        if (Object.keys(done).length > 0) final[id] = done;
      }
    }).finally(() => cache.writeJson(cache.path("sessions", "final.json"), final));

    const schedules = await api.list("/schedules", {}, "/schedules");
    await cache.writeJson(cache.path("schedules.json"), schedules);
  }

  async function syncSource(source: SourceStatus["source"], run: () => Promise<void>, stored: StoredStatus): Promise<void> {
    try {
      await run();
      stored[source] = { syncedAt: options.now(), error: null };
    } catch (error) {
      const code = error instanceof MirrorError && error.code !== "not-found" ? error.code : "unreachable";
      stored[source] = { syncedAt: stored[source].syncedAt, error: code };
    }
  }

  return {
    async sync() {
      const stored = await cache.status();
      if (transport === null || credentials === null) return statusesOf(stored, false);
      const release = await cache.lock();
      if (release === null) return statusesOf(stored, true);
      try {
        await syncSource("memory-store", () => syncMemory(transport, credentials.memoryStoreId), stored);
        await syncSource("sessions", () => syncSessions(transport), stored);
        await cache.writeJson(cache.path("status.json"), stored);
        return statusesOf(stored, true);
      } finally {
        await release();
      }
    },

    async read() {
      const index = await cache.readJson(cache.path("memory", "index.json"), memoryIndexSchema, {});
      const memory: StoreFile[] = [];
      for (const [path, { id, sha256 }] of Object.entries(index)) {
        const content = await cache.readText(cache.blob(id, sha256));
        if (content !== null) memory.push({ path, content });
      }
      const sessions = await cache.readJson(cache.path("sessions", "index.json"), z.array(z.unknown()), []);
      const threads = new Map<string, unknown>();
      const events = new Map<string, readonly unknown[]>();
      const threadEvents = new Map<string, Map<string, readonly unknown[]>>();
      const sessionDirs = await readdir(cache.path("sessions"), { withFileTypes: true }).catch(() => []);
      for (const dir of sessionDirs) {
        if (!dir.isDirectory()) continue;
        const id = dir.name;
        for (const file of await readdir(cache.path("sessions", id)).catch(() => [] as string[])) {
          if (file.endsWith(".tmp")) continue;
          const items = await cache.readJson(cache.sessionFile(id, file), z.array(z.unknown()), []);
          if (file === "threads.json") threads.set(id, items);
          else if (file === "events.json") events.set(id, items);
          else {
            const threadId = /^thread\.([A-Za-z0-9_-]+)\.events\.json$/.exec(file)?.[1];
            if (threadId === undefined) continue;
            const byThread = threadEvents.get(id) ?? new Map<string, readonly unknown[]>();
            byThread.set(threadId, items);
            threadEvents.set(id, byThread);
          }
        }
      }
      return {
        memory,
        runs: {
          sessions,
          threads,
          events,
          threadEvents,
          schedules: await cache.readJson(cache.path("schedules.json"), z.array(z.unknown()), []),
        },
        sources: statusesOf(await cache.status(), credentials !== null),
      };
    },
  };
}

/** `pnpm cache:prune`: deletes memory blobs the index no longer points to. Takes the writer lock. */
export async function pruneBlobs(cacheDir: string): Promise<{ readonly kept: number; readonly removed: number } | null> {
  const cache = new Cache(cacheDir);
  const release = await cache.lock();
  if (release === null) return null;
  try {
    const index = await cache.readJson(cache.path("memory", "index.json"), memoryIndexSchema, {});
    const referenced = new Set(Object.values(index).map(({ id, sha256 }) => `${id}.${sha256}`));
    let removed = 0;
    for (const file of await readdir(cache.path("memory", "blobs")).catch(() => [] as string[])) {
      if (referenced.has(file)) continue;
      await unlink(cache.path("memory", "blobs", file));
      removed += 1;
    }
    return { kept: referenced.size, removed };
  } finally {
    await release();
  }
}
