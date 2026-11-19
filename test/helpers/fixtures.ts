import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const fixturesDir = fileURLToPath(new URL("../fixtures", import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]))
    .sort();
}

/** Every file under a fixture folder, with its path relative to that folder and its text. */
export function readFixtureFolder(folder: string): readonly { readonly path: string; readonly content: string }[] {
  const root = join(fixturesDir, folder);
  return walk(root).map((file) => ({ path: relative(root, file), content: readFileSync(file, "utf8") }));
}

/** The 19 Nov Memory Store export as the mirror lists it: paths start with `trader/`. */
export function storeFixture(): readonly { readonly path: string; readonly content: string }[] {
  return readFixtureFolder("store-2026-11-19");
}
