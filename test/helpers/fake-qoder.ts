import { createHash } from "node:crypto";
import type { RawEvidence } from "../../src/core/books";

export interface SentRequest {
  readonly method: string;
  readonly url: URL;
  readonly hasBody: boolean;
}

export interface World {
  readonly memories: readonly { readonly id: string; readonly path: string; readonly content: string }[];
  readonly sessions: readonly unknown[];
  readonly threads: ReadonlyMap<string, readonly unknown[]>;
  readonly events: ReadonlyMap<string, readonly unknown[]>;
  readonly threadEvents: ReadonlyMap<string, ReadonlyMap<string, readonly unknown[]>>;
  readonly schedules: readonly unknown[];
}

export interface FakeQoder {
  readonly fetch: typeof fetch;
  readonly requests: SentRequest[];
  /** Return a response to short-circuit a request, or null to serve it. */
  intercept: (url: URL, attempt: number) => Response | null;
  readonly maxInFlight: () => number;
}

/**
 * A session the fixtures hold no log for gets the shortest log a real one has: running at its start,
 * idle once its active seconds are spent. That end is the same one the readers infer without a log.
 */
function minimalLog(session: unknown): readonly unknown[] {
  const fields = session as { id: string; created_at: string; stats?: { active_seconds?: number } };
  const start = Date.parse(fields.created_at);
  const end = new Date(start + (fields.stats?.active_seconds ?? 0) * 1000).toISOString();
  return [
    { id: `${fields.id}_running`, type: "session.status_running", processed_at: fields.created_at },
    { id: `${fields.id}_idle`, type: "session.status_idle", processed_at: end, stop_reason: { type: "end_turn" } },
  ];
}

/** The fixture evidence as a live Forward API would serve it: `{ data, first_id, last_id, has_more }` pages. */
export function worldFrom(evidence: RawEvidence): World {
  const asArray = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
  const events = new Map(evidence.runs.events);
  for (const session of evidence.runs.sessions) {
    const id = idOf(session, 0);
    if (!events.has(id)) events.set(id, minimalLog(session));
  }
  return {
    memories: evidence.memory.map((file, index) => ({ id: `mem_${String(index).padStart(4, "0")}`, path: file.path, content: file.content })),
    sessions: evidence.runs.sessions,
    threads: new Map([...evidence.runs.threads].map(([id, body]) => [id, asArray(body)])),
    events,
    threadEvents: evidence.runs.threadEvents,
    schedules: evidence.runs.schedules,
  };
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function idOf(item: unknown, fallback: number): string {
  return typeof item === "object" && item !== null && "id" in item && typeof item.id === "string" ? item.id : `item_${fallback}`;
}

function page(items: readonly unknown[], url: URL): Response {
  const limit = Number(url.searchParams.get("limit") ?? "100");
  const after = url.searchParams.get("after_id");
  const start = after === null ? 0 : items.findIndex((item, index) => idOf(item, index) === after) + 1;
  const data = items.slice(start, start + limit);
  return Response.json({
    data,
    first_id: data.length === 0 ? null : idOf(data[0], start),
    last_id: data.length === 0 ? null : idOf(data[data.length - 1], start + data.length - 1),
    has_more: start + limit < items.length,
  });
}

export function fakeQoder(world: World): FakeQoder {
  const requests: SentRequest[] = [];
  const attempts = new Map<string, number>();
  let inFlight = 0;
  let maxInFlight = 0;
  const fake: FakeQoder = {
    requests,
    intercept: () => null,
    maxInFlight: () => maxInFlight,
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      requests.push({ method: init?.method ?? "GET", url, hasBody: init?.body !== undefined && init.body !== null });
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        await new Promise((resolve) => setTimeout(resolve, 1));
        const key = url.toString();
        const attempt = (attempts.get(key) ?? 0) + 1;
        attempts.set(key, attempt);
        const intercepted = fake.intercept(url, attempt);
        if (intercepted !== null) return intercepted;
        return serve(world, url);
      } finally {
        inFlight -= 1;
      }
    },
  };
  return fake;
}

function serve(world: World, url: URL): Response {
  const path = url.pathname.replace(/^\/api\/v1\/forward/, "");
  let match: RegExpExecArray | null;
  if ((match = /^\/memory_stores\/[^/]+\/memories$/.exec(path)) !== null) {
    const prefix = url.searchParams.get("path_prefix") ?? "";
    return page(
      world.memories
        .filter((memory) => memory.path.startsWith(prefix))
        .map((memory) => ({ id: memory.id, path: memory.path, content_sha256: sha256(memory.content), content_size_bytes: memory.content.length })),
      url,
    );
  }
  if ((match = /^\/memory_stores\/[^/]+\/memories\/([^/]+)$/.exec(path)) !== null) {
    const memory = world.memories.find((candidate) => candidate.id === match?.[1]);
    return memory === undefined ? new Response("{}", { status: 404 }) : Response.json({ ...memory, content_sha256: sha256(memory.content) });
  }
  if (path === "/sessions") return page(world.sessions, url);
  if (path === "/schedules") return page(world.schedules, url);
  if ((match = /^\/sessions\/([^/]+)\/threads$/.exec(path)) !== null) return page(world.threads.get(match[1] ?? "") ?? [], url);
  if ((match = /^\/sessions\/([^/]+)\/events$/.exec(path)) !== null) return page(world.events.get(match[1] ?? "") ?? [], url);
  if ((match = /^\/sessions\/([^/]+)\/threads\/([^/]+)\/events$/.exec(path)) !== null) {
    return page(world.threadEvents.get(match[1] ?? "")?.get(match[2] ?? "") ?? [], url);
  }
  return new Response("{}", { status: 404 });
}
