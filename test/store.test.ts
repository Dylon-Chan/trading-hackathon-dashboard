import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fileStore } from "../src/node/file-store";
import { memoryStore, type CacheStore } from "../src/portable/store";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "dashboard-store-"));
  dirs.push(dir);
  return dir;
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const adapters: readonly [string, () => CacheStore][] = [
  ["fileStore", () => fileStore(tempDir())],
  ["memoryStore", () => memoryStore()],
];

describe.each(adapters)("%s", (_name, open) => {
  it("reads back what it wrote, replaces on a second write, and reads a missing key as null", async () => {
    const store = open();
    expect(await store.read("v1/status.json")).toBeNull();
    await store.write("v1/status.json", "first");
    expect(await store.read("v1/status.json")).toBe("first");
    await store.write("v1/status.json", "second");
    expect(await store.read("v1/status.json")).toBe("second");
  });

  it("removes a key, and removing a missing key does nothing", async () => {
    const store = open();
    await store.write("v1/memory/blobs/mem_1.abc", "content");
    await store.remove("v1/memory/blobs/mem_1.abc");
    await store.remove("v1/memory/blobs/mem_1.abc");
    expect(await store.read("v1/memory/blobs/mem_1.abc")).toBeNull();
    expect(await store.list("v1/memory/blobs/")).toEqual([]);
  });

  it("lists every key that starts with the prefix as a plain string, at any depth", async () => {
    const store = open();
    const keys = ["v1/sessions/index.json", "v1/sessions/s_1/events.json", "v1/sessions/s_2/thread.t_1.events.json", "v1/sessionsX.json", "v1/memory/blobs/m_1.abc"];
    for (const key of keys) await store.write(key, key);
    const sorted = async (prefix: string): Promise<string[]> => [...(await store.list(prefix))].sort();
    expect(await sorted("v1/sessions/")).toEqual(["v1/sessions/index.json", "v1/sessions/s_1/events.json", "v1/sessions/s_2/thread.t_1.events.json"]);
    expect(await sorted("v1/sess")).toEqual(["v1/sessions/index.json", "v1/sessions/s_1/events.json", "v1/sessions/s_2/thread.t_1.events.json", "v1/sessionsX.json"]);
    expect(await sorted("")).toEqual([...keys].sort());
    expect(await sorted("v2/")).toEqual([]);
  });

  it("grants a lease to one holder at a time and frees it on release", async () => {
    const store = open();
    const first = await store.lease("v1/lock", 60_000);
    expect(first).not.toBeNull();
    expect(await store.lease("v1/lock", 60_000)).toBeNull();
    expect(await store.lease("publication", 60_000)).not.toBeNull();
    await first?.release();
    expect(await store.lease("v1/lock", 60_000)).not.toBeNull();
  });

  it("lets the next caller take over an expired lease, and the old holder's release leaves the new lease alone", async () => {
    const store = open();
    const old = await store.lease("v1/lock", 30);
    expect(old).not.toBeNull();
    await wait(60);
    const taken = await store.lease("v1/lock", 60_000);
    expect(taken).not.toBeNull();
    await old?.release();
    expect(await store.lease("v1/lock", 60_000)).toBeNull();
  });

  it("keeps a lease for its holder's ttl, whatever ttl the next caller passes", async () => {
    const store = open();
    expect(await store.lease("v1/lock", 60_000)).not.toBeNull();
    await wait(20);
    expect(await store.lease("v1/lock", 1)).toBeNull();
  });
});
