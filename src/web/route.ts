/** The query lives after the `#` so a static host and a `file://` export keep working, and so `?sample` in `location.search` survives navigation. */

import { useSyncExternalStore } from "react";

export interface Route {
  readonly path: string;
  readonly params: URLSearchParams;
}

function parseHash(hash: string): Route {
  const body = hash.startsWith("#") ? hash.slice(1) : hash;
  const split = body.indexOf("?");
  const path = split === -1 ? body : body.slice(0, split);
  return { path: path === "" ? "/" : path, params: new URLSearchParams(split === -1 ? "" : body.slice(split + 1)) };
}

let cachedHash: string | null = null;
let cachedRoute: Route = parseHash("");
const listeners = new Set<() => void>();

function currentRoute(): Route {
  if (location.hash !== cachedHash) {
    cachedHash = location.hash;
    cachedRoute = parseHash(cachedHash);
  }
  return cachedRoute;
}

function notify(): void {
  listeners.forEach((listener) => {
    listener();
  });
}

function onHashChange(): void {
  notify();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener("hashchange", onHashChange);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("hashchange", onHashChange);
  };
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, currentRoute);
}

/** A filter is not a page, so this replaces the history entry. */
export function patchParams(patch: Readonly<Record<string, string | null>>): void {
  const route = currentRoute();
  const params = new URLSearchParams(route.params);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  const query = params.toString();
  history.replaceState(null, "", `${location.pathname}${location.search}#${route.path}${query === "" ? "" : `?${query}`}`);
  notify();
}

export function hrefFor(path: string, route: Route): string {
  const date = route.params.get("date");
  return `#${path}${date === null ? "" : `?date=${date}`}`;
}

/** A link to a page that shows one named day, whatever the route says now. */
export function hrefForDate(path: string, date: string): string {
  return `#${path}?date=${date}`;
}
