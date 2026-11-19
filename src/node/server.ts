import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { engineOptionsFromEnv, openEngine } from "./engine";

async function main(): Promise<void> {
  const engine = await openEngine(engineOptionsFromEnv(process.env));
  const stop = new AbortController();
  const port = Number(process.env["PORT"] ?? 4173);
  const server = serve({ fetch: createApp(engine).fetch, hostname: "127.0.0.1", port }, () => console.log(`dashboard: http://127.0.0.1:${port}`));
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      stop.abort();
      server.close();
    });
  }
  await engine.run(stop.signal);
}

void main();
