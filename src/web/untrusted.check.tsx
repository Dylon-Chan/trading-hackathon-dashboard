import type { ReactNode } from "react";
import type { Trade } from "../contract/vocabulary";

/** Agent text cannot be used as markup or as a link target. These lines are compile errors, and this file fails to build if they stop being one. */
export function agentTextDoesNotCompileAsMarkup(trade: Trade): ReactNode {
  return (
    <>
      {/* @ts-expect-error UntrustedText is not a string, so it cannot be an href. */}
      <a href={trade.exitReason}>reason</a>
      {/* @ts-expect-error nor a React child. Only <Untrusted> unwraps it. */}
      <p>{trade.exitReason}</p>
    </>
  );
}
