/**
 * Deletes memory blobs the cache index no longer points to. Takes the cache's writer lock.
 *
 *   pnpm cache:prune
 */

import { engineOptionsFromEnv } from "../src/node/engine";
import { pruneBlobs } from "../src/node/mirror";

const result = await pruneBlobs(engineOptionsFromEnv(process.env).cacheDir);
if (result === null) {
  console.error("cache:prune: another process is writing the cache. Try again when it is done.");
  process.exit(1);
}
console.log(`cache:prune: kept ${result.kept} blobs, removed ${result.removed}`);
