import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

const readme: Plugin = {
  name: "function-readme",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "README.md", source: readFileSync(here("./src/portable/README.md"), "utf8") });
  },
};

/** `pnpm build:function`: `src/portable/live.ts` and everything it imports, as one ES module with no imports. */
export default defineConfig({
  publicDir: false,
  envDir: false,
  plugins: [readme],
  build: {
    outDir: here("./dist/function"),
    emptyOutDir: true,
    target: "es2022",
    minify: false,
    lib: { entry: here("./src/portable/live.ts"), formats: ["es"], fileName: () => "live.mjs" },
  },
});
