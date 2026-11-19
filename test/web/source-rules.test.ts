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

  it("animates nothing on scroll and nothing on load, apart from the side sheet and the route cross-fade", () => {
    expect(offenders(code, /IntersectionObserver|animation-timeline|scroll-timeline|requestAnimationFrame\([^)]*scroll/)).toEqual([]);
    const keyframes = styles.flatMap((file) => [...file.text.matchAll(/@keyframes\s+([\w-]+)/g)].map((match) => match[1]));
    expect(keyframes.filter((name) => name !== "sheet-in")).toEqual([]);
    expect(offenders(styles.filter((file) => file.path.startsWith("charts/")), /\banimation\s*:|@keyframes/)).toEqual([]);
  });

  it("respects prefers-reduced-motion once, globally", () => {
    expect(styles.find((file) => file.path === "styles/base.css")?.text).toMatch(/prefers-reduced-motion:\s*reduce/);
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
