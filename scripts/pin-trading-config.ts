/**
 * Writes `trading-config.pin.json` from the trading repo, or with `--check` compares the pin to it.
 *
 *   pnpm config:pin
 *   pnpm config:check
 *
 * The trading repo is `TRADING_REPO_DIR`, default `../qoder-moomoo-trading-hackathon`. The script reads
 * only the config files named in `PinFile` and `.qoder-ids.json`. It never reads `.env` or
 * `config/account.json`, so neither the token nor the account id can reach the pin.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AGENT_ROLES, LEGS } from "../src/contract/vocabulary";
import type { CalendarFile, LimitsFile, PinFile, ScheduleFile } from "../src/core/config";

const dashboardRoot = fileURLToPath(new URL("..", import.meta.url));
const pinPath = join(dashboardRoot, "trading-config.pin.json");
const tradingRepo = resolve(dashboardRoot, process.env["TRADING_REPO_DIR"] ?? "../qoder-moomoo-trading-hackathon");

const OWNED_PATHS = ["config", "schedules", "skills/journal/scripts/journal.py"] as const;

function git(...args: string[]): string {
  return execFileSync("git", ["-C", tradingRepo, ...args], { encoding: "utf8" });
}

function readJson<T>(relativePath: string): T {
  return JSON.parse(readFileSync(join(tradingRepo, relativePath), "utf8")) as T;
}

function sorted(values: Iterable<string>): string[] {
  return [...values].sort();
}

function sameSet(left: Iterable<string>, right: Iterable<string>): boolean {
  return JSON.stringify(sorted(left)) === JSON.stringify(sorted(right));
}

function fail(message: string): never {
  console.error(`config pin: ${message}`);
  process.exit(1);
}

function limitsHistory(): PinFile["limits"] {
  const log = git("log", "--reverse", "--format=%H%x09%cI", "--", "config/limits.json").trim();
  if (log === "") fail("config/limits.json has no commits");
  return log.split("\n").map((row) => {
    const [commit, committedAt] = row.split("\t");
    if (commit === undefined || committedAt === undefined) fail(`unreadable git log row: ${row}`);
    return { commit, committedAt, limits: JSON.parse(git("show", `${commit}:config/limits.json`)) as LimitsFile };
  });
}

function startEquity(): number {
  const source = readFileSync(join(tradingRepo, "skills/journal/scripts/journal.py"), "utf8");
  const match = /^START_EQUITY\s*=\s*([\d_]+(?:\.\d+)?)/m.exec(source);
  if (match?.[1] === undefined) fail("START_EQUITY not found in skills/journal/scripts/journal.py");
  return Number(match[1].replaceAll("_", ""));
}

function qoderIds(): PinFile["qoder"] {
  const ids = readJson<Record<string, string>>(".qoder-ids.json");
  const memoryStoreId = ids["memory_store"];
  if (memoryStoreId === undefined) fail(".qoder-ids.json has no memory_store");
  const templates: Record<string, string> = {};
  const schedules: Record<string, string> = {};
  for (const [key, id] of Object.entries(ids)) {
    if (key.startsWith("template:")) templates[key.slice("template:".length)] = id;
    if (key.startsWith("schedule:")) schedules[key.slice("schedule:".length)] = id;
  }
  return { memoryStoreId, templates, schedules };
}

function buildPin(): PinFile {
  const dirty = git("status", "--porcelain", "--", ...OWNED_PATHS).trim();
  if (dirty !== "") fail(`uncommitted changes in the trading repo, commit them first:\n${dirty}`);

  const limits = limitsHistory();
  const current = limits[limits.length - 1];
  if (current === undefined) fail("no limits version");
  const calendar = readJson<CalendarFile>("config/calendar.json");
  const schedules = readJson<ScheduleFile[]>("schedules/schedules.json");
  const agents = readJson<{ agents: { folder: string; name: string }[] }>("config/agents.json").agents.map(
    ({ folder, name }) => ({ folder, name }),
  );

  for (const version of limits) {
    if (!sameSet(Object.keys(version.limits.design.entry_windows_et), LEGS)) {
      fail(`entry_windows_et keys in ${version.commit} differ from LEGS (${LEGS.join(", ")})`);
    }
  }
  if (!sameSet(agents.map((agent) => agent.folder), AGENT_ROLES)) {
    fail(`config/agents.json folders differ from AGENT_ROLES (${AGENT_ROLES.join(", ")})`);
  }
  for (const schedule of schedules) {
    if (!AGENT_ROLES.some((role) => role === schedule.template)) fail(`schedule ${schedule.name} has template ${schedule.template}`);
  }

  const agentNames: Record<string, string> = {};
  for (const { folder, name } of agents) {
    agentNames[folder] = folder;
    agentNames[name] = folder;
  }

  return {
    schema: 1,
    owner: {
      repo: git("remote", "get-url", "origin").trim(),
      commit: git("rev-parse", "HEAD").trim(),
      pinnedAt: new Date().toISOString(),
    },
    startEquity: startEquity(),
    calendar,
    limits,
    strategy: readJson<Record<string, unknown>>("config/strategy.json"),
    schedules,
    agents,
    agentNames,
    qoder: qoderIds(),
  };
}

/** The pin without the fields that change on every run or on an unrelated commit. */
function content(pin: PinFile): string {
  const { owner, ...rest } = pin;
  return JSON.stringify({ ownerRepo: owner.repo, ...rest }, null, 2);
}

function main(): void {
  const check = process.argv.includes("--check");
  if (!existsSync(join(tradingRepo, ".git"))) {
    if (check) {
      console.log(`config pin: no trading repo at ${tradingRepo}, nothing to compare`);
      return;
    }
    fail(`no trading repo at ${tradingRepo}. Set TRADING_REPO_DIR.`);
  }
  const fresh = buildPin();
  if (!check) {
    writeFileSync(pinPath, `${JSON.stringify(fresh, null, 2)}\n`);
    console.log(`config pin: wrote ${pinPath} from ${fresh.owner.repo} at ${fresh.owner.commit.slice(0, 7)}`);
    return;
  }
  if (!existsSync(pinPath)) fail("trading-config.pin.json is missing. Run pnpm config:pin.");
  const pinned = JSON.parse(readFileSync(pinPath, "utf8")) as PinFile;
  if (content(pinned) !== content(fresh)) fail("the pin differs from the trading repo. Run pnpm config:pin and commit the result.");
  console.log("config pin: up to date");
}

main();
