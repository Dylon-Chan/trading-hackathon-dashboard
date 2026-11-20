/**
 * The static export: the built web bundle plus every published resource, as files any static host
 * serves unchanged, and that also open straight from disk.
 *
 * Opening from `file://` needs two things a hosted copy does not:
 *   - the data as a classic script, `data.js`, which sets `window.__DASHBOARD__` to the dashboard
 *     document and `window.__DECISIONS__` to the decision pages keyed by session date, the same JSON
 *     the server sends. The browser's data layer (`src/web/data.ts`) reads them before any `fetch`,
 *     which `file://` refuses. Over http they are the first paint, and the page then polls its data
 *     base: `data/` beside the page, or the `window.__DATA_BASE__` that `data.js` sets when the export
 *     is given one.
 *   - the app as a classic script, because browsers refuse module scripts from `file://`. When the
 *     bundle has no import, export or `import.meta`, it is wrapped in a strict-mode function and loaded
 *     with `defer`. Otherwise it is left as a module and only a hosted copy works.
 */

import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Published } from "../portable/publish";

export const STATIC_DATA_SCRIPT = "data.js";

const MODULE_SCRIPT = /<script\b[^>]*\btype="module"[^>]*\bsrc="(\.\/assets\/[^"]+\.js)"[^>]*><\/script>/g;
const MODULE_ONLY_SYNTAX = /\bimport\s*\(|\bimport\.meta\b|(^|[\n;}])\s*(import\s*[\w{*"'`]|export\s*[\w{*])/;
const DECISION_PAGE = /^decisions\/(\d{4}-\d{2}-\d{2})\.json$/;

export interface SiteReport {
  readonly resources: number;
  /** Whether the exported page opens from `file://`: no module script is left in it. */
  readonly opensFromDisk: boolean;
}

/**
 * Reads `DASHBOARD_DATA_BASE`: a path such as `/api/data/` or an http(s) URL where the page fetches
 * `dashboard.json` and the decision pages. Null when unset, which keeps `data/` beside the page.
 */
export function dataBaseOf(value: string | undefined): string | null {
  const base = value?.trim() ?? "";
  if (base === "") return null;
  let url: URL;
  try {
    url = new URL(base, "https://page.invalid/");
  } catch {
    throw new Error(`DASHBOARD_DATA_BASE ${JSON.stringify(base)} is not a path or a URL`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(`DASHBOARD_DATA_BASE ${JSON.stringify(base)} is not an http or https location`);
  return base.endsWith("/") ? base : `${base}/`;
}

export async function writeSite(published: Published, webDir: string, outDir: string, dataBase: string | null = null): Promise<SiteReport> {
  await rm(outDir, { recursive: true, force: true });
  await cp(webDir, outDir, { recursive: true });
  const decoder = new TextDecoder();
  let dashboard = "null";
  const pages: string[] = [];
  for (const path of published.paths()) {
    const resource = published.get(path);
    if (resource === null) continue;
    const file = join(outDir, "data", path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, resource.body);
    const date = DECISION_PAGE.exec(path)?.[1];
    if (path === "dashboard.json") dashboard = decoder.decode(resource.body);
    else if (date !== undefined) pages.push(`${JSON.stringify(date)}:${decoder.decode(resource.body)}`);
  }
  const base = dataBase === null ? "" : `window.__DATA_BASE__=${JSON.stringify(dataBase)};\n`;
  await writeFile(join(outDir, STATIC_DATA_SCRIPT), `${base}window.__DASHBOARD__=${dashboard};\nwindow.__DECISIONS__={${pages.join(",\n")}};\n`);

  const indexFile = join(outDir, "index.html");
  let html = await readFile(indexFile, "utf8");
  for (const match of [...html.matchAll(MODULE_SCRIPT)]) {
    const [tag, src] = match;
    if (src === undefined) continue;
    const code = await readFile(join(outDir, src), "utf8");
    if (MODULE_ONLY_SYNTAX.test(code)) continue;
    const classic = src.replace(/\.js$/, ".classic.js");
    await writeFile(join(outDir, classic), `(function(){"use strict";\n${code}\n})();\n`);
    html = html.replace(tag, `<script defer src="${classic}"></script>`);
  }
  html = html.replace(/\s+crossorigin(?=[\s>])/g, "");
  const dataTag = `<script src="${STATIC_DATA_SCRIPT}"></script>`;
  html = html.includes("<script") ? html.replace("<script", `${dataTag}\n    <script`) : html.replace("</head>", `    ${dataTag}\n  </head>`);
  await writeFile(indexFile, html);
  return { resources: published.paths().length, opensFromDisk: !/type="module"/.test(html) };
}
