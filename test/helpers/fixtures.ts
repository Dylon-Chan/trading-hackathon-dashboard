import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { SourceStatus } from "../../src/contract/dashboard";
import { instantFromIso, type Instant } from "../../src/contract/time";
import type { RawEvidence } from "../../src/core/books";
import { readTradingConfig, type TradingConfig } from "../../src/core/config";

export const fixturesDir = fileURLToPath(new URL("../fixtures", import.meta.url));
const pinPath = fileURLToPath(new URL("../../trading-config.pin.json", import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]))
    .sort();
}

/** Every file under a fixture folder, with its path relative to that folder and its text. */
export function readFixtureFolder(folder: string): readonly { readonly path: string; readonly content: string }[] {
  const root = join(fixturesDir, folder);
  return walk(root).map((file) => ({ path: relative(root, file), content: readFileSync(file, "utf8") }));
}

/** The 19 Nov Memory Store export as the mirror lists it: paths start with `trader/`. */
export function storeFixture(): readonly { readonly path: string; readonly content: string }[] {
  return readFixtureFolder("store-2026-11-19");
}

export const CAPTURED_SESSIONS = ["wd_last", "entry_with_executor", "spy_close", "terminated"] as const;

function json(path: string): unknown {
  return JSON.parse(readFileSync(join(fixturesDir, "qoder", path), "utf8")) as unknown;
}

function list(path: string): readonly unknown[] {
  const value = json(path);
  if (!Array.isArray(value)) throw new Error(`${path} is not an array`);
  return value;
}

export interface CapturedSession {
  readonly id: string;
  readonly threads: readonly { readonly id: string; readonly name: string }[];
  readonly events: readonly unknown[];
  /** Thread events by thread id. The fixture files are named by thread name. */
  readonly threadEvents: ReadonlyMap<string, readonly unknown[]>;
}

export function capturedSession(name: (typeof CAPTURED_SESSIONS)[number]): CapturedSession {
  const session = json(`${name}/session.json`) as { id: string };
  const threads = list(`${name}/threads.json`) as { id: string; name: string }[];
  const threadEvents = new Map<string, readonly unknown[]>();
  for (const thread of threads) {
    try {
      threadEvents.set(thread.id, list(`${name}/thread.${thread.name}.events.json`));
    } catch {
      // The coordinator thread has no file of its own: its events are the session's events.
    }
  }
  return { id: session.id, threads, events: list(`${name}/events.json`), threadEvents };
}

export function at(iso: string): Instant {
  const instant = instantFromIso(iso);
  if (instant === null) throw new Error(`bad instant ${iso}`);
  return instant;
}

export function pinnedConfig(): TradingConfig {
  return readTradingConfig(JSON.parse(readFileSync(pinPath, "utf8")) as unknown);
}

export const SYNCED_AT = at("2026-11-19T03:50:00Z");

export function healthySources(syncedAt: Instant = SYNCED_AT): readonly SourceStatus[] {
  return [
    { source: "memory-store", syncedAt, error: null },
    { source: "sessions", syncedAt, error: null },
  ];
}

/** The store export plus the captured Qoder sessions, shaped as `mirror.read()` returns them. */
export function fixtureEvidence(options: { readonly sources?: readonly SourceStatus[] } = {}): RawEvidence {
  const captured = CAPTURED_SESSIONS.map(capturedSession);
  return {
    memory: storeFixture(),
    runs: {
      sessions: list("sessions.json"),
      threads: new Map(captured.map((session) => [session.id, session.threads])),
      events: new Map(captured.map((session) => [session.id, session.events])),
      threadEvents: new Map(captured.map((session) => [session.id, session.threadEvents])),
      schedules: list("schedules.json"),
    },
    sources: options.sources ?? healthySources(),
  };
}

export const EMPTY_EVIDENCE: RawEvidence = {
  memory: [],
  runs: { sessions: [], threads: new Map(), events: new Map(), threadEvents: new Map(), schedules: [] },
  sources: healthySources(),
};
