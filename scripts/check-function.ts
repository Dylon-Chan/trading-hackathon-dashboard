/**
 * After the function build, fails unless `dist/function/live.mjs` is one self-contained ES module that
 * a runtime without Node can load: it imports nothing and names no Node module or global. The patterns
 * match whole identifiers, because zod's code holds `ZodPreprocess.init` and `ArrayBuffer`.
 *
 *   pnpm build:function
 */

import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const BUNDLE = "dist/function/live.mjs";
const FORBIDDEN: readonly { readonly what: string; readonly pattern: RegExp }[] = [
  { what: "a node: module specifier", pattern: /["'`]node:/ },
  { what: "process.", pattern: /\bprocess\.[A-Za-z_$]/ },
  { what: "require(", pattern: /\brequire\(/ },
  { what: "Buffer", pattern: /\bBuffer\b/ },
  { what: "an import statement", pattern: /^\s*import\b/m },
  { what: "a dynamic import", pattern: /\bimport\s*\(/ },
  { what: "a re-export from another file", pattern: /^\s*export\b[^;]*\bfrom\s*["']/m },
];

if (!existsSync(BUNDLE) || !existsSync("dist/function/README.md")) {
  console.error(`check:function: ${BUNDLE} or its README.md is missing. Run pnpm build:function.`);
  process.exit(1);
}
const code = readFileSync(BUNDLE, "utf8");
const lines = code.split("\n");
const findings = FORBIDDEN.flatMap(({ what, pattern }) => {
  const line = lines.findIndex((text) => pattern.test(text));
  return line === -1 ? [] : [`${BUNDLE}:${line + 1}: ${what}`];
});
const exported = (await import(pathToFileURL(BUNDLE).href)) as Record<string, unknown>;
for (const name of ["createLiveHandler", "memoryStore"]) if (typeof exported[name] !== "function") findings.push(`${BUNDLE}: does not export ${name}`);
if (findings.length > 0) {
  console.error(`check:function: ${findings.length} finding(s)\n${findings.join("\n")}`);
  process.exit(1);
}
console.log(`check:function: ${BUNDLE} is ${(code.length / 1024).toFixed(0)} KiB, imports nothing, names no Node module or global, and exports ${Object.keys(exported).sort().join(" and ")}`);
