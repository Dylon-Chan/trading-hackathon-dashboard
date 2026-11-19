/**
 * After `pnpm build` (and `pnpm export`), fails if `dist/web` or `dist/site` contains the token value,
 * the account id, or the string `QODER_PAT`. Prints file paths and what was found, never a value.
 *
 *   pnpm check:bundle
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { engineOptionsFromEnv } from "../src/node/engine";

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]));
}

const options = engineOptionsFromEnv(process.env);
const token = options.qoder?.pat.reveal() ?? null;
const accountId = options.accountId?.reveal() ?? null;
const accountPattern = accountId === null ? null : new RegExp(`(?<![0-9])${accountId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![0-9])`);
const roots = ["dist/web", "dist/site"].filter((dir) => existsSync(dir));
if (!roots.includes("dist/web")) {
  console.error("check:bundle: dist/web is missing. Run pnpm build first.");
  process.exit(1);
}
if (token === null) console.warn("check:bundle: no QODER_PAT found, so the token value was not checked");
if (accountId === null) console.warn("check:bundle: no account id found, so the account id was not checked");

const findings: string[] = [];
let scanned = 0;
for (const root of roots) {
  for (const file of files(root)) {
    scanned += 1;
    const text = readFileSync(file).toString("latin1");
    if (text.includes("QODER_PAT")) findings.push(`${file}: the string QODER_PAT`);
    if (token !== null && text.includes(token)) findings.push(`${file}: the token`);
    if (accountPattern?.test(text) === true) findings.push(`${file}: the account id`);
  }
}
if (findings.length > 0) {
  console.error(`check:bundle: ${findings.length} finding(s)\n${findings.join("\n")}`);
  process.exit(1);
}
console.log(`check:bundle: ${scanned} files in ${roots.join(" and ")} hold no token, no account id and no QODER_PAT`);
