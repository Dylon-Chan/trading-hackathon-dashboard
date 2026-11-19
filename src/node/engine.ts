/**
 * The engine: the one object a shell needs. The HTTP server and the export command are both
 * a few lines on top of it.
 *
 * Behind `openEngine` sit the mirror, the readers, the books, the twelve derivations, redaction
 * and the refresh cadence. In front of it are two methods and a loop.
 *
 * State and who writes it:
 *   cache directory   written by the mirror only
 *   current Published written by `refresh` only, swapped as one reference
 * A request handler reads `current()` and never waits on Qoder.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { z } from "zod";
import { decisionsPath, type Dashboard, type DecisionPage, type ResourcePath } from "../contract/dashboard";
import type { Instant } from "../contract/time";
import { openBooks, type Books, type RawEvidence } from "../core/books";
import { readTradingConfig, type TradingConfig } from "../core/config";
import { deriveDashboard } from "../core/features";
import { detailNeeds, executorThreadIds } from "../core/runs";
import { isMirrored } from "../core/store";
import { openMirror, Secret } from "./mirror";
import { pinnedConfigFile } from "./pin";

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

interface Resource {
  readonly body: Uint8Array<ArrayBuffer>;
  readonly etag: string;
}

/** Thrown when a secret survives redaction. Names the resource, never the value. */
export class PublishRefused extends Error {}

const REDACTED_TOKEN = "[redacted]";

function digest(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex").slice(0, 32);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The two rules every check in this repo uses: the token anywhere, and the account id where no digit
 * touches it on either side (so an epoch timestamp that happens to contain those digits is not a match).
 */
export class SecretMatcher {
  readonly #token: string | null;
  readonly #accountId: string | null;
  readonly #account: RegExp | null;

  constructor(secrets: { readonly token: Secret | null; readonly accountId: Secret | null }) {
    this.#token = secrets.token?.reveal() || null;
    this.#accountId = secrets.accountId?.reveal() || null;
    this.#account = this.#accountId === null ? null : new RegExp(`(?<![0-9])${escapeRegExp(this.#accountId)}(?![0-9])`, "g");
  }

  /** "••" and the last two digits, as the account is labelled. */
  get mask(): string | null {
    return this.#accountId === null ? null : `••${this.#accountId.slice(-2)}`;
  }

  redact(text: string): string {
    let out = text;
    if (this.#token !== null) out = out.split(this.#token).join(REDACTED_TOKEN);
    if (this.#account !== null && this.mask !== null) out = out.replace(this.#account, this.mask);
    return out;
  }

  /** Which secrets the text still holds. */
  found(text: string): readonly ("token" | "account id")[] {
    const found: ("token" | "account id")[] = [];
    if (this.#token !== null && text.includes(this.#token)) found.push("token");
    if (this.#account !== null) {
      this.#account.lastIndex = 0;
      if (this.#account.test(text)) found.push("account id");
      this.#account.lastIndex = 0;
    }
    return found;
  }
}

function redactTree(value: unknown, matcher: SecretMatcher): unknown {
  if (typeof value === "string") return matcher.redact(value);
  if (Array.isArray(value)) return value.map((item) => redactTree(item, matcher));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactTree(item, matcher)]));
  }
  return value;
}

/**
 * A set of serialised, redacted resources. The constructor is private, so the only way to obtain
 * bytes a server may send is `Published.publish`, which redacts.
 */
export class Published {
  readonly #resources: ReadonlyMap<ResourcePath, Resource>;
  readonly #etag: string;
  readonly #generatedAt: Instant;

  private constructor(resources: ReadonlyMap<ResourcePath, Resource>, generatedAt: Instant) {
    this.#resources = resources;
    this.#generatedAt = generatedAt;
    this.#etag = `"${digest([...resources].map(([path, resource]) => `${path} ${resource.etag}`).join("\n"))}"`;
  }

  /**
   * 1. Walk every string leaf of each resource before serialising (so a number such as an epoch
   *    timestamp or a dollar figure is never touched and the JSON stays valid).
   *    - token: replace any occurrence with "[redacted]"
   *    - account id: replace occurrences that have no digit on either side with "••" + last two
   *    `UntrustedJson` leaves are strings too, so a decision's `data` is covered.
   * 2. Set `dashboard.account.label` to "Paper ••<last two>".
   * 3. Serialise, then scan the bytes with the same two rules. A resource that still matches is
   *    not published: this throws `PublishRefused` and nothing is returned.
   */
  static publish(
    dashboard: Dashboard,
    decisionPages: readonly DecisionPage[],
    secrets: { readonly token: Secret | null; readonly accountId: Secret | null },
  ): Published {
    const matcher = new SecretMatcher(secrets);
    const labelled: Dashboard = { ...dashboard, account: { ...dashboard.account, label: matcher.mask === null ? "Paper" : `Paper ${matcher.mask}` } };
    const documents: [ResourcePath, unknown][] = [["dashboard.json", labelled], ...decisionPages.map((page): [ResourcePath, unknown] => [decisionsPath(page.date), page])];
    const encoder = new TextEncoder();
    const resources = new Map<ResourcePath, Resource>();
    for (const [path, document] of documents) {
      const text = JSON.stringify(redactTree(document, matcher));
      const leaked = matcher.found(text);
      if (leaked.length > 0) throw new PublishRefused(`refused to publish ${path}: the ${leaked.join(" and ")} survived redaction`);
      const body = encoder.encode(text);
      resources.set(path, { body: new Uint8Array(body), etag: `"${digest(body)}"` });
    }
    return new Published(resources, dashboard.generatedAt);
  }

  /** Changes exactly when any resource's bytes change. */
  get etag(): string {
    return this.#etag;
  }

  get generatedAt(): Instant {
    return this.#generatedAt;
  }

  paths(): readonly ResourcePath[] {
    return [...this.#resources.keys()];
  }

  /** Null for an unknown path. The argument is a plain string because it comes from a URL. */
  get(path: string): { readonly body: Uint8Array<ArrayBuffer>; readonly etag: string } | null {
    return this.#resources.get(path as ResourcePath) ?? null;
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
  /** Refreshes until aborted, at the cadence `refreshInterval` gives. */
  run(signal: AbortSignal): Promise<void>;
}

const MINUTE = 60_000;
const ACTIVE_INTERVAL_MS = MINUTE;
const IDLE_INTERVAL_MS = 15 * MINUTE;
const ACTIVE_WINDOW_MS = 10 * MINUTE;

/**
 * About every minute while trading is on, every fifteen minutes otherwise. "On" comes from what Qoder
 * reports, not from hard-coded market hours: a session is running, or a schedule ran or is due within
 * ten minutes. An idle wait still wakes a minute before the next scheduled run.
 */
export function refreshInterval(books: Books, now: Instant): number {
  if (books.runs.runs.some((run) => run.outcome.kind === "running")) return ACTIVE_INTERVAL_MS;
  const upcoming = books.runs.schedules.filter((schedule) => schedule.active).flatMap((schedule) => schedule.upcomingRunsAt);
  if (upcoming.some((at) => Math.abs(at - now) <= ACTIVE_WINDOW_MS)) return ACTIVE_INTERVAL_MS;
  const next = Math.min(...upcoming.filter((at) => at > now));
  if (!Number.isFinite(next)) return IDLE_INTERVAL_MS;
  return Math.min(IDLE_INTERVAL_MS, Math.max(ACTIVE_INTERVAL_MS, next - now - MINUTE));
}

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
    cacheDir: options.cacheDir,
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

  const build = (raw: RawEvidence): { published: Published; books: Books } => {
    const books = openBooks(raw, config, now());
    const { dashboard, decisionPages } = deriveDashboard(books);
    return { published: Published.publish(dashboard, decisionPages, secrets), books };
  };

  let state: { published: Published; books: Books };
  try {
    state = build(await mirror.read());
  } catch (error) {
    log(`dashboard: the cached data could not be published (${error instanceof PublishRefused ? error.message : "unreadable cache"}), starting empty`);
    state = build(EMPTY_EVIDENCE);
  }
  let inflight: Promise<Published> | null = null;

  const refresh = (): Promise<Published> => {
    inflight ??= (async () => {
      try {
        await mirror.sync();
        state = build(await mirror.read());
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
