/** The page's keyboard shortcuts. The decisions are pure so a test can drive them. The listener is one hook in the shell. */

import { useEffect } from "react";
import { assertNever } from "../contract/assert";
import type { SessionDate } from "../contract/time";
import { useDashboard, useSelectedDate } from "./data";
import { PAGES, type PageId } from "./pages";
import { hrefFor, useRoute } from "./route";
import { daysWithData } from "./session";
import { cycleTheme } from "./theme";

export type Shortcut =
  | { readonly kind: "page"; readonly index: number }
  | { readonly kind: "day"; readonly step: -1 | 1 }
  | { readonly kind: "theme" };

export interface KeyPress {
  readonly key: string;
  readonly modified: boolean;
  /** The reader is typing, or choosing from a control that uses the arrow keys itself. */
  readonly typing: boolean;
  /** Nothing is focused, or only the page itself is, so a bare arrow key is free to mean "another day". */
  readonly focusFree: boolean;
}

export const PAGE_KEYS = ["1", "2", "3", "4", "5"] as const;

/** `1` to `5` switch pages, `[` and `]` move the day, the arrows do too when nothing has focus, and `t` cycles the theme. */
export function shortcutFor(press: KeyPress): Shortcut | null {
  if (press.modified || press.typing) return null;
  const page = PAGE_KEYS.indexOf(press.key as (typeof PAGE_KEYS)[number]);
  if (page !== -1) return { kind: "page", index: page };
  switch (press.key) {
    case "[":
      return { kind: "day", step: -1 };
    case "]":
      return { kind: "day", step: 1 };
    case "ArrowLeft":
      return press.focusFree ? { kind: "day", step: -1 } : null;
    case "ArrowRight":
      return press.focusFree ? { kind: "day", step: 1 } : null;
    case "t":
      return { kind: "theme" };
    default:
      return null;
  }
}

/** The day `step` places from `selected` among the days that have data. It stops at either end instead of wrapping. */
export function adjacentDay(days: readonly SessionDate[], selected: SessionDate | null, step: -1 | 1): SessionDate | null {
  if (days.length === 0) return null;
  const at = selected === null ? -1 : days.indexOf(selected);
  if (at === -1) return step === 1 ? (days[0] ?? null) : (days[days.length - 1] ?? null);
  return days[Math.min(days.length - 1, Math.max(0, at + step))] ?? null;
}

const TYPING = new Set(["INPUT", "SELECT", "TEXTAREA"]);

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (TYPING.has(target.tagName) || target.isContentEditable);
}

function isFocusFree(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || active.id === "content";
}

/** One listener for the whole page. A key the chart or a control already used is left alone. */
export function useShortcuts(): void {
  const { data: doc } = useDashboard();
  const [selected, select] = useSelectedDate();
  const route = useRoute();
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      const action = shortcutFor({ key: event.key, modified: event.metaKey || event.ctrlKey || event.altKey, typing: isTyping(event.target), focusFree: isFocusFree() });
      if (action === null) return;
      switch (action.kind) {
        case "page": {
          const id = (Object.keys(PAGES) as PageId[])[action.index];
          if (id === undefined) return;
          location.hash = hrefFor(PAGES[id].path, route);
          break;
        }
        case "day": {
          const days = doc === null ? [] : doc.calendar.sessions.filter((date) => daysWithData(doc).has(date));
          const next = adjacentDay(days, selected, action.step);
          if (next !== null && next !== selected) select(next);
          break;
        }
        case "theme":
          cycleTheme();
          break;
        default:
          return assertNever(action);
      }
      event.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [doc, selected, select, route]);
}
