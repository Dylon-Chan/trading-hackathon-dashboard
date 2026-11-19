import { randomBytes } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { CacheStore, Lease } from "../portable/store";

/** How long a lease file from an older build, which wrote no expiry, counts as held. */
const LEGACY_LEASE_MS = 10 * 60_000;

/**
 * A `CacheStore` over a directory. Each key is the file at that relative path, written to a temporary
 * file and renamed into place, which is the layout `.cache/qoder` has always had. A lease is a file
 * created with `O_EXCL` that holds `<pid> <token> <expiresAt>`. It is stale once it expires or once
 * its process has exited.
 */
export function fileStore(dir: string): CacheStore {
  const fileOf = (key: string): string => {
    const parts = key.split("/");
    if (parts.some((part) => part === "" || part === "." || part === "..")) throw new Error(`fileStore: ${JSON.stringify(key)} is not a relative key`);
    return join(dir, ...parts);
  };

  const readText = (file: string): Promise<string | null> => readFile(file, "utf8").catch(() => null);

  async function isStale(file: string): Promise<boolean> {
    const [pidText, , expiresText] = (await readText(file))?.split(" ") ?? [];
    const holder = Number(pidText);
    const expiresAt =
      expiresText === undefined
        ? await stat(file).then(
            (info) => info.mtimeMs + LEGACY_LEASE_MS,
            () => Number.NEGATIVE_INFINITY,
          )
        : Number(expiresText);
    if (!(expiresAt > Date.now()) || !Number.isInteger(holder) || holder <= 0) return true;
    try {
      process.kill(holder, 0);
      return false;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ESRCH";
    }
  }

  return {
    read: (key) => readText(fileOf(key)),

    async write(key, value) {
      const file = fileOf(key);
      await mkdir(dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
      await writeFile(temp, value);
      await rename(temp, file);
    },

    async remove(key) {
      await unlink(fileOf(key)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
    },

    async list(prefix) {
      const keys: string[] = [];
      const walk = async (base: string): Promise<void> => {
        const entries = await readdir(join(dir, base), { withFileTypes: true }).catch(() => []);
        for (const entry of entries) {
          const key = base + entry.name;
          if (entry.isDirectory()) {
            if (`${key}/`.startsWith(prefix) || prefix.startsWith(`${key}/`)) await walk(`${key}/`);
          } else if (!entry.name.endsWith(".tmp") && key.startsWith(prefix)) {
            keys.push(key);
          }
        }
      };
      await walk(prefix.slice(0, prefix.lastIndexOf("/") + 1));
      return keys;
    },

    async lease(name, ttlMs): Promise<Lease | null> {
      const file = fileOf(name);
      await mkdir(dirname(file), { recursive: true });
      const token = `${process.pid} ${randomBytes(6).toString("hex")} ${Date.now() + ttlMs}`;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const handle = await open(file, "wx");
          await handle.writeFile(token);
          await handle.close();
          return {
            release: async () => {
              if ((await readText(file)) === token) await unlink(file).catch(() => undefined);
            },
          };
        } catch {
          if (!(await isStale(file))) return null;
          await unlink(file).catch(() => undefined);
        }
      }
      return null;
    },
  };
}
