import { describe, expect, it } from "vitest";
import type { SessionDate } from "../../src/contract/time";
import { adjacentDay, shortcutFor, type KeyPress } from "../../src/web/keys";

const press = (key: string, patch: Partial<KeyPress> = {}): KeyPress => ({ key, modified: false, typing: false, focusFree: true, ...patch });
const days = ["2026-11-17", "2026-11-18", "2026-11-19"] as unknown as readonly SessionDate[];
const day = (text: string) => text as SessionDate;

describe("the keyboard shortcuts", () => {
  it("switches pages on 1 to 5", () => {
    expect(["1", "2", "3", "4", "5"].map((key) => shortcutFor(press(key)))).toEqual([0, 1, 2, 3, 4].map((index) => ({ kind: "page", index })));
    expect(shortcutFor(press("6"))).toBeNull();
    expect(shortcutFor(press("0"))).toBeNull();
  });

  it("moves the day on [ and ], wherever focus is", () => {
    expect(shortcutFor(press("[", { focusFree: false }))).toEqual({ kind: "day", step: -1 });
    expect(shortcutFor(press("]", { focusFree: false }))).toEqual({ kind: "day", step: 1 });
  });

  it("moves the day on the arrows only when nothing has focus, so a chart or a table keeps its own arrow keys", () => {
    expect(shortcutFor(press("ArrowLeft"))).toEqual({ kind: "day", step: -1 });
    expect(shortcutFor(press("ArrowRight"))).toEqual({ kind: "day", step: 1 });
    expect(shortcutFor(press("ArrowLeft", { focusFree: false }))).toBeNull();
    expect(shortcutFor(press("ArrowRight", { focusFree: false }))).toBeNull();
  });

  it("cycles the theme on t", () => {
    expect(shortcutFor(press("t"))).toEqual({ kind: "theme" });
  });

  it("leaves every key alone while the reader is typing or holds a modifier, so Cmd+1 and a search box keep working", () => {
    for (const key of ["1", "[", "]", "ArrowLeft", "t"]) {
      expect([key, shortcutFor(press(key, { typing: true }))]).toEqual([key, null]);
      expect([key, shortcutFor(press(key, { modified: true }))]).toEqual([key, null]);
    }
  });

  it("ignores every other key", () => {
    for (const key of ["a", "Enter", "Escape", " ", "T"]) expect([key, shortcutFor(press(key))]).toEqual([key, null]);
  });
});

describe("the adjacent day", () => {
  it("steps back and forward among the days given", () => {
    expect(adjacentDay(days, day("2026-11-18"), -1)).toBe("2026-11-17");
    expect(adjacentDay(days, day("2026-11-18"), 1)).toBe("2026-11-19");
  });

  it("stops at either end instead of wrapping", () => {
    expect(adjacentDay(days, day("2026-11-17"), -1)).toBe("2026-11-17");
    expect(adjacentDay(days, day("2026-11-19"), 1)).toBe("2026-11-19");
  });

  it("starts from the nearest end when the selected day is not among them", () => {
    expect(adjacentDay(days, day("2026-11-27"), 1)).toBe("2026-11-17");
    expect(adjacentDay(days, null, -1)).toBe("2026-11-19");
  });

  it("has no day to go to when there are none", () => {
    expect(adjacentDay([], day("2026-11-18"), 1)).toBeNull();
  });
});
