import type { ReactNode } from "react";
import { heartbeatState, type Heartbeat, type HeartbeatState } from "../../contract/dashboard";
import { useNow } from "../data";
import { useChangeToken } from "../motion";
import { Age } from "../ui/Text";
import { StatusLamp, type LampTone } from "../ui/Status";

const WORDS: Readonly<Record<HeartbeatState, { readonly tone: LampTone; readonly word: string }>> = {
  ok: { tone: "ok", word: "Beating" },
  late: { tone: "tripped", word: "Late" },
  idle: { tone: "idle", word: "Idle" },
  unknown: { tone: "idle", word: "Unknown" },
};

/** The state is judged here, from the browser's clock. */
export function HeartbeatDot({ heartbeat }: { readonly heartbeat: Heartbeat }): ReactNode {
  const now = useNow(15);
  const { tone, word } = WORDS[heartbeatState(heartbeat, now)];
  const beat = useChangeToken(heartbeat.lastBeatAt);
  return (
    <StatusLamp tone={tone} pulse={tone === "ok" ? beat : 0}>
      {word}
      {heartbeat.lastBeatAt === null ? null : (
        <>
          {" "}
          <span className="sr-only">last run </span>
          <Age since={heartbeat.lastBeatAt} reserve />
        </>
      )}
    </StatusLamp>
  );
}
