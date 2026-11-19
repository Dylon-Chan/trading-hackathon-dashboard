import type { ReactNode } from "react";
import styles from "./Chart.module.css";

/** Light card that follows a chart's focus. Values lead, labels follow. Never the only way to read a value: a table sits beside every chart. */
export function Tooltip(props: {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly children: ReactNode;
}): ReactNode {
  const { x, y, width, children } = props;
  const flip = x > width * 0.6;
  return (
    <div className={styles["tooltip"]} style={{ left: flip ? undefined : x + 14, right: flip ? width - x + 14 : undefined, top: Math.max(0, y) }}>
      {children}
    </div>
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

/** The table equivalent of a chart: collapsed, one click away, on the same page. */
export function ChartTable({ label, open = false, fill = false, children }: { readonly label?: string; readonly open?: boolean; readonly fill?: boolean; readonly children: ReactNode }): ReactNode {
  return (
    <details className={`${styles["table"] ?? ""}${fill ? ` ${styles["tableFill"] ?? ""}` : ""}`} open={open}>
      <summary className={styles["tableToggle"]}>{label ?? "Table"}</summary>
      {children}
    </details>
  );
}
