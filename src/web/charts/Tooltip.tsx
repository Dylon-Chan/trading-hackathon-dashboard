import { m } from "motion/react";
import type { ReactNode } from "react";
import { DURATION, EASE, usePointer, useStart } from "../motion";
import styles from "./Chart.module.css";

/**
 * Follows the pointer on the `snappy` spring, fades and scales in from .96, and takes the other side of the point near the right edge.
 * Render it inside a `Presence` so it also fades out.
 */
export function Tooltip(props: {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly children: ReactNode;
}): ReactNode {
  const { x, y, width, children } = props;
  const flip = x > width * 0.6;
  const follow = usePointer({ x, y: Math.max(0, y) });
  const enter = useStart({ opacity: 0, scale: 0.96 });
  return (
    <m.div className={styles["tooltipAnchor"]} style={{ x: follow.x, y: follow.y }}>
      <m.div
        className={`${styles["tooltip"] ?? ""}${flip ? ` ${styles["flip"] ?? ""}` : ""}`}
        initial={enter}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: DURATION.quick, ease: EASE.out }}
      >
        {children}
      </m.div>
    </m.div>
  );
}

export function TipRow({ name, keyColor, children }: { readonly name: string; readonly keyColor?: string; readonly children: ReactNode }): ReactNode {
  return (
    <div className={styles["tipRow"]}>
      <span className={styles["tipName"]}>
        {keyColor === undefined ? null : <span className={styles["tipKey"]} style={{ background: keyColor }} aria-hidden="true" />}
        {name}
      </span>
      <span className={`num ${styles["tipValue"] ?? ""}`}>{children}</span>
    </div>
  );
}

export function TipHead({ children }: { readonly children: ReactNode }): ReactNode {
  return <div className={`num ${styles["tipHead"] ?? ""}`}>{children}</div>;
}

export function ChartTable({ label, open = false, fill = false, children }: { readonly label?: string; readonly open?: boolean; readonly fill?: boolean; readonly children: ReactNode }): ReactNode {
  return (
    <details className={`${styles["table"] ?? ""}${fill ? ` ${styles["tableFill"] ?? ""}` : ""}`} open={open}>
      <summary className={styles["tableToggle"]}>{label ?? "Table"}</summary>
      {children}
    </details>
  );
}
