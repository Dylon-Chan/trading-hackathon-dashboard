import { describe, expect, it } from "vitest";
import { readFixtureFolder, storeFixture } from "./helpers/fixtures";

describe("store fixture", () => {
  const files = storeFixture();
  const names = files.map((file) => file.path);

  it("keeps the layout the Forward API lists, under trader/", () => {
    expect(names.every((name) => name.startsWith("trader/"))).toBe(true);
    expect(names).toContain("trader/equity.csv");
    expect(names.filter((name) => name.startsWith("trader/journal/")).length).toBeGreaterThan(90);
  });

  it("leaves out bulk price files and news notes", () => {
    expect(names.filter((name) => /\.static\.json$|\/market\.json$|\/quotes\.json$|\.notes\.json$/.test(name))).toEqual([]);
  });

  it("holds every journal line as parseable JSON", () => {
    for (const file of files.filter((f) => f.path.endsWith(".jsonl"))) {
      for (const line of file.content.split("\n").filter((l) => l.trim() !== "")) {
        expect(() => void JSON.parse(line), file.path).not.toThrow();
      }
    }
  });
});

describe("qoder fixture", () => {
  const files = readFixtureFolder("qoder");

  it("holds the session list, the schedules and four captured sessions", () => {
    const names = files.map((file) => file.path);
    expect(names).toContain("sessions.json");
    expect(names).toContain("schedules.json");
    for (const session of ["wd_last", "entry_with_executor", "spy_close", "terminated"]) {
      expect(names).toContain(`${session}/session.json`);
      expect(names).toContain(`${session}/events.json`);
    }
  });

  it("carries the placeholder account id only", () => {
    const ids = files.flatMap((file) => [...file.content.matchAll(/"acc_id": *"?(\d+)"?/g)].map((match) => match[1]));
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids)).toEqual(new Set(["0000000"]));
  });
});
