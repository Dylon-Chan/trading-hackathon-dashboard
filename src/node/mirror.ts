/**
 * A local, verbatim mirror of the parts of Qoder the dashboard reads.
 *
 * Owns: the Forward API's paging and auth, rate and retry behaviour, what "changed" means for
 * each collection, and the cache directory. It stores response bodies as received and parses
 * nothing. Two callbacks from `core/` tell it which paths and which sessions are worth fetching.
 * Because the bytes are kept raw, a parser fix for a new data defect re-reads the cache and
 * needs no refetch.
 *
 * Only GET is ever sent. There is no method parameter anywhere in this module.
 *
 * Cache layout (all writes are temp-file-then-rename, index files last):
 *
 *   <cacheDir>/v1/
 *     memory/index.json               path → { id, contentSha256, fetchedAt }
 *     memory/blobs/<id>.<sha256>      content, never rewritten
 *     sessions/index.json             id → latest list item, plus which details are final
 *     sessions/<id>/threads.json
 *     sessions/<id>/events.jsonl      append-only, with the last event id as the paging cursor
 *     sessions/<id>/thread.<thread>.events.jsonl   the same, per Executor thread
 *     schedules.json
 *     status.json                     per-source syncedAt and last error code
 *
 * Blobs are immutable and named by content hash, event logs only append past a cursor read from
 * the file, and an index is always a complete replacement built from an API list response.
 * One writer at a time holds the cache directory.
 */

import type { SourceStatus } from "../contract/dashboard";
import type { Instant } from "../contract/time";
import type { RawEvidence } from "../core/books";
import type { DetailNeed } from "../core/runs";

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
}

export interface MirrorOptions {
  readonly cacheDir: string;
  /** Null runs from the cache alone: a hosted read-only build, or a machine without the token. */
  readonly credentials: { readonly pat: Secret; readonly memoryStoreId: string } | null;
  /** From `core/store.ts`. A path that is not wanted is never downloaded. */
  readonly wanted: (path: string) => boolean;
  /** From `core/runs.ts`. */
  readonly detailNeeds: (sessions: readonly unknown[]) => ReadonlyMap<string, DetailNeed>;
  readonly now: () => Instant;
  /** Injected in tests. Defaults to global fetch. */
  readonly fetch?: typeof fetch;
}

export interface Mirror {
  /**
   * One incremental pass over both sources. Idempotent. Safe to interrupt at any point.
   * Remote failures do not throw. They come back as an error code on the source's status,
   * and the cache keeps what it had.
   */
  sync(): Promise<readonly SourceStatus[]>;
  /** Everything mirrored so far. Reads only the cache directory, so it works offline. */
  read(): Promise<RawEvidence>;
}

export function openMirror(options: MirrorOptions): Mirror {
  // sync, memory store:
  //   list   GET /memory_stores/{store}/memories?limit=100&path_prefix=trader/   (3 pages today)
  //   for each item where wanted(path): fetch `GET /memory_stores/{store}/memories/{id}` when the path is
  //     not cached or the item's `content_sha256` differs from the index's
  //   paths gone from the list are dropped from the index (blobs stay until `pnpm cache:prune`)
  //
  // sync, sessions:
  //   list   GET /sessions?limit=100, newest first. Stop at the first page where every item is
  //          already indexed as settled. Every tenth sync walks all pages, because credits on an
  //          idle session can still move while its sandbox is alive.
  //   needs  = detailNeeds(all indexed list items)
  //   threads: fetch when needed and not final. Mark final when need.settled.
  //   events : fetch `?limit=100&after_id=<cursor>` until has_more is false, append, mark final when need.settled.
  //   thread events: for each Executor thread of a session whose need.threadEvents is set, the same against
  //            `GET /sessions/{id}/threads/{thread_id}/events`, stored as `sessions/<id>/thread.<thread_id>.events.jsonl`.
  //            `updated_at` and `duration_seconds` drift on idle sessions and are never used as a cache key.
  //   schedules: GET /schedules?limit=100, replaced whole each sync (upcoming_runs_at changes).
  //
  // transport: at most 4 requests in flight, retry 429 and 5xx with backoff and jitter, 20 s timeout.
  //   Errors carry a status and a path template and nothing from the request headers.
  throw new Error("not implemented");
}
