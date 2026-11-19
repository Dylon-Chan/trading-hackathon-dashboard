import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import type { Engine } from "./engine";

/** The whole API: one route over the current publication. Nothing here reaches Qoder. */
export function createApp(engine: Engine): Hono {
  const app = new Hono();

  app.get("/data/*", (c) => {
    const resource = engine.current().get(c.req.path.slice("/data/".length));
    if (resource === null) return c.notFound();
    if (c.req.header("if-none-match") === resource.etag) return c.body(null, 304);
    return c.body(resource.body, 200, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-cache",
      etag: resource.etag,
    });
  });

  app.use("/*", serveStatic({ root: "./dist/web" }));
  return app;
}
