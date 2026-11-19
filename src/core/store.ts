/**
 * Owns the Memory Store's layout under `trader/`: which path holds what, which paths the
 * dashboard has no use for, and the shape of every state file that is not the journal.
 *
 * `classifyStorePath` is the single statement of the path grammar. The mirror asks it what to
 * download, and `readStore` asks it how to read what was downloaded.
 *
 * Paths are as the Forward API lists them, under the `trader/` prefix: `trader/equity.csv`,
 * `trader/journal/2026-11-18/executor.1200.jsonl`. The test fixtures keep the same layout.
 */

import { z } from "zod";
import { assertNever } from "../contract/assert";
import type { ReasonCount } from "../contract/dashboard";
import {
  instantAtExchangeClock,
  instantFromIso,
  parseExchangeClock,
  parseSessionDate,
  type ExchangeClock,
  type Instant,
  type SessionDate,
  type TradingCalendar,
} from "../contract/time";
import { LEGS, type AgentRole, type BrokerOrder, type CycleId, type Leg, type Provenance, type Side, type Ticker, type UntrustedText, type Usd } from "../contract/vocabulary";
import { readOrderList, readTicker, type AccountObservation, type HeldPosition, type StopPlan } from "./broker";
import type { Issue, Parsed } from "./issues";
import { readJournal, type Journal, type JournalFile, type SetupCheckWindow } from "./journal";
import { numeric, parseJson } from "./wire";

export type StorePath =
  /** `part` is null for files written before 18 Nov 11:30 ET. */
  | { readonly kind: "journal"; readonly date: SessionDate; readonly part: ExchangeClock | null }
  | { readonly kind: "equity" }
  | { readonly kind: "kill-switch" }
  | { readonly kind: "day-open"; readonly date: SessionDate }
  | { readonly kind: "plan"; readonly date: SessionDate }
  | { readonly kind: "watchlist"; readonly date: SessionDate }
  | { readonly kind: "report"; readonly date: SessionDate }
  | { readonly kind: "cycle-signals"; readonly cycleId: CycleId }
  | { readonly kind: "watchdog-check"; readonly date: SessionDate; readonly clock: ExchangeClock; readonly file: "account" | "orders" }
  /**
   * Never downloaded: bulk price files (`cycles/<date>.static.json`, `market*.json`, `quotes.json`,
   * `bars_*.json`, `history_*.json`, `watchlist/snapshots.json`), news notes, files whose facts
   * another file owns (cycle `account*.json`, `tickets.json`, `verify.json`, Watchdog `actions.json`
   * and `plan.json`, the Markdown report), and anything unrecognised.
   */
  | { readonly kind: "not-needed"; readonly why: "bulk-prices" | "news" | "superseded" | "unknown" };

const PREFIX = "trader/";
const DATE = String.raw`(\d{4}-\d{2}-\d{2})`;
const PATTERNS: readonly (readonly [RegExp, (match: RegExpExecArray) => StorePath | null])[] = [
  [new RegExp(`^journal/${DATE}/[a-z-]+(?:\\.(\\d{2})(\\d{2}))?\\.jsonl$`), (m) => journalPath(m[1], m[2], m[3])],
  [/^equity\.csv$/, () => ({ kind: "equity" })],
  [/^kill_switch\.json$/, () => ({ kind: "kill-switch" })],
  [new RegExp(`^day/${DATE}\\.json$`), (m) => dated("day-open", m[1])],
  [new RegExp(`^plan/${DATE}\\.json$`), (m) => dated("plan", m[1])],
  [new RegExp(`^watchlist/${DATE}\\.json$`), (m) => dated("watchlist", m[1])],
  [new RegExp(`^watchlist/${DATE}\\.notes\\.json$`), () => ({ kind: "not-needed", why: "news" })],
  [/^watchlist\/snapshots\.json$/, () => ({ kind: "not-needed", why: "bulk-prices" })],
  [new RegExp(`^reports/${DATE}\\.json$`), (m) => dated("report", m[1])],
  [new RegExp(`^reports/${DATE}\\.md$`), () => ({ kind: "not-needed", why: "superseded" })],
  [/^cycles\/([^/]+)\/signals\.json$/, (m) => (m[1] === undefined ? null : { kind: "cycle-signals", cycleId: m[1] as CycleId })],
  [/^cycles\/[^/]+\/(?:account[^/]*|tickets|verify)\.json$/, () => ({ kind: "not-needed", why: "superseded" })],
  [/^cycles\/(?:[^/]+\.static\.json|[^/]+\/(?:market[^/]*|quotes|bars_\d+|history_[^/]+)\.json)$/, () => ({ kind: "not-needed", why: "bulk-prices" })],
  [new RegExp(`^watchdog/${DATE}T(\\d{2})(\\d{2})/(account|orders)\\.json$`), (m) => watchdogPath(m[1], m[2], m[3], m[4])],
  [/^watchdog\/[^/]+\/(?:actions|plan)\.json$/, () => ({ kind: "not-needed", why: "superseded" })],
];

function dated(kind: "day-open" | "plan" | "watchlist" | "report", text: string | undefined): StorePath | null {
  const date = text === undefined ? null : parseSessionDate(text);
  return date === null ? null : { kind, date };
}

function journalPath(dateText: string | undefined, hour: string | undefined, minute: string | undefined): StorePath | null {
  const date = dateText === undefined ? null : parseSessionDate(dateText);
  if (date === null) return null;
  if (hour === undefined || minute === undefined) return { kind: "journal", date, part: null };
  const part = parseExchangeClock(`${hour}:${minute}`);
  return part === null ? null : { kind: "journal", date, part };
}

function watchdogPath(dateText: string | undefined, hour: string | undefined, minute: string | undefined, file: string | undefined): StorePath | null {
  const date = dateText === undefined ? null : parseSessionDate(dateText);
  const clock = parseExchangeClock(`${hour}:${minute}`);
  if (date === null || clock === null || (file !== "account" && file !== "orders")) return null;
  return { kind: "watchdog-check", date, clock, file };
}

export function classifyStorePath(path: string): StorePath {
  if (!path.startsWith(PREFIX)) return { kind: "not-needed", why: "unknown" };
  const rest = path.slice(PREFIX.length);
  for (const [pattern, build] of PATTERNS) {
    const match = pattern.exec(rest);
    if (match !== null) return build(match) ?? { kind: "not-needed", why: "unknown" };
  }
  return { kind: "not-needed", why: "unknown" };
}

/**
 * Whether the mirror downloads a path: false for `not-needed`. The Memory Store's list carries each
 * file's `content_sha256`, so everything wanted is fetched once and again only when its hash changes.
 */
export function isMirrored(path: string): boolean {
  return classifyStorePath(path).kind !== "not-needed";
}

export interface StoreFile {
  readonly path: string;
  readonly content: string;
}

export interface Watchlist {
  readonly date: SessionDate;
  readonly candidates: readonly {
    readonly ticker: Ticker;
    readonly preMarketChange: number;
    readonly preMarketDollarVolume: Usd;
    readonly marketCap: Usd;
    readonly score: number;
  }[];
  /** `dropped`, counted by reason, largest first. The individual rows are not kept. */
  readonly dropped: readonly ReasonCount[];
}

/** What `signals.json` says about one cycle. Detail for a trade, never the source of a count. */
export interface CycleRecord {
  readonly cycleId: CycleId;
  readonly provenance: Provenance;
  readonly proposals: readonly { readonly ticker: Ticker; readonly leg: Leg; readonly side: Side; readonly stopPrice: number | null }[];
}

export interface WatchdogCheck {
  readonly at: Instant;
  readonly date: SessionDate;
  readonly account: Extract<AccountObservation, { readonly fidelity: "watchdog-file" }> | null;
  readonly orders: readonly BrokerOrder[];
}

/** `reports/<date>.json`, the output of the trading repo's `journal.py metrics`. Shown as a cross-check only. */
export interface ReporterReport {
  readonly date: SessionDate;
  readonly sessions: number;
  readonly cumulativeReturn: number;
  readonly maxDrawdown: number;
  readonly sharpeAnnualised: number | null;
  readonly closedTrades: number;
  readonly hitRate: number | null;
  readonly expectancyUsd: Usd | null;
  readonly profitFactor: number | null;
}

export interface StoreState {
  /** `equity.csv`, date order. */
  readonly closes: readonly { readonly date: SessionDate; readonly equity: Usd }[];
  readonly killSwitch: {
    readonly active: boolean;
    readonly reason: UntrustedText;
    readonly setAt: Instant | null;
    readonly setBy: UntrustedText;
  } | null;
  readonly dayOpen: ReadonlyMap<SessionDate, Usd>;
  readonly plans: ReadonlyMap<SessionDate, StopPlan>;
  readonly watchlists: ReadonlyMap<SessionDate, Watchlist>;
  readonly cycles: ReadonlyMap<CycleId, CycleRecord>;
  /** Time order. */
  readonly watchdogChecks: readonly WatchdogCheck[];
  readonly reports: ReadonlyMap<SessionDate, ReporterReport>;
}

const killSwitchSchema = z.object({
  active: z.boolean(),
  reason: z.string().nullish(),
  set_at: z.string().nullish(),
  set_by: z.string().nullish(),
});
const dayOpenSchema = z.object({ day_start_equity: numeric });
const planSchema = z.record(z.string(), z.object({ stop_price: numeric, vwap_exit: z.boolean().nullish() }));
const watchlistSchema = z.object({
  candidates: z.array(
    z.object({
      symbol: z.string(),
      pre_market_change_pct: numeric,
      pre_market_dollar_volume: numeric,
      market_cap: numeric,
      score: numeric,
    }),
  ),
  dropped: z.array(z.object({ reason: z.string() })).nullish(),
});
const reportSchema = z.object({
  sessions: z.number(),
  cumulative_return: z.number(),
  max_drawdown: z.number(),
  sharpe_annualised: z.number().nullish(),
  trades: z.object({
    closed: z.number(),
    hit_rate: z.number().nullish(),
    expectancy_usd: z.number().nullish(),
    profit_factor: z.number().nullish(),
  }),
});
const signalsSchema = z.object({
  proposals: z.array(
    z.object({ symbol: z.string(), leg: z.string(), side: z.enum(["long", "short"]), stop_price: numeric.nullish().catch(null) }),
  ),
});
const watchdogAccountSchema = z.object({
  total_asset: numeric,
  long_mv: numeric.nullish().catch(null),
  short_mv: numeric.nullish().catch(null),
  positions: z.array(z.object({ symbol: z.string(), qty: numeric, cur_price: numeric })),
  orders_today: numeric.nullish().catch(null),
});

/**
 * Reads every mirrored Memory Store file. Journal files are handed to `readJournal`.
 * A file that fails to parse is dropped with an issue. The rest still loads.
 */
export function readStore(
  files: readonly StoreFile[],
  context: {
    readonly calendar: TradingCalendar;
    readonly agentNames: Readonly<Record<string, AgentRole>>;
    readonly setupChecks: readonly SetupCheckWindow[];
  },
): Parsed<{ readonly journal: Journal; readonly state: StoreState }> {
  const issues: Issue[] = [];
  const journalFiles: JournalFile[] = [];
  let closes: StoreState["closes"] = [];
  let killSwitch: StoreState["killSwitch"] = null;
  const dayOpen = new Map<SessionDate, Usd>();
  const plans = new Map<SessionDate, StopPlan>();
  const watchlists = new Map<SessionDate, Watchlist>();
  const cycles = new Map<CycleId, CycleRecord>();
  const reports = new Map<SessionDate, ReporterReport>();
  const checks = new Map<string, { at: Instant; date: SessionDate; account: WatchdogCheck["account"]; orders: readonly BrokerOrder[] }>();

  function json<T>(file: StoreFile, schema: z.ZodType<T>): T | null {
    const parsed = schema.safeParse(parseJson(file.content));
    if (parsed.success) return parsed.data;
    issues.push({ code: "store.unreadable-file", where: file.path });
    return null;
  }

  for (const file of [...files].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    const path = classifyStorePath(file.path);
    switch (path.kind) {
      case "journal":
        if (path.part === null) issues.push({ code: "journal.legacy-file-name", where: file.path });
        journalFiles.push({ path: file.path, date: path.date, content: file.content });
        break;
      case "equity":
        closes = readEquityCsv(file, issues);
        break;
      case "kill-switch": {
        const value = json(file, killSwitchSchema);
        if (value !== null) {
          killSwitch = {
            active: value.active,
            reason: { untrusted: value.reason ?? "" },
            setAt: value.set_at === null || value.set_at === undefined ? null : instantFromIso(value.set_at),
            setBy: { untrusted: value.set_by ?? "" },
          };
        }
        break;
      }
      case "day-open": {
        const value = json(file, dayOpenSchema);
        if (value !== null) dayOpen.set(path.date, value.day_start_equity);
        break;
      }
      case "plan": {
        const value = json(file, planSchema);
        if (value !== null) plans.set(path.date, readPlan(value));
        break;
      }
      case "watchlist": {
        const value = json(file, watchlistSchema);
        if (value !== null) watchlists.set(path.date, readWatchlist(path.date, value));
        break;
      }
      case "report": {
        const value = json(file, reportSchema);
        if (value !== null) {
          reports.set(path.date, {
            date: path.date,
            sessions: value.sessions,
            cumulativeReturn: value.cumulative_return,
            maxDrawdown: value.max_drawdown,
            sharpeAnnualised: value.sharpe_annualised ?? null,
            closedTrades: value.trades.closed,
            hitRate: value.trades.hit_rate ?? null,
            expectancyUsd: value.trades.expectancy_usd ?? null,
            profitFactor: value.trades.profit_factor ?? null,
          });
        }
        break;
      }
      case "cycle-signals": {
        const value = json(file, signalsSchema);
        if (value !== null) cycles.set(path.cycleId, readSignals(path.cycleId, value));
        break;
      }
      case "watchdog-check": {
        const key = `${path.date}T${path.clock}`;
        const check = checks.get(key) ?? { at: instantAtExchangeClock(path.date, path.clock, context.calendar), date: path.date, account: null, orders: [] };
        if (path.file === "orders") {
          const parsed = readOrderList(parseJson(file.content), file.path);
          issues.push(...parsed.issues);
          check.orders = parsed.value;
        } else {
          const value = json(file, watchdogAccountSchema);
          if (value !== null) check.account = readWatchdogAccount(value, check.at, path.date, file.path, issues);
        }
        checks.set(key, check);
        break;
      }
      case "not-needed":
        if (path.why === "unknown") issues.push({ code: "store.unknown-path", where: file.path });
        break;
      default:
        return assertNever(path);
    }
  }

  const journal = readJournal(journalFiles, context);
  issues.push(...journal.issues);
  return {
    value: {
      journal: journal.value,
      state: {
        closes,
        killSwitch,
        dayOpen,
        plans,
        watchlists,
        cycles,
        watchdogChecks: [...checks.values()].sort((a, b) => a.at - b.at),
        reports,
      },
    },
    issues,
  };
}

function readEquityCsv(file: StoreFile, issues: Issue[]): StoreState["closes"] {
  const rows: { date: SessionDate; equity: Usd }[] = [];
  file.content.split("\n").forEach((line, index) => {
    const text = line.trim();
    if (text === "" || index === 0) return;
    const [dateText, equityText] = text.split(",");
    const date = dateText === undefined ? null : parseSessionDate(dateText.trim());
    const equity = numeric.safeParse(equityText);
    if (date === null || !equity.success) {
      issues.push({ code: "store.unreadable-file", where: `${file.path}#${index + 1}` });
      return;
    }
    rows.push({ date, equity: equity.data });
  });
  return rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function readPlan(file: z.infer<typeof planSchema>): StopPlan {
  const plan = new Map<Ticker, { readonly stopPrice: number; readonly vwapExit: boolean }>();
  for (const [symbol, entry] of Object.entries(file)) {
    const ticker = readTicker(symbol);
    if (ticker !== null) plan.set(ticker, { stopPrice: entry.stop_price, vwapExit: entry.vwap_exit ?? false });
  }
  return plan;
}

function readWatchlist(date: SessionDate, file: z.infer<typeof watchlistSchema>): Watchlist {
  const reasons = new Map<string, number>();
  for (const { reason } of file.dropped ?? []) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  return {
    date,
    candidates: file.candidates.flatMap((candidate) => {
      const ticker = readTicker(candidate.symbol);
      if (ticker === null) return [];
      return [
        {
          ticker,
          preMarketChange: candidate.pre_market_change_pct / 100,
          preMarketDollarVolume: candidate.pre_market_dollar_volume,
          marketCap: candidate.market_cap,
          score: candidate.score,
        },
      ];
    }),
    dropped: [...reasons.entries()]
      .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
      .map(([reason, count]) => ({ reason: { untrusted: reason }, leg: null, count })),
  };
}

function readSignals(cycleId: CycleId, file: z.infer<typeof signalsSchema>): CycleRecord {
  return {
    cycleId,
    provenance: cycleId.startsWith("test-") ? "setup-check" : "trading",
    proposals: file.proposals.flatMap((proposal) => {
      const ticker = readTicker(proposal.symbol);
      const leg = LEGS.find((candidate) => candidate === proposal.leg);
      return ticker === null || leg === undefined ? [] : [{ ticker, leg, side: proposal.side, stopPrice: proposal.stop_price ?? null }];
    }),
  };
}

function readWatchdogAccount(
  file: z.infer<typeof watchdogAccountSchema>,
  at: Instant,
  date: SessionDate,
  where: string,
  issues: Issue[],
): WatchdogCheck["account"] {
  const positions: HeldPosition[] = [];
  for (const position of file.positions) {
    const ticker = readTicker(position.symbol);
    if (ticker === null) {
      issues.push({ code: "store.unreadable-file", where });
      continue;
    }
    if (position.qty !== 0) positions.push({ ticker, qty: position.qty, price: position.cur_price, costPrice: null, unrealisedPnlUsd: null });
  }
  return {
    fidelity: "watchdog-file",
    asOf: at,
    date,
    equity: file.total_asset,
    longMv: file.long_mv ?? 0,
    shortMv: file.short_mv ?? 0,
    positions,
    ordersToday: file.orders_today ?? null,
  };
}
