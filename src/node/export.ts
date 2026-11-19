import { cp, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { engineOptionsFromEnv, openEngine } from "./engine";

/** Writes `dist/site`: the built web bundle plus every published resource under `data/`. */
async function exportSite(outDir: string): Promise<void> {
  const engine = await openEngine(engineOptionsFromEnv(process.env));
  const published = await engine.refresh();
  await cp("dist/web", outDir, { recursive: true });
  for (const path of published.paths()) {
    const resource = published.get(path);
    if (resource === null) continue;
    const file = join(outDir, "data", path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, resource.body);
  }
}

await exportSite("dist/site");
