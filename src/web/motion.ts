/**
 * Every duration, easing, spring and stagger the page uses, in one place, and the pure rules and hooks
 * that decide when something moves. `tokens.css` repeats the durations and easings for CSS transitions,
 * and `test/web/motion.test.ts` fails when the two drift. Components never write a number of their own.
 */

import { animate, MotionGlobalConfig, useMotionValue, useSpring, type MotionValue } from "motion/react";
import { createContext, useContext, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { useFeed } from "./data";

/** Seconds, because `motion` takes seconds. The CSS tokens carry the same figures in milliseconds. */
export const DURATION = { instant: 0.09, quick: 0.12, fast: 0.14, base: 0.22, slow: 0.42, draw: 0.9 } as const;

/** For a value that must change with no travel. */
export const IMMEDIATE = { duration: 0 } as const;

export const EASE = { out: [0.2, 0.8, 0.2, 1], inOut: [0.65, 0, 0.35, 1] } as const;

export interface SpringSpec {
  readonly type: "spring";
  readonly stiffness: number;
  readonly damping: number;
}

/** Unit mass. Each overshoots by at most 2 percent. */
export const SPRING = {
  snappy: { type: "spring", stiffness: 520, damping: 38 },
  soft: { type: "spring", stiffness: 260, damping: 30 },
  number: { type: "spring", stiffness: 120, damping: 24 },
} as const satisfies Record<string, SpringSpec>;

export function overshoot(spring: SpringSpec): number {
  const ratio = spring.damping / (2 * Math.sqrt(spring.stiffness));
  return ratio >= 1 ? 0 : Math.exp((-Math.PI * ratio) / Math.sqrt(1 - ratio * ratio));
}

export const DELAY = { tooltip: 0.15, sheetContent: 0.06 } as const;

export const STAGGER = {
  item: 0.035,
  row: 0.012,
  rows: 0.24,
  /** A whole page entrance ends inside this, so the last card starts no later than the budget less its own settle time. */
  page: 0.6,
  settle: 0.3,
  ring: 0.06,
  segment: 0.03,
  bars: 0.06,
  timeline: 0.5,
} as const;

/** Grid order sets the delay, capped so the last card still finishes inside `STAGGER.page`. */
export function entranceDelay(index: number): number {
  return Math.min(index * STAGGER.item, STAGGER.page - STAGGER.settle);
}

/** Rows past the cap are drawn at once: a 400-row log does not run 400 animations. */
export function rowDelay(index: number): number | null {
  const delay = index * STAGGER.row;
  return delay > STAGGER.rows ? null : delay;
}

// ── Reduced motion and hidden tabs ──────────────────────────────────────────────────────────────

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

function reducedNow(): boolean {
  return window.matchMedia(REDUCED_QUERY).matches;
}

function subscribeReduced(notify: () => void): () => void {
  const list = window.matchMedia(REDUCED_QUERY);
  list.addEventListener("change", notify);
  return () => {
    list.removeEventListener("change", notify);
  };
}

/** The one switch. Every primitive reads it, and `watchMotionPreference` mirrors it into the library's own flag. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, reducedNow, () => false);
}

/**
 * Called once from the entry. Under `prefers-reduced-motion` the library jumps every value to its end,
 * and while the tab is hidden `data-hidden` pauses the CSS loops (the stylesheet reads it).
 */
export function watchMotionPreference(): void {
  const mirror = (): void => {
    MotionGlobalConfig.skipAnimations = reducedNow();
  };
  const hide = (): void => {
    document.documentElement.toggleAttribute("data-hidden", document.visibilityState === "hidden");
  };
  mirror();
  hide();
  window.matchMedia(REDUCED_QUERY).addEventListener("change", mirror);
  document.addEventListener("visibilitychange", hide);
}

/** `false` renders the end state with no entrance, which is what reduced motion needs. */
export function useStart<Start extends object>(start: Start): Start | false {
  return useReducedMotion() ? false : start;
}

// ── Route change ────────────────────────────────────────────────────────────────────────────────

export interface PageSwap<Page extends string> {
  /** The page whose content is on screen. It lags `target` while the old page fades out. */
  readonly shown: Page;
  readonly leaving: boolean;
}

/**
 * The old page fades out, then the new one enters. A timer ends the fade, not the animation, so a hidden tab
 * (which runs no frames) swaps at once and can never be left showing a stale page. So does reduced motion.
 */
export function usePageSwap<Page extends string>(target: Page): PageSwap<Page> {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(target);
  const changing = target !== shown;
  const still = reduced || (typeof document !== "undefined" && document.visibilityState !== "visible");
  if (changing && still) setShown(target);
  useEffect(() => {
    if (!changing || still) return undefined;
    const swap = (): void => {
      setShown(target);
    };
    const timer = window.setTimeout(swap, DURATION.quick * 1000);
    document.addEventListener("visibilitychange", swap);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", swap);
    };
  }, [changing, still, target]);
  return { shown: changing && still ? target : shown, leaving: changing && !still };
}

// ── Grid order ──────────────────────────────────────────────────────────────────────────────────

/** `Bento` numbers its children, and each card reads its place here. */
export const EnterIndex = createContext(0);

export function useEnterIndex(): number {
  return useContext(EnterIndex);
}

// ── Live change ─────────────────────────────────────────────────────────────────────────────────

export interface LiveMemory {
  readonly value: number;
  /** What the figure reads as, so a change below the printed precision is not a change. */
  readonly text: string;
  /** What a change must not cross: the selected day. A day switch is a new subject, not news. */
  readonly scope: string;
  /** Which document the value came from. A new one is a poll. */
  readonly epoch: number;
  /** Counts live changes. A new token restarts the signal. */
  readonly token: number;
  readonly direction: -1 | 0 | 1;
}

export interface LiveReading {
  readonly value: number;
  readonly text: string;
  readonly scope: string;
  readonly epoch: number;
}

/** A change is live when the figure printed differently, the day stayed the same, and a poll delivered it. Returns `held` itself when nothing moved. */
export function nextLive(held: LiveMemory, now: LiveReading): LiveMemory {
  if (held.scope !== now.scope) return { ...now, token: held.token, direction: 0 };
  if (held.text === now.text) return held.value === now.value && held.epoch === now.epoch ? held : { ...held, value: now.value, epoch: now.epoch };
  if (held.epoch === now.epoch) return { ...held, value: now.value, text: now.text, direction: 0 };
  return { ...now, token: held.token + 1, direction: now.value > held.value ? 1 : now.value < held.value ? -1 : 0 };
}

export interface Live {
  readonly token: number;
  readonly direction: -1 | 0 | 1;
}

/** Whether `value` changed because a poll delivered a new document, rather than on mount or on a day switch. */
export function useLive(value: number, text: string = String(value)): Live {
  const { epoch, scope } = useFeed();
  const [held, setHeld] = useState<LiveMemory>({ value, text, scope, epoch, token: 0, direction: 0 });
  const next = nextLive(held, { value, text, scope, epoch });
  if (next !== held) setHeld(next);
  return { token: next.token, direction: next.direction };
}

/** Counts the times `key` changed after the first render. Nothing fires on mount, so a signal keyed on it never plays for a value that was already there. */
export function useChangeToken(key: string | number | null): number {
  const [held, setHeld] = useState({ key, token: 0 });
  if (held.key !== key) setHeld({ key, token: held.token + 1 });
  return held.token;
}

/** One for each document a poll delivers, for a signal with no figure behind it, such as the ring on the header's dot. */
export function usePollToken(): number {
  return useChangeToken(useFeed().epoch);
}

// ── Tweened figures ─────────────────────────────────────────────────────────────────────────────

/** First sight of a figure counts up from zero inside this. A spring from zero to a six-figure equity would still be creeping at one second. */
const COUNT_UP_SECONDS = 0.7;

/** A motion value that follows `target`: a tween up from zero the first time, the `number` spring after that, and `target` at once under reduced motion. */
export function useTweened(target: number): MotionValue<number> {
  const reduced = useReducedMotion();
  const value = useMotionValue(reduced ? target : 0);
  const mounted = useRef(false);
  useEffect(() => {
    if (reduced) {
      value.set(target);
      mounted.current = true;
      return undefined;
    }
    const controls = mounted.current
      ? animate(value, target, SPRING.number)
      : animate(value, target, {
          duration: COUNT_UP_SECONDS,
          ease: EASE.out,
          onComplete: () => {
            mounted.current = true;
          },
        });
    return () => {
      controls.stop();
    };
  }, [value, target, reduced]);
  return value;
}

// ── What changed since the last render ─────────────────────────────────────────────────────────

/** The keys in `next` that `previous` did not hold. */
export function arrivalsBetween(previous: ReadonlySet<string>, next: readonly string[]): ReadonlySet<string> {
  return new Set(next.filter((key) => !previous.has(key)));
}

interface ArrivalMemory {
  readonly scope: string;
  readonly keys: ReadonlySet<string>;
  readonly arrivals: ReadonlySet<string>;
}

/**
 * The keys that appeared since the last render, for the same `scope`. Everything present on mount, and everything
 * after a scope change such as a day switch, is not an arrival. The set stays until the keys change again.
 */
export function useArrivals(keys: readonly string[], scope: string): ReadonlySet<string> {
  const [held, setHeld] = useState<ArrivalMemory>({ scope, keys: new Set(keys), arrivals: new Set() });
  if (held.scope !== scope) setHeld({ scope, keys: new Set(keys), arrivals: new Set() });
  else if (keys.length !== held.keys.size || keys.some((key) => !held.keys.has(key))) setHeld({ scope, keys: new Set(keys), arrivals: arrivalsBetween(held.keys, keys) });
  return held.scope === scope ? held.arrivals : new Set();
}

/** How many leading items `next` keeps from `previous`, or null when `next` is not `previous` with more after it. */
export function appendedCount<Item>(previous: readonly Item[], next: readonly Item[], same: (a: Item, b: Item) => boolean): number | null {
  if (next.length <= previous.length) return null;
  return previous.every((item, index) => same(item, next[index] as Item)) ? previous.length : null;
}

export interface Appended {
  /** Counts the appends. A new token restarts the draw. */
  readonly token: number;
  /** How many items were there before the latest append. All of them when nothing was appended. */
  readonly kept: number;
}

export function useAppended<Item>(items: readonly Item[], same: (a: Item, b: Item) => boolean): Appended {
  const [held, setHeld] = useState({ items, token: 0, kept: items.length });
  if (held.items !== items) {
    const kept = appendedCount(held.items, items, same);
    setHeld({ items, token: kept === null ? held.token : held.token + 1, kept: kept ?? items.length });
  }
  return { token: held.token, kept: held.kept };
}

/**
 * A stroke's dash offset on a path measured as 1: it draws in on mount, and when `token` moves it draws only
 * what was added, from `from`. Reduced motion shows the whole stroke.
 */
export function useDraw(token: number, from: number): MotionValue<number> {
  const reduced = useReducedMotion();
  const offset = useMotionValue(reduced ? 0 : 1);
  const start = useEffectEvent(() => from);
  useEffect(() => {
    if (reduced) {
      offset.set(0);
      return undefined;
    }
    offset.set(token === 0 ? 1 : start());
    const controls = animate(offset, 0, token === 0 ? { duration: DURATION.draw, ease: EASE.inOut } : { duration: DURATION.slow, ease: EASE.out });
    return () => {
      controls.stop();
    };
  }, [token, reduced, offset]);
  return offset;
}

/** Follows `target` on the `snappy` spring. The first sight of a target is a jump, so a crosshair never flies in from where it last was. */
export function usePointer(target: { readonly x: number; readonly y: number } | null): { readonly x: MotionValue<number>; readonly y: MotionValue<number> } {
  const x = useSpring(target?.x ?? 0, SPRING.snappy);
  const y = useSpring(target?.y ?? 0, SPRING.snappy);
  const seen = useRef(false);
  const targetX = target?.x;
  const targetY = target?.y;
  useEffect(() => {
    if (targetX === undefined || targetY === undefined) {
      seen.current = false;
      return;
    }
    if (seen.current) {
      x.set(targetX);
      y.set(targetY);
    } else {
      x.jump(targetX);
      y.jump(targetY);
      seen.current = true;
    }
  }, [targetX, targetY, x, y]);
  return { x, y };
}
