import { describe, expect, it } from "vitest";
import { THEME_KEY, THEMES, nextTheme, parseTheme, readTheme, writeTheme } from "../../src/web/theme";

function memoryStorage(initial: Record<string, string> = {}) {
  const held = new Map(Object.entries(initial));
  return { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value), held };
}

const blocked = {
  getItem: (): never => {
    throw new Error("storage is blocked");
  },
  setItem: (): never => {
    throw new Error("storage is blocked");
  },
};

describe("the theme choice", () => {
  it("cycles light, dark, system, and round again", () => {
    expect(THEMES.map((theme) => nextTheme(theme))).toEqual(["dark", "system", "light"]);
  });

  it("reads a saved choice back", () => {
    const storage = memoryStorage();
    writeTheme(storage, "dark");
    expect(storage.held.get(THEME_KEY)).toBe("dark");
    expect(readTheme(storage)).toBe("dark");
  });

  it("follows the system when nothing valid was saved", () => {
    expect(readTheme(memoryStorage())).toBe("system");
    expect(readTheme(memoryStorage({ [THEME_KEY]: "sepia" }))).toBe("system");
    expect(parseTheme(null)).toBe("system");
  });

  it("survives storage that throws, as in a private window or with site data blocked", () => {
    expect(readTheme(blocked)).toBe("system");
    expect(() => {
      writeTheme(blocked, "light");
    }).not.toThrow();
    expect(readTheme(null)).toBe("system");
  });
});
