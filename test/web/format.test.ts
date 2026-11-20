import { describe, expect, it } from "vitest";
import { instantFromIso, parseSessionDate } from "../../src/contract/time";
import * as format from "../../src/web/format";

function instant(iso: string) {
  const parsed = instantFromIso(iso);
  if (parsed === null) throw new Error(iso);
  return parsed;
}

function day(text: string) {
  const parsed = parseSessionDate(text);
  if (parsed === null) throw new Error(text);
  return parsed;
}

describe("signed figures", () => {
  it("prefix every non-zero figure with a sign and use a true minus", () => {
    expect(format.formatSigned(347.19, "usd").text).toBe("+$347.19");
    expect(format.formatSigned(-152.725, "usd").text).toBe(`${format.MINUS}$152.73`);
    expect(format.formatSigned(0.0025144, "percent").text).toBe("+0.25%");
    expect(format.formatSigned(-0.000934, "percent").text).toBe(`${format.MINUS}0.09%`);
    expect(format.formatSigned(1.7179, "r").text).toBe("+1.72R");
  });

  it("never prints a signed zero", () => {
    expect(format.formatSigned(-0.001, "usd")).toEqual({ text: "$0.00", direction: 0 });
    expect(format.formatSigned(0.00001, "percent")).toEqual({ text: "0.00%", direction: 0 });
  });

  it("groups thousands", () => {
    expect(format.formatUsd(100251.442)).toBe("$100,251.44");
    expect(format.formatUsd(-1234.5)).toBe(`${format.MINUS}$1,234.50`);
  });
});

describe("times and ages", () => {
  it("reads an age as the unit a person would say", () => {
    expect(format.formatAge(10)).toBe("just now");
    expect(format.formatAge(120)).toBe("2 min ago");
    expect(format.formatAge(7200)).toBe("2 h ago");
    expect(format.formatAge(3 * 86_400)).toBe("3 d ago");
  });

  it("writes durations without a seconds figure that has outgrown its unit", () => {
    expect(format.formatSeconds(9.5)).toBe("9.5 s");
    expect(format.formatSeconds(158)).toBe("2 m 38 s");
    expect(format.formatSeconds(7860)).toBe("2 h 11 m");
  });

  it("shows exchange time, not the browser's", () => {
    const at = instant("2026-11-18T17:05:33Z");
    expect(format.formatClock(at, "America/New_York")).toBe("12:05");
    expect(format.formatClock(at, "America/New_York", true)).toBe("12:05:33");
    expect(format.formatDay(day("2026-11-07"))).toBe("Nov 7");
  });

  it("turns an issue code into a sentence", () => {
    expect(format.humanise("exit-logged-twice")).toBe("Exit logged twice");
  });
});

describe("formatCountdown", () => {
  it("writes hours, minutes and seconds for a session countdown", () => {
    expect(format.formatCountdown(4 * 3600_000 + 12 * 60_000 + 8_000)).toBe("4:12:08");
    expect(format.formatCountdown(41 * 60_000 + 10_000)).toBe("0:41:10");
  });

  it("drops the hours under an hour for the next-run countdown, and keeps them above", () => {
    expect(format.formatCountdown(2 * 60_000 + 41_000, "auto")).toBe("2:41");
    expect(format.formatCountdown(59 * 60_000 + 59_000, "auto")).toBe("59:59");
    expect(format.formatCountdown(3600_000, "auto")).toBe("1:00:00");
  });

  it("rounds up, so a second left never reads zero, and floors at zero once past", () => {
    expect(format.formatCountdown(1)).toBe("0:00:01");
    expect(format.formatCountdown(0)).toBe("0:00:00");
    expect(format.formatCountdown(-5_000)).toBe("0:00:00");
  });
});
