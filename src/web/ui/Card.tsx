import type { ReactNode } from "react";
import type { SourceStatus } from "../../contract/dashboard";
import type { Span } from "../pages";
import { cx } from "./cx";
import styles from "./Card.module.css";

const SOURCE_NAMES: Readonly<Record<SourceStatus["source"], string>> = {
  "memory-store": "Qoder memory store",
  sessions: "Qoder sessions",
};

export interface CardProps {
  readonly title?: string;
  /** Columns of the 12-column bento grid. */
  readonly span?: Span;
  readonly rows?: 2 | undefined;
  /** Makes the whole card a link and turns on the 2px hover lift. Cards with controls inside must not set it. */
  readonly to?: string | undefined;
  readonly aside?: ReactNode;
  /** The panel has no data: one muted line, centred. `children` is ignored. */
  readonly empty?: string;
  /** A source failed: one line naming it above `children`, which hold the last good data if there is any. */
  readonly error?: SourceStatus["source"] | null;
  /** Skeleton blocks, no spinner. */
  readonly loading?: boolean;
  readonly children?: ReactNode;
}

/** The one card. Surface, 20px radius, 1px line, layered shadow, 24px padding. */
export function Card({ title, span = 12, rows, to, aside, empty, error = null, loading = false, children }: CardProps): ReactNode {
  const failed = error !== null;
  return (
    <section className={cx(styles["card"], to !== undefined && styles["linked"], styles[`s${span}`], rows === 2 && styles["r2"])}>
      {to === undefined ? null : <a className={styles["stretch"]} href={to} aria-label={title} />}
      {title === undefined && aside === undefined ? null : (
        <header className={styles["head"]}>
          {title === undefined ? <span /> : <h2 className={styles["title"]}>{title}</h2>}
          {aside === undefined ? null : <div className={styles["aside"]}>{aside}</div>}
        </header>
      )}
      <div className={styles["body"]}>
        {failed ? (
          <p className={cx(styles["error"], empty !== undefined || (children === undefined && !loading) ? styles["errorOnly"] : false)} role="status">
            <span className={styles["errorDot"]} aria-hidden="true" />
            {SOURCE_NAMES[error]} unavailable
          </p>
        ) : null}
        {loading ? (
          <div className={styles["skeleton"]} aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        ) : empty !== undefined && !failed ? (
          <p className={styles["empty"]}>{empty}</p>
        ) : (
          children
        )}
      </div>
    </section>
  );
}
