import { AnimatePresence, domMax, LazyMotion, m, MotionConfig, useTransform } from "motion/react";
import { Children, isValidElement, useState, type ReactNode } from "react";
import { DURATION, EASE, IMMEDIATE, EnterIndex, SPRING, entranceDelay, useEnterIndex, useLive, useReducedMotion, useStart, useTweened } from "../motion";
import { cx } from "./cx";
import styles from "./Motion.module.css";

/** Loads the animation features once and honours the reader's reduced-motion setting. Everything else in the page uses `m.*`, never `motion.*`. */
export function MotionRoot({ children }: { readonly children: ReactNode }): ReactNode {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domMax} strict>
        {children}
      </LazyMotion>
    </MotionConfig>
  );
}

/** Numbers a grid's children, so each card's entrance is delayed by its place. */
export function Ordered({ children }: { readonly children: ReactNode }): ReactNode {
  return Children.toArray(children).map((child, index) => (
    <EnterIndex.Provider key={isValidElement(child) && child.key !== null ? child.key : index} value={index}>
      {child}
    </EnterIndex.Provider>
  ));
}

const RISE_PX = 10;

/** A card's entrance: it rises 10px and fades in, later the further along the grid it sits. `order` places a panel's second and third card after its first. */
export function Enter({ className, order = 0, children }: { readonly className?: string; readonly order?: number; readonly children: ReactNode }): ReactNode {
  const delay = entranceDelay(useEnterIndex() + order);
  const initial = useStart({ opacity: 0, y: RISE_PX });
  return (
    <m.div
      className={className}
      initial={initial}
      animate={{ opacity: 1, y: 0 }}
      transition={{ opacity: { duration: DURATION.base, ease: EASE.out, delay }, y: { ...SPRING.soft, delay } }}
    >
      {children}
    </m.div>
  );
}

/** Holds a page while it leaves: it fades out fast, and comes back at once so the next page's cards run their own entrance. */
export function Stage({ leaving, children }: { readonly leaving: boolean; readonly children: ReactNode }): ReactNode {
  return (
    <m.div animate={{ opacity: leaving ? 0 : 1 }} transition={leaving ? { duration: DURATION.quick, ease: EASE.out } : IMMEDIATE}>
      {children}
    </m.div>
  );
}

export type Flash = "signed" | "neutral";

/**
 * A figure that counts to its value. It prints through `format` on every frame, so the text is always one the
 * formatter would write. The box keeps the widest text it has shown, so a neighbour never moves.
 * `flash` marks a change a poll delivered with a 2px underline: gain or loss colour by direction for `signed`, ink for `neutral`.
 */
export function Num({ value, format, flash, className }: { readonly value: number; readonly format: (value: number) => string; readonly flash?: Flash | undefined; readonly className?: string }): ReactNode {
  const target = format(value);
  const live = useLive(value, target);
  const tweened = useTweened(value);
  const text = useTransform(tweened, (latest) => format(latest));
  const reduced = useReducedMotion();
  const [chars, setChars] = useState(target.length);
  if (target.length > chars) setChars(target.length);
  const tone = flash === "signed" ? (live.direction === 1 ? "gain" : live.direction === -1 ? "loss" : "neutral") : "neutral";
  return (
    <span className={cx(styles["num"], className)} style={{ minWidth: `${chars}ch` }}>
      <span className="sr-only">{target}</span>
      <m.span aria-hidden="true">{text}</m.span>
      {flash === undefined || reduced || live.token === 0 ? null : (
        <m.span
          key={live.token}
          className={styles["flash"]}
          data-tone={tone}
          aria-hidden="true"
          initial={{ scaleX: 0, opacity: 1 }}
          animate={{ scaleX: [0, 1, 1], opacity: [1, 1, 0] }}
          transition={{ duration: DURATION.draw, times: [0, 0.35, 1], ease: EASE.out }}
        />
      )}
    </span>
  );
}

/** One element that springs between the items of a group. Give each group its own `id`, or the indicator would fly between groups. */
export function Indicator({ id, active, className }: { readonly id: string; readonly active: boolean; readonly className: string }): ReactNode {
  return active ? <m.span layoutId={id} className={className} transition={SPRING.snappy} aria-hidden="true" /> : null;
}

/** Keeps a child on screen while its exit animation runs. */
export function Presence({ children }: { readonly children: ReactNode }): ReactNode {
  return <AnimatePresence initial={false}>{children}</AnimatePresence>;
}
