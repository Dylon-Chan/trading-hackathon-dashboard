import { engineOptionsFromEnv, openEngine } from "./engine";
import { writeSite } from "./site";

/** `pnpm export`: one sync, then `dist/site` with the built web bundle and every published resource. */
async function main(): Promise<void> {
  const engine = await openEngine(engineOptionsFromEnv(process.env));
  const published = await engine.refresh();
  const report = await writeSite(published, "dist/web", "dist/site");
  console.log(`export: wrote dist/site with ${report.resources} resources${report.opensFromDisk ? "" : " (the bundle is a module, so open it through a web server, not from disk)"}`);
}

await main();
