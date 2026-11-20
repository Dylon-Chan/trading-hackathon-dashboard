import { engineOptionsFromEnv, openEngine } from "./engine";
import { dataBaseOf, writeSite } from "./site";

/**
 * `pnpm export`: one sync, then `dist/site` with the built web bundle and every published resource.
 * `DASHBOARD_DATA_BASE` points the page's polling at another location, such as a hosted function.
 */
async function main(): Promise<void> {
  const dataBase = dataBaseOf(process.env["DASHBOARD_DATA_BASE"]);
  const engine = await openEngine(engineOptionsFromEnv(process.env));
  const published = await engine.refresh();
  const report = await writeSite(published, "dist/web", "dist/site", dataBase);
  console.log(
    `export: wrote dist/site with ${report.resources} resources, polling ${dataBase ?? "data/"}${report.opensFromDisk ? "" : " (the bundle is a module, so open it through a web server, not from disk)"}`,
  );
}

await main();
