import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DURATION, EASE, SPRING, STAGGER, appendedCount, arrivalsBetween, entranceDelay, nextLive, overshoot, rowDelay, type LiveMemory, type LiveReading } from "../../src/web/motion";

const css = readFileSync(fileURLToPath(new URL("../../src/web/styles/tokens.css", import.meta.url)), "utf8");

function milliseconds(name: string): number {
  const match = new RegExp(`--m-${name}:\\s*(\\d+)ms`).exec(css);
  if (match?.[1] === undefined) throw new Error(`--m-${name} is not a millisecond token`);
  return Number(match[1]);
}

function easing(name: string): readonly number[] {
  const match = new RegExp(`--ease-${name}:\\s*cubic-bezier\\(([^)]+)\\)`).exec(css);
  if (match?.[1] === undefined) throw new Error(`--ease-${name} is not a cubic-bezier token`);
  return match[1].split(",").map(Number);
}

describe("the motion tokens", () => {
  it.each(Object.entries(DURATION))("keeps %s the same in tokens.css and motion.ts", (name, seconds) => {
    expect(milliseconds(name)).toBe(Math.round(seconds * 1000));
  });

  it.each(Object.entries(EASE))("keeps the %s curve the same in tokens.css and motion.ts", (name, curve) => {
    expect(easing(name === "inOut" ? "in-out" : name)).toEqual([...curve]);
  });

  it("names the durations the design set", () => {
    expect({ instant: DURATION.instant, fast: DURATION.fast, base: DURATION.base, slow: DURATION.slow, draw: DURATION.draw }).toEqual({ instant: 0.09, fast: 0.14, base: 0.22, slow: 0.42, draw: 0.9 });
  });

  it.each(Object.entries(SPRING))("lets the %s spring overshoot by at most 2 percent", (_name, spring) => {
    expect(overshoot(spring)).toBeLessThanOrEqual(0.02);
  });

  it("measures overshoot the textbook way", () => {
    expect(overshoot({ type: "spring", stiffness: 100, damping: 0.0001 })).toBeGreaterThan(0.99);
    expect(overshoot({ type: "spring", stiffness: 100, damping: 20 })).toBe(0);
  });
});

describe("entrance order", () => {
  it("delays each card by 35ms more than the one before", () => {
    expect(entranceDelay(0)).toBe(0);
    expect(entranceDelay(2) - entranceDelay(1)).toBeCloseTo(STAGGER.item, 10);
  });

  it("never lets a card start so late that the page misses its budget", () => {
    for (let index = 0; index < 60; index += 1) expect(entranceDelay(index) + STAGGER.settle).toBeLessThanOrEqual(STAGGER.page + 1e-9);
    expect(entranceDelay(8)).toBeCloseTo(0.28, 10);
    expect(entranceDelay(40)).toBe(STAGGER.page - STAGGER.settle);
  });

  it("staggers table rows by 12ms and stops at 240ms, leaving later rows still", () => {
    expect(rowDelay(0)).toBe(0);
    expect(rowDelay(1)).toBeCloseTo(0.012, 10);
    expect(rowDelay(20)).toBeCloseTo(0.24, 10);
    expect(rowDelay(21)).toBeNull();
    expect(rowDelay(400)).toBeNull();
  });
});

function memory(patch: Partial<LiveMemory> = {}): LiveMemory {
  return { value: 100, text: "100.00", scope: "2026-11-18", epoch: 1, token: 0, direction: 0, ...patch };
}

function reading(patch: Partial<LiveReading> = {}): LiveReading {
  return { value: 100, text: "100.00", scope: "2026-11-18", epoch: 1, ...patch };
}

describe("a live change", () => {
  it("is a figure that printed differently when a poll delivered a new document", () => {
    const next = nextLive(memory(), reading({ value: 112.5, text: "112.50", epoch: 2 }));
    expect(next.token).toBe(1);
    expect(next.direction).toBe(1);
  });

  it("reads the direction of the change", () => {
    expect(nextLive(memory(), reading({ value: 90, text: "90.00", epoch: 2 })).direction).toBe(-1);
  });

  it("is not one on a day switch, where the figure belongs to another day", () => {
    const next = nextLive(memory(), reading({ value: 7, text: "7.00", scope: "2026-11-17", epoch: 1 }));
    expect(next.token).toBe(0);
    expect(next.direction).toBe(0);
  });

  it("is not one when a day switch and a poll arrive together", () => {
    expect(nextLive(memory(), reading({ value: 7, text: "7.00", scope: "2026-11-17", epoch: 2 })).token).toBe(0);
  });

  it("is not one when the figure changed and no poll brought it, such as the clock moving", () => {
    expect(nextLive(memory(), reading({ value: 101, text: "101.00" })).token).toBe(0);
  });

  it("is not one when the figure prints the same, however its digits moved", () => {
    expect(nextLive(memory(), reading({ value: 100.001, epoch: 2 })).token).toBe(0);
  });

  it("counts each live change, so the signal restarts", () => {
    const first = nextLive(memory(), reading({ value: 110, text: "110.00", epoch: 2 }));
    const second = nextLive(first, reading({ value: 120, text: "120.00", epoch: 3 }));
    expect(second.token).toBe(2);
  });

  it("hands back the same memory when nothing moved, so a render does not loop", () => {
    const held = memory();
    expect(nextLive(held, reading())).toBe(held);
  });
});

describe("what changed since the last render", () => {
  it("names the keys that were not there before", () => {
    expect([...arrivalsBetween(new Set(["a", "b"]), ["a", "b", "c", "d"])]).toEqual(["c", "d"]);
    expect([...arrivalsBetween(new Set(["a"]), ["a"])]).toEqual([]);
  });

  it("calls an append the previous list with more after it, and says how many it kept", () => {
    const same = (a: number, b: number) => a === b;
    expect(appendedCount([1, 2, 3], [1, 2, 3, 4], same)).toBe(3);
    expect(appendedCount([1, 2, 3], [1, 2, 3, 4, 5], same)).toBe(3);
  });

  it("calls anything else a replacement: a shorter list, the same list, or a changed item", () => {
    const same = (a: number, b: number) => a === b;
    expect(appendedCount([1, 2, 3], [1, 2, 3], same)).toBeNull();
    expect(appendedCount([1, 2, 3], [1, 2], same)).toBeNull();
    expect(appendedCount([1, 2, 3], [1, 9, 3, 4], same)).toBeNull();
    expect(appendedCount([], [1], same)).toBe(0);
  });
});
