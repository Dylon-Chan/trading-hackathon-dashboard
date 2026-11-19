import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("../../src/web/styles/tokens.css", import.meta.url)), "utf8");

type Tokens = ReadonlyMap<string, string>;

function declarations(body: string): Tokens {
  return new Map([...body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((match) => [match[1] ?? "", (match[2] ?? "").trim()]));
}

/** The text between the braces of the first rule that opens with `selector`. */
function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`tokens.css has no ${selector} rule`);
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
}

const light = declarations(block(":root"));
const darkAttribute = declarations(block(":root[data-theme='dark']"));
const darkQuery = declarations(block(":root:not([data-theme='light'])"));

const themes: Readonly<Record<"light" | "dark", Tokens>> = { light, dark: new Map([...light, ...darkAttribute]) };

function resolve(theme: Tokens, name: string): string {
  const value = theme.get(name);
  if (value === undefined) throw new Error(`--${name} is not a token`);
  const alias = /^var\(--([a-z0-9-]+)\)$/.exec(value)?.[1];
  return alias === undefined ? value : resolve(theme, alias);
}

function colour(theme: "light" | "dark", name: string): string {
  const value = resolve(themes[theme], name);
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) throw new Error(`--${name} is not a six-digit hex token in the ${theme} set: ${value}`);
  return value;
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0);
}

function contrast(foreground: string, background: string): number {
  const [bright, dim] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return ((bright ?? 0) + 0.05) / ((dim ?? 0) + 0.05);
}

const AA = 4.5;
const MARK = 3;
const THEME_NAMES = ["light", "dark"] as const;

describe.each(THEME_NAMES)("contrast in the %s theme", (theme) => {
  const ratio = (foreground: string, background: string): number => contrast(colour(theme, foreground), colour(theme, background));

  it.each(["bg", "surface", "surface-2", "wash"])("ink and muted text read on %s", (ground) => {
    expect(ratio("ink", ground)).toBeGreaterThanOrEqual(AA);
    expect(ratio("muted", ground)).toBeGreaterThanOrEqual(AA);
  });

  it.each(["surface", "wash"])("gain and loss text read on %s, where signed figures sit", (ground) => {
    expect(ratio("gain", ground)).toBeGreaterThanOrEqual(AA);
    expect(ratio("loss", ground)).toBeGreaterThanOrEqual(AA);
  });

  it("ink text beside a mark reads on each tint, because the tint is never text", () => {
    for (const tint of ["warn-soft", "gain-soft", "loss-soft"]) expect(ratio("ink", tint)).toBeGreaterThanOrEqual(AA);
  });

  it("the rail's icons, its hover state and its active disc read against the rail", () => {
    expect(ratio("rail-icon", "rail")).toBeGreaterThanOrEqual(AA);
    expect(ratio("rail-icon-hover", "rail")).toBeGreaterThanOrEqual(AA);
    expect(ratio("rail-disc-ink", "rail-disc")).toBeGreaterThanOrEqual(AA);
    expect(ratio("rail-disc", "rail")).toBeGreaterThanOrEqual(MARK);
  });

  it("text set in the ground colour reads on ink: the tooltip, the selected pill and the skip link", () => {
    expect(ratio("bg", "ink")).toBeGreaterThanOrEqual(AA);
  });

  it("marks that carry meaning clear 3:1 against the surface", () => {
    for (const name of ["gain", "loss", "warn", "series", "idle", "ink", "muted"]) expect(ratio(name, "surface")).toBeGreaterThanOrEqual(MARK);
  });

  it("the card sits off the ground: the surface differs from the ground", () => {
    expect(ratio("surface", "bg")).toBeGreaterThan(1.02);
  });
});

describe("the dark set", () => {
  it("is the same in the attribute rule and in the system-preference rule", () => {
    expect([...darkQuery].sort()).toEqual([...darkAttribute].sort());
  });

  it("overrides every colour and every shadow the light set defines", () => {
    const colourOrShadow = [...light].filter(([name, value]) => /^#[0-9a-fA-F]{6}$/.test(value) || name.startsWith("elev-") || name.startsWith("shadow-")).map(([name]) => name);
    expect(colourOrShadow.filter((name) => !darkAttribute.has(name))).toEqual([]);
  });

  it("is warm near-black, not blue-black: red and green channels lead the blue one on the ground and surfaces", () => {
    for (const name of ["bg", "surface", "surface-2"]) {
      const hex = colour("dark", name);
      const [red, green, blue] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
      expect(red).toBeGreaterThanOrEqual(blue ?? 0);
      expect(green).toBeGreaterThanOrEqual(blue ?? 0);
    }
  });

  it("declares the colour scheme so native controls follow it", () => {
    expect(darkAttribute.get("color-scheme")).toBeUndefined();
    expect(block(":root[data-theme='dark']")).toMatch(/color-scheme:\s*dark/);
    expect(block(":root")).toMatch(/color-scheme:\s*light/);
  });
});
