import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../src/web", import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]));
}

const files = walk(root).map((path) => ({ path: relative(root, path), text: readFileSync(path, "utf8") }));
const styles = files.filter((file) => file.path.endsWith(".css"));
const code = files.filter((file) => /\.(ts|tsx)$/.test(file.path));

function offenders(list: readonly { path: string; text: string }[], pattern: RegExp): string[] {
  return list.filter((file) => pattern.test(file.text)).map((file) => file.path);
}

describe("the design rules the brief set, held as tests because no stylelint is installed", () => {
  it("keeps colour literals in styles/tokens.css", () => {
    const outside = [...styles, ...code].filter((file) => file.path !== "styles/tokens.css");
    expect(offenders(outside, /#[0-9a-fA-F]{3,8}\b(?![-\w])/)).toEqual([]);
    expect(offenders(outside, /\b(?:rgb|rgba|hsl|hsla|oklch)\(/)).toEqual([]);
  });

  it("sets no font size under 13px", () => {
    const small: string[] = [];
    for (const file of [...styles, ...code]) {
      for (const match of file.text.matchAll(/font-?[sS]ize\s*[:=]\s*["']?(\d+(?:\.\d+)?)px/g)) {
        if (Number(match[1]) < 13) small.push(`${file.path}: ${match[0]}`);
      }
    }
    expect(small).toEqual([]);
    const tokenSizes = [...(styles.find((file) => file.path === "styles/tokens.css")?.text.matchAll(/--t-[a-z]+:\s*(\d+)px/g) ?? [])].map((match) => Number(match[1]));
    expect(Math.min(...tokenSizes)).toBeGreaterThanOrEqual(13);
  });

  it("never injects markup", () => {
    expect(offenders(code, /dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML/)).toEqual([]);
  });

  it("makes no request to another origin and loads nothing from a CDN", () => {
    expect(offenders([...code, ...styles], /https?:\/\//)).toEqual([]);
    expect(offenders([...code, ...styles], /@import\s+url|googleapis|cdn\./)).toEqual([]);
  });

  it("calls fetch in data.ts only", () => {
    expect(offenders(code.filter((file) => file.path !== "data.ts"), /\bfetch\(/)).toEqual([]);
  });

  it("drives nothing from scroll position", () => {
    expect(offenders(code, /animation-timeline|scroll-timeline|useScroll|useInView|whileInView|addEventListener\(["']scroll["']|requestAnimationFrame\([^)]*scroll/)).toEqual([]);
    expect(offenders(styles, /animation-timeline|scroll-timeline|scroll-driven/)).toEqual([]);
  });

  it("keeps every duration, easing, spring and delay in motion.ts", () => {
    const own = code.filter((file) => file.path !== "motion.ts");
    expect(offenders(own, /\b(?:duration|stiffness|damping|delay)\s*:\s*\d/)).toEqual([]);
    expect(offenders(own, /\bease\s*:\s*\[/)).toEqual([]);
  });

  it("stops every loop and every transition under reduced motion, and pauses the loops in a hidden tab", () => {
    const base = styles.find((file) => file.path === "styles/base.css")?.text ?? "";
    const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*\}/.exec(base)?.[0] ?? "";
    expect(reduced).toMatch(/animation:\s*none\s*!important/);
    expect(reduced).toMatch(/transition:\s*none\s*!important/);
    expect(base).toMatch(/html\[data-hidden\][\s\S]*animation-play-state:\s*paused/);
  });

  it("starts the reduced-motion switch before the first render", () => {
    const entry = files.find((file) => file.path === "main.tsx")?.text ?? "";
    expect(entry.indexOf("watchMotionPreference();")).toBeGreaterThan(-1);
    expect(entry.indexOf("watchMotionPreference();")).toBeLessThan(entry.indexOf("createRoot(root)"));
  });

  it("has no violet", () => {
    expect(offenders(styles, /violet|purple|lavender/i)).toEqual([]);
  });

  it("imports at the top of a file", () => {
    const late = code.filter((file) => {
      const lines = file.text.split("\n");
      const firstCode = lines.findIndex((line) => /^(const|let|var|function|export|class|type|interface)\b/.test(line));
      return firstCode !== -1 && lines.slice(firstCode).some((line) => /^import\s/.test(line));
    });
    expect(late.map((file) => file.path)).toEqual([]);
  });
});
