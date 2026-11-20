import { useState, type ReactNode } from "react";
import { useReducedMotion } from "../motion";
import timeline from "./Timeline.module.css";

/**
 * One run on a timeline. At first sight it fades in at a delay set by how far along the day it sits, so a day's marks arrive
 * left to right, or pops in with a soft ring when it appeared live. A day has a hundred marks, so both are CSS: a hundred
 * animated components would cost the first frame more than the fade is worth. The entrance is fixed when the mark mounts, so
 * it never replays. A running session breathes until it finishes.
 */
export function Mark(props: {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly tone: string;
  readonly fadeDelay: number;
  readonly arrived: boolean;
  readonly running: boolean;
}): ReactNode {
  const { x, y, width, height, tone, fadeDelay, arrived, running } = props;
  const [popped] = useState(arrived);
  const reduced = useReducedMotion();
  const className = `${timeline["mark"] ?? ""} ${tone} ${timeline[popped ? "markPop" : "markIn"] ?? ""}${running ? ` ${timeline["running"] ?? ""}` : ""}`;
  return (
    <>
      <rect className={className} style={popped ? undefined : { animationDelay: `${Math.round(fadeDelay * 1000)}ms` }} x={x} y={y} width={width} height={height} rx={2} />
      {arrived && !reduced ? <rect className={timeline["arrival"]} x={x - 3} y={y - 3} width={width + 6} height={height + 6} rx={4} /> : null}
    </>
  );
}
