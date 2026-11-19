/**
 * The engine: the one object a shell needs. The HTTP server and the export command are both
 * about fifteen lines on top of it (see `usage.ts`).
 *
 * Behind `openEngine` sit the mirror, the readers, the books, the twelve derivations, redaction
 * and the refresh cadence. In front of it are two methods and a loop.
 *
 * State and who writes it:
 *   cache directory   written by the mirror only
 *   current Published written by `refresh` only, swapped as one reference
 * A request handler reads `current()` and never waits on Qoder.
 */

import type { ResourcePath } from "../contract/dashboard";
import type { Instant } from "../contract/time";
import type { TradingConfig } from "../core/config";
import type { Secret } from "./mirror";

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
}

/**
 * A set of serialised, redacted resources. The constructor is private to this module, so the only
 * way to obtain bytes a server may send is through `publish`, which redacts.
 */
export class Published {
  private constructor() {
    throw new Error("not implemented");
  }
  /** Changes exactly when any resource's bytes change. */
  get etag(): string {
    throw new Error("not implemented");
  }
  get generatedAt(): Instant {
    throw new Error("not implemented");
  }
  paths(): readonly ResourcePath[] {
    throw new Error("not implemented");
  }
  /** Null for an unknown path. The argument is a plain string because it comes from a URL. */
  get(path: string): { readonly body: Uint8Array<ArrayBuffer>; readonly etag: string } | null {
    throw new Error("not implemented");
  }
}

export interface Engine {
  /**
   * The latest publication. Synchronous and never throws. Before the first refresh completes it
   * is built from whatever the cache directory already holds, or is an empty dashboard.
   */
  current(): Published;
  /**
   * sync → read → openBooks → deriveDashboard → publish, then swap `current`.
   * Single-flight: concurrent callers share one pass. If the pass fails at any step the previous
   * publication stays current and the failure shows as a source status in the next one.
   */
  refresh(): Promise<Published>;
  /**
   * Refreshes until aborted. The interval comes from the schedules Qoder reports: 30 s while a
   * session is running or a trader schedule is due within ten minutes, five minutes otherwise.
   * No market hours are hard-coded.
   */
  run(signal: AbortSignal): Promise<void>;
}

export function openEngine(options: EngineOptions): Promise<Engine> {
  // mirror = openMirror({ cacheDir, credentials: qoder && { pat, memoryStoreId: config.qoder.memoryStoreId }, now,
  //                       wanted:      isMirrored,                                              // core/store.ts
  //                       detailNeeds: (sessions) => detailNeeds(sessions, config.calendar) })  // core/runs.ts
  // first publication from mirror.read() alone, so a cold start with a warm cache shows data at once
  throw new Error("not implemented");
}

// ── exported so tests reach them ─────────────────────────────────────────────────────────────

/**
 * 1. Walk every string leaf of each resource before serialising (so a number such as an epoch
 *    timestamp or a dollar figure is never touched and the JSON stays valid).
 *    - token: replace any occurrence with "[redacted]"
 *    - account id: replace occurrences that have no digit on either side with "••" + last two
 *    `UntrustedJson` leaves are strings too, so a decision's `data` is covered.
 * 2. Set `dashboard.account.label` to "Paper ••<last two>".
 * 3. Serialise, then scan the bytes with the same two rules. A resource that still matches is
 *    not published: `refresh` rejects and `current` is unchanged.
 */
export function publish(/* dashboard, decisionPages, secrets */): Published {
  throw new Error("not implemented");
}

/**
 * Reads QODER_PAT, TRADING_REPO_DIR (default `../qoder-moomoo-trading-hackathon`) and DASHBOARD_CACHE_DIR
 * (default `.cache/qoder`) from the environment, loaded from `.env` by `node --env-file-if-exists`.
 * When QODER_PAT is absent it falls back to the trading repo's `.env`, read here and nowhere else, never logged.
 * Reads the account id from the trading repo's `config/account.json`. Wraps both secrets before anything
 * else can see them. The trading config is the pin from `./pin`.
 */
export function engineOptionsFromEnv(env: Readonly<Record<string, string | undefined>>): EngineOptions {
  throw new Error("not implemented");
}
