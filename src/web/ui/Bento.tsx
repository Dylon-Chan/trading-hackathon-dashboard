import type { ReactNode } from "react";
import styles from "./Bento.module.css";

/** The bento grid: 12 columns. Children are `Card`s, which share a height within a row. */
export function Bento({ children }: { readonly children: ReactNode }): ReactNode {
  return <div className={styles["grid"]}>{children}</div>;
}
