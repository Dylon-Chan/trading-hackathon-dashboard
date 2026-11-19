import type { ReactNode } from "react";
import { Ordered } from "./Motion";
import styles from "./Bento.module.css";

export function Bento({ children }: { readonly children: ReactNode }): ReactNode {
  return (
    <div className={styles["grid"]}>
      <Ordered>{children}</Ordered>
    </div>
  );
}
