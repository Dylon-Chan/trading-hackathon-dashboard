/**
 * Deletes memory blobs the cache index no longer points to. Takes the cache's writer lease.
 *
 *   pnpm cache:prune
 */

import { engineOptionsFromEnv } from "../src/node/engine";
import { fileStore } from "../src/node/file-store";
import { pruneBlobs } from "../src/portable/mirror";

const result = await pruneBlobs(fileStore(engineOptionsFromEnv(process.env).cacheDir));
if (result === null) {
  console.error("cache:prune: another process is writing the cache. Try again when it is done.");
  process.exit(1);
}
console.log(`cache:prune: kept ${result.kept} blobs, removed ${result.removed}`);
