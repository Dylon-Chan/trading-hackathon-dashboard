/**
 * The engine: the one object a shell needs. The HTTP server and the export command are both
 * a few lines on top of it.
 *
 * Behind `openEngine` sit the mirror, the readers, the books, the twelve derivations, redaction
 * and the refresh cadence. In front of it are two methods and a loop.
 *
 * State and who writes it:
 *   cache directory   written by the mirror only, through `fileStore`, while this engine holds the writer lease
 *   current Published written by `refresh` only, swapped as one reference
 * A request handler reads `current()` and never waits on Qoder.
 */

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { z } from "zod";
import type { Instant } from "../contract/time";
import { openBooks, type Books, type RawEvidence } from "../core/books";
import { refreshInterval } from "../core/cadence";
import { readTradingConfig, type TradingConfig } from "../core/config";
import { detailNeeds, executorThreadIds } from "../core/runs";
import { isMirrored } from "../core/store";
import { openMirror } from "../portable/mirror";
import { pinnedConfigFile } from "../portable/pin";
import { Published, PublishRefused } from "../portable/publish";
import { Secret } from "../portable/secret";
import { fileStore } from "./file-store";

export interface EngineOptions {
  /** The only directory written at run time. */
  readonly cacheDir: string;
  /**
   * Null serves the cache as it is and never calls Qoder. The memory store id is `config.qoder.memoryStoreId`,
   * so the token is all the dashboard needs.
   */
  readonly qoder: { readonly pat: Secret } | null;
  /**
   * The paper account id, read at start from the trading repo's `config/account.json`. Used only in the
   * redactor, never stored in a committed file or shown. Null masks structurally only and logs one warning at start.
   */
  readonly accountId: Secret | null;
  readonly config: TradingConfig;
  /** Injected in tests. */
  readonly now?: () => Instant;
  readonly fetch?: typeof fetch;
  /** Where the engine reports, one fixed line at a time. Never handed a secret. */
  readonly log?: (line: string) => void;
}

export interface Engine {
  /**
   * The latest publication. Synchronous and never throws. Before the first refresh completes it
   * is built from whatever the cache directory already holds, or is an empty dashboard.
   */
  current(): Published;
  /**
   * sync → read → openBooks → deriveDashboard → publish, then swap `current`. While another process
   * holds the writer lease, the sync is skipped and the cache is read as that writer left it.
   * Single-flight: concurrent callers share one pass. If the pass fails at any step the previous
   * publication stays current and the failure shows as a source status in the next one.
   */
  refresh(): Promise<Published>;
  /** Refreshes until aborted, at the cadence `refreshInterval` gives. */
  run(signal: AbortSignal): Promise<void>;
}

/** A cold sync with retries can run for minutes. A crashed engine's lease goes stale after this. */
const WRITER_LEASE_MS = 10 * 60_000;

const EMPTY_EVIDENCE: RawEvidence = {
  memory: [],
  runs: { sessions: [], threads: new Map(), events: new Map(), threadEvents: new Map(), schedules: [] },
  sources: [
    { source: "memory-store", syncedAt: null, error: null },
    { source: "sessions", syncedAt: null, error: null },
  ],
};

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        done();
      },
      { once: true },
    );
  });
}

export async function openEngine(options: EngineOptions): Promise<Engine> {
  const { config } = options;
  const now = options.now ?? ((): Instant => Date.now() as Instant);
  const log = options.log ?? ((line: string) => console.log(line));
  const mirror = openMirror({
    store: fileStore(options.cacheDir),
    credentials: options.qoder === null ? null : { pat: options.qoder.pat, memoryStoreId: config.qoder.memoryStoreId },
    wanted: isMirrored,
    detailNeeds: (sessions) => detailNeeds(sessions, config),
    executorThreads: (threads) => executorThreadIds(threads, config),
    now,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
  });
  const secrets = { token: options.qoder?.pat ?? null, accountId: options.accountId };
  if (options.accountId === null) log("dashboard: no paper account id found, so published text is masked structurally only");
  if (options.qoder === null) log("dashboard: no QODER_PAT, serving the cache without syncing");

  const build = async (raw: RawEvidence): Promise<{ published: Published; books: Books }> => {
    const books = openBooks(raw, config, now());
    return { published: await Published.fromBooks(books, secrets), books };
  };

  let state: { published: Published; books: Books };
  try {
    state = await build(await mirror.read());
  } catch (error) {
    log(`dashboard: the cached data could not be published (${error instanceof PublishRefused ? error.message : "unreadable cache"}), starting empty`);
    state = await build(EMPTY_EVIDENCE);
  }
  let inflight: Promise<Published> | null = null;

  const refresh = (): Promise<Published> => {
    inflight ??= (async () => {
      try {
        const writer = options.qoder === null ? null : await mirror.writer(WRITER_LEASE_MS);
        try {
          await writer?.sync();
        } finally {
          await writer?.release();
        }
        state = await build(await mirror.read());
        return state.published;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  };

  return {
    current: () => state.published,
    refresh,
    async run(signal) {
      while (!signal.aborted) {
        try {
          await refresh();
        } catch (error) {
          log(`dashboard: refresh failed, keeping the previous publication (${error instanceof PublishRefused ? error.message : "internal error"})`);
        }
        await sleep(refreshInterval(state.books, now()), signal);
      }
    },
  };
}

const accountFileSchema = z.object({ account_id: z.union([z.string().min(1), z.number().int()]).transform(String) });

function nonEmpty(value: string | undefined): string | null {
  return value === undefined || value.trim() === "" ? null : value.trim();
}

/**
 * Reads QODER_PAT, TRADING_REPO_DIR (default `../qoder-moomoo-trading-hackathon`) and DASHBOARD_CACHE_DIR
 * (default `.cache/qoder`) from the environment, loaded from `.env` by `node --env-file-if-exists`.
 * When QODER_PAT is absent or empty it falls back to the trading repo's `.env`, read here and nowhere else.
 * Reads the account id from the trading repo's `config/account.json`. Wraps both secrets before anything
 * else can see them. The trading config is the pin from `./pin`.
 */
export function engineOptionsFromEnv(env: Readonly<Record<string, string | undefined>>, log?: (line: string) => void): EngineOptions {
  const tradingRepo = resolve(nonEmpty(env["TRADING_REPO_DIR"]) ?? "../qoder-moomoo-trading-hackathon");
  const readText = (path: string): string | null => {
    try {
      return readFileSync(join(tradingRepo, path), "utf8");
    } catch {
      return null;
    }
  };
  const tradingEnv = readText(".env");
  const pat = nonEmpty(env["QODER_PAT"]) ?? (tradingEnv === null ? null : nonEmpty(parseEnv(tradingEnv)["QODER_PAT"]));
  const accountText = readText("config/account.json");
  let accountId: string | null = null;
  try {
    const parsed = accountFileSchema.safeParse(accountText === null ? null : JSON.parse(accountText));
    accountId = parsed.success ? parsed.data.account_id : null;
  } catch {
    accountId = null;
  }
  return {
    cacheDir: resolve(nonEmpty(env["DASHBOARD_CACHE_DIR"]) ?? ".cache/qoder"),
    qoder: pat === null ? null : { pat: new Secret(pat) },
    accountId: accountId === null ? null : new Secret(accountId),
    config: readTradingConfig(pinnedConfigFile),
    ...(log === undefined ? {} : { log }),
  };
}
