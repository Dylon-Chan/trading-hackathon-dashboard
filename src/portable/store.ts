/**
 * Where the mirror and the hosted publication keep their bytes. Keys are `/`-separated paths such as
 * `v1/memory/index.json`. Values are whole strings: a write replaces the value, and a reader sees the
 * old value or the new one, never part of either.
 */
export interface CacheStore {
  /** Null when the key holds nothing. */
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  /** Does nothing when the key holds nothing. */
  remove(key: string): Promise<void>;
  /** Every key that starts with `prefix`, compared as plain strings, in no particular order. */
  list(prefix: string): Promise<readonly string[]>;
  /**
   * One writer at a time. Resolves null when another holder's lease is still fresh. A lease older
   * than `ttlMs` is stale and the next caller takes it over, so a holder that crashed blocks no one
   * for longer than that. Releasing a lease that was taken over leaves the new holder's lease alone.
   */
  lease(name: string, ttlMs: number): Promise<Lease | null>;
}

export interface Lease {
  release(): Promise<void>;
}

/** A store in memory, for tests and for a host with no database. Every cold start begins empty. */
export function memoryStore(): CacheStore {
  const values = new Map<string, string>();
  const leases = new Map<string, { readonly holder: object; readonly expiresAt: number }>();
  return {
    read: (key) => Promise.resolve(values.get(key) ?? null),
    write: (key, value) => {
      values.set(key, value);
      return Promise.resolve();
    },
    remove: (key) => {
      values.delete(key);
      return Promise.resolve();
    },
    list: (prefix) => Promise.resolve([...values.keys()].filter((key) => key.startsWith(prefix))),
    lease: (name, ttlMs) => {
      const now = Date.now();
      const held = leases.get(name);
      if (held !== undefined && held.expiresAt > now) return Promise.resolve(null);
      const holder = {};
      leases.set(name, { holder, expiresAt: now + ttlMs });
      return Promise.resolve({
        release: () => {
          if (leases.get(name)?.holder === holder) leases.delete(name);
          return Promise.resolve();
        },
      });
    },
  };
}
