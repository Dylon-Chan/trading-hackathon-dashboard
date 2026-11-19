import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("../../src/web/styles/tokens.css", import.meta.url)), "utf8");

function token(name: string): string {
  const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})\\b`).exec(css);
  if (match?.[1] === undefined) throw new Error(`--${name} is not a six-digit hex token`);
  return match[1];
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0);
}

function contrast(foreground: string, background: string): number {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

const AA = 4.5;

describe("text contrast, WCAG AA", () => {
  it.each(["bg", "surface", "surface-2", "wash"])("ink and muted read on %s", (ground) => {
    expect(contrast(token("ink"), token(ground))).toBeGreaterThanOrEqual(AA);
    expect(contrast(token("muted"), token(ground))).toBeGreaterThanOrEqual(AA);
  });

  it.each(["surface", "wash"])("gain and loss text read on %s, where signed figures sit", (ground) => {
    expect(contrast(token("gain"), token(ground))).toBeGreaterThanOrEqual(AA);
    expect(contrast(token("loss"), token(ground))).toBeGreaterThanOrEqual(AA);
  });

  it("amber is never text: ink text sits beside the amber mark, on the tint and on the surface", () => {
    expect(contrast(token("ink"), token("warn-soft"))).toBeGreaterThanOrEqual(AA);
    expect(contrast(token("ink"), token("gain-soft"))).toBeGreaterThanOrEqual(AA);
    expect(contrast(token("ink"), token("loss-soft"))).toBeGreaterThanOrEqual(AA);
  });

  it("the rail's icons and the active disc read against the rail", () => {
    expect(contrast(token("rail-icon"), token("ink"))).toBeGreaterThanOrEqual(AA);
    expect(contrast(token("bg"), token("ink"))).toBeGreaterThanOrEqual(AA);
  });

  it("marks that carry meaning clear 3:1 against the surface", () => {
    for (const name of ["gain", "loss", "warn", "series", "idle"]) expect(contrast(token(name), token("surface"))).toBeGreaterThanOrEqual(3);
  });
});
