import { m } from "motion/react";
import type { ReactNode } from "react";
import { DURATION, EASE, SPRING, useReducedMotion, useStart } from "../motion";
import timeline from "./Timeline.module.css";

const POP_FROM = 0.6;
const RING_FROM = 0.6;

/**
 * One run on a timeline. It fades in at a delay set by how far along the day it sits, so a day's marks arrive left to right.
 * A run that appears live pops in with a soft ring instead. A running one breathes until it finishes.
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
  const reduced = useReducedMotion();
  const hidden = useStart(arrived ? { opacity: 0, scale: POP_FROM } : { opacity: 0 });
  return (
    <>
      <m.rect
        className={`${timeline["mark"] ?? ""} ${tone}${running ? ` ${timeline["running"] ?? ""}` : ""}`}
        x={x}
        y={y}
        width={width}
        height={height}
        rx={2}
        initial={hidden}
        animate={{ opacity: 1, scale: 1 }}
        transition={arrived ? SPRING.snappy : { duration: DURATION.base, ease: EASE.out, delay: fadeDelay }}
      />
      {arrived && !reduced ? (
        <m.rect
          className={timeline["arrival"]}
          x={x - 3}
          y={y - 3}
          width={width + 6}
          height={height + 6}
          rx={4}
          initial={{ opacity: RING_FROM }}
          animate={{ opacity: 0 }}
          transition={{ duration: DURATION.slow, ease: EASE.out }}
        />
      ) : null}
    </>
  );
}
