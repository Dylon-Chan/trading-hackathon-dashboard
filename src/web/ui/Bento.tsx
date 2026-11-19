import type { ReactNode } from "react";
import styles from "./Bento.module.css";

export function Bento({ children }: { readonly children: ReactNode }): ReactNode {
  return <div className={styles["grid"]}>{children}</div>;
}
