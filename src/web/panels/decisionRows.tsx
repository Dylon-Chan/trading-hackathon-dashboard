import type { ReactNode } from "react";
import { assertNever } from "../../contract/assert";
import type { Instant } from "../../contract/time";
import type { Action, Decision } from "../../contract/vocabulary";
import styles from "./Panels.module.css";

export const ACTION_LABELS: Readonly<Record<Action, string>> = {
  SCOUT: "Scout",
  PROPOSE: "Propose",
  SKIP: "Skip",
  APPROVE: "Approve",
  REJECT: "Reject",
  ENTER: "Enter",
  EXIT: "Exit",
  CANCEL: "Cancel",
  HALT: "Halt",
  KILL_SWITCH: "Kill switch",
  NOTE: "Note",
};

/** The tabs. `CANCEL` and `KILL_SWITCH` are rare enough to find under All. */
export const TAB_ACTIONS: readonly Action[] = ["PROPOSE", "APPROVE", "REJECT", "ENTER", "EXIT", "HALT", "SKIP", "NOTE", "SCOUT"];

export type DisplayRow =
  | { readonly kind: "decision"; readonly id: string; readonly row: Decision }
  | { readonly kind: "skips"; readonly id: string; readonly rows: readonly Decision[] };

export function collapseSkips(rows: readonly Decision[]): readonly DisplayRow[] {
  const display: DisplayRow[] = [];
  const groups = new Map<string, Decision[]>();
  for (const row of rows) {
    if (row.action !== "SKIP") {
      display.push({ kind: "decision", id: row.id, row });
      continue;
    }
    const key = `${row.cycleId ?? "no-cycle"}|${row.reason.untrusted}`;
    const held = groups.get(key);
    if (held !== undefined) {
      held.push(row);
      continue;
    }
    const members = [row];
    groups.set(key, members);
    display.push({ kind: "skips", id: `skips:${key}`, rows: members });
  }
  return display;
}

export function ActionPill({ action }: { readonly action: Action }): ReactNode {
  switch (action) {
    case "ENTER":
    case "EXIT":
      return <span className={`${styles["pill"] ?? ""} ${styles["pillTrade"] ?? ""}`}>{ACTION_LABELS[action]}</span>;
    case "HALT":
    case "KILL_SWITCH":
      return <span className={`${styles["pill"] ?? ""} ${styles["pillHalt"] ?? ""}`}>{ACTION_LABELS[action]}</span>;
    case "SCOUT":
    case "PROPOSE":
    case "SKIP":
    case "APPROVE":
    case "REJECT":
    case "CANCEL":
    case "NOTE":
      return <span className={styles["pill"]}>{ACTION_LABELS[action]}</span>;
    default:
      return assertNever(action);
  }
}

/** When an entry last moved: a decision's own time, or the newest line of a collapsed SKIP group. */
export function entryAt(entry: DisplayRow): Instant {
  return entry.kind === "decision" ? entry.row.at : (entry.rows[entry.rows.length - 1]?.at ?? 0) as Instant;
}

export const LATEST_LIMIT = 8;
const ENOUGH_TO_SKIP_SKIPS = 3;

/**
 * The newest entries of a session's log, newest first. Setup checks and duplicate exits are left out, as on the log's own default view.
 * SKIP lines are left out too, unless fewer than three other lines exist, and then they come back as one entry per cycle and reason.
 */
export function latestDecisions(rows: readonly Decision[], limit = LATEST_LIMIT): readonly DisplayRow[] {
  const visible = rows.filter((row) => row.provenance !== "setup-check" && row.duplicateOf === null);
  const acting = visible.filter((row) => row.action !== "SKIP");
  const source = acting.length >= ENOUGH_TO_SKIP_SKIPS ? acting : visible;
  return [...collapseSkips(source)].sort((a, b) => entryAt(b) - entryAt(a)).slice(0, limit);
}
