import { fileURLToPath } from "node:url";
import devServer from "@hono/vite-dev-server";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// Only /data/* reaches the Hono app. Vite serves everything else, including index.html.
const DATA_ONLY = /^\/(?!data\/).*/;

export default defineConfig(({ isSsrBuild }) => ({
  root: here("./src/web"),
  base: "./",
  // Node loads .env into process.env. Vite never reads it, so no variable can reach the browser bundle.
  envDir: false,
  plugins: [react(), devServer({ entry: here("./src/node/dev-app.ts"), exclude: [DATA_ONLY] })],
  build: isSsrBuild
    ? {
        outDir: here("./dist/server"),
        emptyOutDir: true,
        rollupOptions: {
          input: { server: here("./src/node/server.ts"), export: here("./src/node/export.ts") },
          output: { entryFileNames: "[name].js" },
        },
      }
    : { outDir: here("./dist/web"), emptyOutDir: true },
}));
