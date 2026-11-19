/**
 * The hosted data service: one request handler that answers `dashboard.json` and
 * `decisions/<date>.json` from a `CacheStore`, and refreshes the store from Qoder when a request
 * finds the publication due. No timer, no process and no disk: the host calls the handler per
 * request and keeps the store. This file is the entry of `pnpm build:function`.
 *
 * Store keys, besides the mirror's `v1/` layout:
 *
 *   live/v1/manifest        { dueAt, resources: path → etag }, written last, so a reader never sees
 *                           a manifest whose bodies are missing
 *   live/v1/body/<etag>     one resource's bytes, keyed by content. The bodies of the previous
 *                           manifest stay one more refresh, for a reader that read it just before.
 */

import { z } from "zod";
import type { Instant } from "../contract/time";
import { openBooks } from "../core/books";
import { refreshInterval } from "../core/cadence";
import { readTradingConfig } from "../core/config";
import { detailNeeds, executorThreadIds } from "../core/runs";
import { isMirrored } from "../core/store";
import { openMirror } from "./mirror";
import { pinnedConfigFile } from "./pin";
import { Published, PublishRefused } from "./publish";
import { Secret } from "./secret";
import type { CacheStore } from "./store";

export { memoryStore, type CacheStore, type Lease } from "./store";

export interface LiveHandlerOptions {
  /** The Qoder personal access token, from the host's secret store. */
  readonly pat: string;
  /** The paper account id to mask in published text. Null leaves it unmasked in agent text, and the account label reads "Paper". */
  readonly accountId: string | null;
  readonly store: CacheStore;
  /** Wall-clock budget for one invocation, store time included. Keep it a few seconds under the host's time limit. Default 20 000. */
  readonly budgetMs?: number;
  /** The `access-control-allow-origin` to send. Null, the default, sends none: the page and the data share an origin. */
  readonly allowOrigin?: string | null;
  /** When the host offers it, a stale request is answered at once and the refresh finishes after the response. */
  readonly waitUntil?: (work: Promise<unknown>) => void;
  readonly now?: () => number;
  /** Defaults to the global fetch. */
  readonly fetch?: typeof fetch;
}

const DEFAULT_BUDGET_MS = 20_000;
/** How long the writer lease outlives the budget, for the store operations still in flight at the deadline. */
const LEASE_MARGIN_MS = 10_000;
/** How long a failed refresh waits before the next request tries again. */
const RETRY_AFTER_FAILURE_MS = 60_000;
const MANIFEST = "live/v1/manifest";
const BODIES = "live/v1/body/";
const RESOURCE = /(?:^|\/)(dashboard\.json|decisions\/\d{4}-\d{2}-\d{2}\.json)$/;

const manifestSchema = z.object({ dueAt: z.number(), resources: z.record(z.string(), z.string().regex(/^"[0-9a-f]{32}"$/)) });
type Manifest = z.infer<typeof manifestSchema>;

const bodyKey = (etag: string): string => `${BODIES}${etag.slice(1, -1)}`;

/** Every answer that is not a resource. The body names the code and nothing else. */
const FAILURES = {
  "method-not-allowed": { status: 405, headers: { allow: "GET" } },
  "not-found": { status: 404, headers: {} },
  syncing: { status: 503, headers: { "retry-after": "5" } },
  "publish-refused": { status: 500, headers: {} },
  internal: { status: 500, headers: {} },
} as const satisfies Record<string, { readonly status: number; readonly headers: Readonly<Record<string, string>> }>;
type Failure = keyof typeof FAILURES;

type Refresh =
  | { readonly kind: "published"; readonly published: Published }
  | { readonly kind: "already-fresh"; readonly manifest: Manifest }
  | { readonly kind: "busy" }
  | { readonly kind: "out-of-time" }
  | { readonly kind: "failed"; readonly failure: Failure };

export function createLiveHandler(options: LiveHandlerOptions): (request: Request) => Promise<Response> {
  if (options.pat.trim() === "") throw new TypeError("createLiveHandler: pat is empty. Set the QODER_PAT secret.");
  const budgetMs = options.budgetMs ?? DEFAULT_BUDGET_MS;
  if (!(budgetMs > 0 && Number.isFinite(budgetMs))) throw new TypeError("createLiveHandler: budgetMs must be a positive number of milliseconds.");
  const { store } = options;
  const config = readTradingConfig(pinnedConfigFile);
  const clock = options.now ?? (() => Date.now());
  const now = (): Instant => clock() as Instant;
  const pat = new Secret(options.pat.trim());
  const accountId = options.accountId?.trim() ?? "";
  const secrets = { token: pat, accountId: accountId === "" ? null : new Secret(accountId) };
  const cors: Readonly<Record<string, string>> =
    options.allowOrigin === null || options.allowOrigin === undefined ? {} : { "access-control-allow-origin": options.allowOrigin, "access-control-expose-headers": "etag" };
  const mirror = openMirror({
    store,
    credentials: { pat, memoryStoreId: config.qoder.memoryStoreId },
    wanted: isMirrored,
    detailNeeds: (sessions) => detailNeeds(sessions, config),
    executorThreads: (threads) => executorThreadIds(threads, config),
    now,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
  });

  async function readManifest(): Promise<Manifest | null> {
    const text = await store.read(MANIFEST);
    if (text === null) return null;
    try {
      const parsed = manifestSchema.safeParse(JSON.parse(text));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  /** Old bodies are removed only while there is time. A later publication removes what this one left. */
  async function savePublication(published: Published, dueAt: number, previous: Manifest | null, deadline: number): Promise<void> {
    const resources: Record<string, string> = {};
    const held = new Set(await store.list(BODIES));
    const decoder = new TextDecoder();
    const writes: Promise<void>[] = [];
    for (const path of published.paths()) {
      const resource = published.get(path);
      if (resource === null) continue;
      resources[path] = resource.etag;
      if (!held.has(bodyKey(resource.etag))) writes.push(store.write(bodyKey(resource.etag), decoder.decode(resource.body)));
    }
    await Promise.all(writes);
    await store.write(MANIFEST, JSON.stringify({ dueAt, resources } satisfies Manifest));
    if (Date.now() >= deadline) return;
    const keep = new Set([...Object.values(resources), ...Object.values(previous?.resources ?? {})].map(bodyKey));
    await Promise.all([...held].filter((key) => !keep.has(key)).map((key) => store.remove(key).catch(() => undefined)));
  }

  /**
   * One refresh under the writer lease. Checks freshness again once it holds the lease, so a request that
   * queued behind another refresh does not repeat it. The sync and the read stop at `deadline` and keep
   * what they did, the sync in the store and the read in the mirror, so the next request continues.
   * A read that finished in time is always published.
   */
  async function refresh(deadline: number): Promise<Refresh> {
    const writer = await mirror.writer(budgetMs + LEASE_MARGIN_MS);
    if (writer === null) return { kind: "busy" };
    let previous: Manifest | null = null;
    try {
      previous = await readManifest();
      if (previous !== null && previous.dueAt > now()) return { kind: "already-fresh", manifest: previous };
      const { complete } = await writer.sync(deadline - Date.now());
      if (!complete) return { kind: "out-of-time" };
      const evidence = await mirror.read(deadline - Date.now());
      if (evidence === null) return { kind: "out-of-time" };
      const at = now();
      const books = openBooks(evidence, config, at);
      const published = await Published.fromBooks(books, secrets);
      await savePublication(published, at + refreshInterval(books, at), previous, deadline);
      return { kind: "published", published };
    } catch (error) {
      if (previous !== null) await store.write(MANIFEST, JSON.stringify({ ...previous, dueAt: now() + RETRY_AFTER_FAILURE_MS } satisfies Manifest)).catch(() => undefined);
      return { kind: "failed", failure: error instanceof PublishRefused ? "publish-refused" : "internal" };
    } finally {
      await writer.release();
    }
  }

  let inflight: Promise<Refresh> | null = null;
  const refreshOnce = (deadline: number): Promise<Refresh> => {
    inflight ??= refresh(deadline)
      .catch((): Refresh => ({ kind: "failed", failure: "internal" }))
      .finally(() => {
        inflight = null;
      });
    return inflight;
  };

  const json = (failure: Failure): Response =>
    new Response(JSON.stringify({ error: failure }), {
      status: FAILURES[failure].status,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...FAILURES[failure].headers, ...cors },
    });

  const resource = (request: Request, body: () => Promise<string | Uint8Array<ArrayBuffer> | null>, etag: string): Promise<Response> => {
    const headers = { "cache-control": "no-cache", etag, ...cors };
    const held = (request.headers.get("if-none-match") ?? "").split(",").map((tag) => tag.trim().replace(/^W\//, ""));
    if (held.includes(etag) || held.includes("*")) return Promise.resolve(new Response(null, { status: 304, headers }));
    return body().then((bytes) => (bytes === null ? json("syncing") : new Response(bytes, { status: 200, headers: { "content-type": "application/json; charset=utf-8", ...headers } })));
  };

  const fromManifest = (request: Request, manifest: Manifest, path: string): Promise<Response> => {
    const etag = manifest.resources[path];
    return etag === undefined ? Promise.resolve(json("not-found")) : resource(request, () => store.read(bodyKey(etag)), etag);
  };

  const fromPublished = (request: Request, published: Published, path: string): Promise<Response> => {
    const found = published.get(path);
    return found === null ? Promise.resolve(json("not-found")) : resource(request, () => Promise.resolve(found.body), found.etag);
  };

  return async (request) => {
    const deadline = Date.now() + budgetMs;
    try {
      if (request.method !== "GET") return json("method-not-allowed");
      const path = RESOURCE.exec(new URL(request.url).pathname)?.[1];
      if (path === undefined) return json("not-found");
      const last = await readManifest();
      if (last !== null && last.dueAt > now()) return await fromManifest(request, last, path);
      if (last !== null && options.waitUntil !== undefined) {
        options.waitUntil(refreshOnce(deadline));
        return await fromManifest(request, last, path);
      }
      const outcome = await refreshOnce(deadline);
      switch (outcome.kind) {
        case "published":
          return await fromPublished(request, outcome.published, path);
        case "already-fresh":
          return await fromManifest(request, outcome.manifest, path);
        case "busy":
        case "out-of-time":
          return last === null ? json("syncing") : await fromManifest(request, last, path);
        case "failed":
          return last === null ? json(outcome.failure) : await fromManifest(request, last, path);
        default: {
          const unhandled: never = outcome;
          return unhandled;
        }
      }
    } catch {
      return json("internal");
    }
  };
}
