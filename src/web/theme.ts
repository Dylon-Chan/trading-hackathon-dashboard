/**
 * The theme is one value: `light`, `dark` or `system`. It lives in `localStorage`, sits on `<html data-theme>`,
 * and only the tokens change with it. Components never read it to pick a style.
 * main.tsx imports this module before anything else, so the attribute is set before the first paint.
 */

import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_KEY = "dashboard-theme";

type Reader = Pick<Storage, "getItem">;
type Writer = Pick<Storage, "setItem">;

export function parseTheme(raw: string | null): Theme {
  return THEMES.find((theme) => theme === raw) ?? "system";
}

/** Light, then dark, then the system's own choice, then round again. */
export function nextTheme(theme: Theme): Theme {
  return THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length] ?? "system";
}

/** A blocked or private storage reads as no choice made. */
export function readTheme(storage: Reader | null): Theme {
  try {
    return parseTheme(storage?.getItem(THEME_KEY) ?? null);
  } catch {
    return "system";
  }
}

export function writeTheme(storage: Writer | null, theme: Theme): void {
  try {
    storage?.setItem(THEME_KEY, theme);
  } catch {
    // The choice then lasts for this visit only.
  }
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function apply(theme: Theme): void {
  document.documentElement.dataset["theme"] = theme;
}

let current: Theme = readTheme(storage());
if (typeof document !== "undefined") apply(current);

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function commit(theme: Theme): void {
  current = theme;
  apply(theme);
  writeTheme(storage(), theme);
  listeners.forEach((listener) => {
    listener();
  });
}

/** The colours cross-fade through a view transition where the browser has one, and cut where it does not or the reader asked for less motion. */
export function setTheme(theme: Theme): void {
  if (theme === current) return;
  const still = !("startViewTransition" in document) || document.visibilityState !== "visible" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still) {
    commit(theme);
    return;
  }
  const transition = document.startViewTransition(() => {
    flushSync(() => {
      commit(theme);
    });
  });
  void transition.ready.catch(() => undefined);
}

export function cycleTheme(): void {
  setTheme(nextTheme(current));
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, () => current);
}
