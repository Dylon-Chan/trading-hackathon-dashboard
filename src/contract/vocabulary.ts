/**
 * Domain nouns shared by the server and the browser.
 *
 * No Qoder, Moomoo or Memory Store field name appears here. Wire shapes stop in `core/`.
 * The paper account id has no field anywhere in this file, so it cannot be shipped by accident.
 */

import type { Exact } from "./assert";
import type { Brand, Instant, SessionDate } from "./time";

/** Always "US.<SYMBOL>". Moomoo's bare "TTWO" and junk like "NONE", "ALL", "ACCOUNT", "-" never get this brand. */
export type Ticker = Brand<string, "Ticker">;
/** As the Orchestrator wrote it, e.g. "2026-11-18T11:15". Off-grid values exist (10:37, 11:26). Opaque: never computed from a cron slot. */
export type CycleId = Brand<string, "CycleId">;
export type OrderId = Brand<string, "OrderId">;
/** Qoder session id. */
export type RunId = Brand<string, "RunId">;
/** "<memory path>#<line>.<index>". Stable across syncs, so links to a decision survive a refresh. */
export type DecisionId = Brand<string, "DecisionId">;
/** "<date>:<ticker>". One entry per symbol per day is a rule of the trading system, so this is unique. */
export type TradeId = Brand<string, "TradeId">;

export type Usd = number;
/** 0.38 means 38%. */
export type Ratio = number;

export const AGENT_ROLES = [
  "orchestrator",
  "analyst",
  "strategist",
  "risk-manager",
  "executor",
  "watchdog",
  "reporter",
] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];

export const ACTIONS = [
  "SCOUT",
  "PROPOSE",
  "SKIP",
  "APPROVE",
  "REJECT",
  "ENTER",
  "EXIT",
  "CANCEL",
  "HALT",
  "KILL_SWITCH",
  "NOTE",
] as const;
export type Action = (typeof ACTIONS)[number];

/** Checked against the keys of `limits.design.entry_windows_et` when the trading config is pinned. */
export const LEGS = ["orb", "spy_close"] as const;
export type Leg = (typeof LEGS)[number];

export type Side = "long" | "short";

/**
 * Where a record came from. Classified once, at parse.
 * `setup-check` covers the 17 Nov test lines (`leg: "test-scout"`, `cycle_id: "test-…"`, `data.scratch`,
 * a HALT whose `data.requested_date` is not the line's own date), sessions titled `check…` / `diag…`,
 * and orders whose text says "setup test".
 */
export type Provenance = "trading" | "setup-check";

/**
 * Text written by an agent, a news feed or the journal.
 *
 * It is an object, not a string, so it does not type-check as an `href`, a `className`,
 * `dangerouslySetInnerHTML.__html` or a template literal. The only component that unwraps it
 * is `<Untrusted>`, which emits a text node.
 */
export interface UntrustedText {
  readonly untrusted: string;
}

/** A decision's `data` object, pretty-printed and redacted on the server. Shown in a `<pre>` as text. */
export interface UntrustedJson {
  readonly untrustedJson: string;
}

/** The fields every journal line has. The decision log shows every line, including setup checks and duplicates. */
interface DecisionCommon {
  readonly id: DecisionId;
  readonly at: Instant;
  readonly date: SessionDate;
  readonly agent: AgentRole;
  readonly ticker: Ticker | null;
  readonly leg: Leg | null;
  readonly cycleId: CycleId | null;
  readonly reason: UntrustedText;
  /** The line's `data` object as written, pretty-printed and redacted. Never interpreted by the browser. */
  readonly data: UntrustedJson;
  readonly provenance: Provenance;
  /** Set on the later of two EXIT lines that name the same closing order. */
  readonly duplicateOf: DecisionId | null;
}

/** The numbers an ENTER line carries, read out of `data` once. */
export interface EntryFill {
  readonly orderId: OrderId | null;
  readonly qty: number;
  readonly price: number;
  readonly limitPrice: number | null;
  readonly stopPrice: number | null;
  readonly side: Side | null;
}

/** The numbers an EXIT line carries. The journaled figures are kept only to cross-check what is recomputed from fills. */
export interface ExitFill {
  readonly orderId: OrderId | null;
  readonly qty: number;
  readonly price: number;
  readonly journaledPnlUsd: Usd | null;
  readonly journaledRiskUsd: Usd | null;
}

/** The numbers a PROPOSE line carries. */
export interface Proposal {
  readonly side: Side | null;
  readonly entryRefPrice: number | null;
  readonly stopPrice: number | null;
}

export interface EnterDecision extends DecisionCommon {
  readonly action: "ENTER";
  /** Null when the line has no quantity or fill price. It then makes no trade. */
  readonly fill: EntryFill | null;
}

export interface ExitDecision extends DecisionCommon {
  readonly action: "EXIT";
  readonly fill: ExitFill | null;
}

export interface ProposeDecision extends DecisionCommon {
  readonly action: "PROPOSE";
  readonly proposal: Proposal | null;
}

export interface HaltDecision extends DecisionCommon {
  readonly action: "HALT" | "KILL_SWITCH";
  readonly halt: HaltKind;
}

export interface PlainDecision extends DecisionCommon {
  readonly action: "SCOUT" | "SKIP" | "APPROVE" | "REJECT" | "CANCEL" | "NOTE";
}

/** One journal line, discriminated on `action`. Fields that exist for some actions only live on that action's variant. */
export type Decision = EnterDecision | ExitDecision | ProposeDecision | HaltDecision | PlainDecision;

/** Fails to compile when `ACTIONS` and the union above disagree. */
export const decisionVariantsCoverActions: Exact<Decision["action"], Action> = true;

/** Normalised Moomoo order status. `code` keeps the raw number for anything not yet seen. */
export interface OrderStatus {
  readonly code: number;
  /** 4 is filled. 5, 6 and 7 are terminal without a full fill. Anything else is still working. */
  readonly phase: "working" | "filled" | "closed-unfilled";
}

/** What an order's `text` field says it is for. */
export type OrderTag =
  | { readonly kind: "entry"; readonly cycleId: CycleId; readonly ticker: Ticker; readonly leg: Leg; readonly stopPrice: number | null; readonly vwapExit: boolean }
  | { readonly kind: "watchdog-close"; readonly date: SessionDate; readonly ticker: Ticker }
  | { readonly kind: "setup-check" }
  | { readonly kind: "untagged" };

export interface BrokerOrder {
  readonly id: OrderId;
  readonly ticker: Ticker;
  readonly side: "buy" | "sell";
  readonly status: OrderStatus;
  readonly qty: number;
  readonly filledQty: number;
  readonly limitPrice: number | null;
  readonly avgFillPrice: number | null;
  readonly createdAt: Instant;
  readonly updatedAt: Instant | null;
  readonly tag: OrderTag;
}

export interface Fill {
  readonly at: Instant;
  readonly price: number;
  readonly orderId: OrderId | null;
  /** The ENTER or EXIT line this fill was read from. */
  readonly decisionId: DecisionId;
  /** Whether a Moomoo order with this id and the same price and quantity was seen in a Watchdog session. */
  readonly broker: "confirmed" | "differs" | "unseen";
}

export type TradeCheck =
  | "exit-logged-twice"
  | "journal-pnl-differs-from-fills"
  | "journal-risk-differs-from-fill-and-stop"
  | "stop-recovered-from-order-text"
  | "no-stop-on-record"
  /** The session has no closing equity yet, so the per-order fee is the last reconciled session's. */
  | "fees-carried-from-earlier-session"
  /** No session has been reconciled yet. Fees are taken as zero. */
  | "fees-unknown";

export interface Trade {
  readonly id: TradeId;
  readonly date: SessionDate;
  readonly ticker: Ticker;
  readonly leg: Leg;
  readonly side: Side;
  readonly qty: number;
  readonly cycleId: CycleId | null;
  readonly entry: Fill;
  /** Null while the position is open. */
  readonly exit: Fill | null;
  readonly stopPrice: number | null;
  /** qty × |entry.price − stopPrice|. The one definition of risk. Never the pre-fill `risk_usd` on APPROVE or ENTER. */
  readonly riskUsd: Usd | null;
  /** (exit − entry) × qty × side sign. Null while open. */
  readonly grossPnlUsd: Usd | null;
  /** This trade's share of the day's reconciled fees. See `core/books.ts`. Null while open. */
  readonly feesUsd: Usd | null;
  /** grossPnlUsd − feesUsd. Every metric, R and the leg rules use this one. */
  readonly netPnlUsd: Usd | null;
  /** netPnlUsd / riskUsd. */
  readonly r: number | null;
  readonly exitReason: UntrustedText | null;
  readonly checks: readonly TradeCheck[];
}

export type RunKind = "scout" | "prepare" | "entries" | "spy_close" | "watchdog" | "report" | "unknown";

/**
 * What a HALT line means. Classified once, in `core/journal.ts`.
 *   routine   the Watchdog's scheduled stop: "end-of-day flatten", "market closed today"
 *   risk      the Watchdog's loss controls: "daily loss stop", "kill switch: …", and any KILL_SWITCH line
 *   failure   any other agent stopping because an input was missing or inconsistent
 */
export type HaltKind = "routine" | "risk" | "failure";

export type RunOutcome =
  | { readonly kind: "running" }
  /** Includes a Watchdog run that flattened at the close or enforced a loss stop. That is the system working. */
  | { readonly kind: "ok" }
  /** The session ended normally but an agent in it logged a HALT of kind `failure`. */
  | { readonly kind: "halted"; readonly halts: readonly DecisionId[] }
  | { readonly kind: "terminated"; readonly stopReason: UntrustedText | null };

export interface AgentThread {
  readonly agent: AgentRole;
  readonly role: "coordinator" | "child";
  readonly startedAt: Instant;
  readonly endedAt: Instant | null;
  readonly activeSeconds: number;
  readonly credits: number;
}

/** One Qoder session. One row of the pipeline view. */
export interface Run {
  readonly id: RunId;
  readonly date: SessionDate;
  readonly startedAt: Instant;
  /** Last event or thread update. Never `duration_seconds`, which keeps growing on idle sessions. */
  readonly endedAt: Instant | null;
  readonly kind: RunKind;
  /** The coordinator's template. */
  readonly template: AgentRole;
  /** Schedule name when a schedule started it. */
  readonly schedule: string | null;
  readonly trigger: "schedule" | "api";
  readonly provenance: Provenance;
  readonly title: UntrustedText;
  readonly outcome: RunOutcome;
  readonly activeSeconds: number;
  readonly credits: number;
  readonly agents: readonly AgentThread[];
  readonly cycleId: CycleId | null;
}

/** A defect the parse boundary absorbed or a record it had to drop. Shown on the pipeline page. */
export interface DataIssue {
  readonly code: string;
  readonly effect: "absorbed" | "dropped" | "mismatch";
  readonly count: number;
  /** Memory paths or run ids, at most a handful. */
  readonly examples: readonly string[];
}
