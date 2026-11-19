/**
 * The static export: the built web bundle plus every published resource, as files any static host
 * serves unchanged, and that also open straight from disk.
 *
 * Opening from `file://` needs two things a hosted copy does not:
 *   - the data as a classic script, `data.js`, which sets `window.__DASHBOARD__` to an object keyed by
 *     resource path ("dashboard.json", "decisions/<date>.json") holding the same JSON the server sends.
 *     The browser's data layer reads it before falling back to `fetch`, which `file://` refuses.
 *   - the app as a classic script, because browsers refuse module scripts from `file://`. When the
 *     bundle has no import, export or `import.meta`, it is wrapped in a strict-mode function and loaded
 *     with `defer`. Otherwise it is left as a module and only a hosted copy works.
 */

import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Published } from "./engine";

export const STATIC_DATA_SCRIPT = "data.js";

const MODULE_SCRIPT = /<script type="module" crossorigin src="(\.\/assets\/[^"]+\.js)"><\/script>/g;
const MODULE_ONLY_SYNTAX = /\bimport\s*\(|\bimport\.meta\b|(^|[\n;}])\s*(import\s*[\w{*"'`]|export\s*[\w{*])/;

export interface SiteReport {
  readonly resources: number;
  /** Whether the exported page opens from `file://`. */
  readonly opensFromDisk: boolean;
}

export async function writeSite(published: Published, webDir: string, outDir: string): Promise<SiteReport> {
  await rm(outDir, { recursive: true, force: true });
  await cp(webDir, outDir, { recursive: true });
  const decoder = new TextDecoder();
  const entries: string[] = [];
  for (const path of published.paths()) {
    const resource = published.get(path);
    if (resource === null) continue;
    const file = join(outDir, "data", path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, resource.body);
    entries.push(`${JSON.stringify(path)}:${decoder.decode(resource.body)}`);
  }
  await writeFile(join(outDir, STATIC_DATA_SCRIPT), `window.__DASHBOARD__={${entries.join(",\n")}};\n`);

  const indexFile = join(outDir, "index.html");
  let html = await readFile(indexFile, "utf8");
  let opensFromDisk = true;
  for (const match of [...html.matchAll(MODULE_SCRIPT)]) {
    const [tag, src] = match;
    if (src === undefined) continue;
    const code = await readFile(join(outDir, src), "utf8");
    if (MODULE_ONLY_SYNTAX.test(code)) {
      opensFromDisk = false;
      continue;
    }
    const classic = src.replace(/\.js$/, ".classic.js");
    await writeFile(join(outDir, classic), `(function(){"use strict";\n${code}\n})();\n`);
    html = html.replace(tag, `<script defer src="${classic}"></script>`);
  }
  html = html.replace(/\s+crossorigin(?=[\s>])/g, "");
  const dataTag = `<script src="${STATIC_DATA_SCRIPT}"></script>`;
  html = html.includes("<script") ? html.replace("<script", `${dataTag}\n    <script`) : html.replace("</head>", `    ${dataTag}\n  </head>`);
  await writeFile(indexFile, html);
  return { resources: entries.length, opensFromDisk };
}
