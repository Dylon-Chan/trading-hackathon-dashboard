import type { PipelineView } from "../../contract/dashboard";
import type { Books } from "../books";

/**
 * Feature 8. Runs grouped by date; failed = outcome terminated or halted
 * (`halted` already means a failure halt. A 15:50 flatten leaves the run `ok`.)
 */
export function derivePipeline(books: Books): PipelineView {
  throw new Error("not implemented");
}
