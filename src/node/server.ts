import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { engineOptionsFromEnv, openEngine } from "./engine";

async function main(): Promise<void> {
  const engine = await openEngine(engineOptionsFromEnv(process.env));
  const stop = new AbortController();
  process.once("SIGINT", () => stop.abort());
  void engine.run(stop.signal);
  serve({ fetch: createApp(engine).fetch, hostname: "127.0.0.1", port: Number(process.env["PORT"] ?? 4173) });
}

void main();
