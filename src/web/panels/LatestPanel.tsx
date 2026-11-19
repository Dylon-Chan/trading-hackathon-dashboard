import { m } from "motion/react";
import type { ReactNode } from "react";
import type { Dashboard } from "../../contract/dashboard";
import { useDecisionPage, useSelectedDate } from "../data";
import { useMediaQuery } from "../ui/useMediaQuery";
import { AGENT_LABELS, symbolOf } from "../labels";
import type { Span } from "../pages";
import { DURATION, EASE, SPRING, rowDelay, useArrivals, useReducedMotion } from "../motion";
import { hrefForDate } from "../route";
import { Card, Clock, Untrusted } from "../ui";
import { ActionPill, entryAt, latestDecisions, type DisplayRow } from "./decisionRows";
import styles from "./Panels.module.css";

const TITLE = "Latest decisions";

const ARRIVAL_DROP = 8;
/** Each row has a fixed height and sits at a place set by transform, so a new line moves the others without moving the layout. */
const ROW_HEIGHT = 40;
const NARROW_ROW_HEIGHT = 64;
const NARROW = "(width < 640px)";

function Entry({ entry, doc, index, height, arrived }: { readonly entry: DisplayRow; readonly doc: Dashboard; readonly index: number; readonly height: number; readonly arrived: boolean }): ReactNode {
  const first = entry.kind === "decision" ? entry.row : entry.rows[0];
  const reduced = useReducedMotion();
  const top = index * height;
  const delay = rowDelay(index);
  const initial = reduced ? false : arrived ? { opacity: 0, y: top - ARRIVAL_DROP } : delay === null ? { opacity: 1, y: top } : { opacity: 0, y: top };
  if (first === undefined) return null;
  return (
    <m.li
      className={`${styles["feedRow"] ?? ""}${arrived ? ` ${styles["feedArrived"] ?? ""}` : ""}`}
      style={{ height }}
      initial={initial}
      animate={{ opacity: 1, y: top }}
      transition={{ opacity: { duration: DURATION.base, ease: EASE.out, delay: arrived ? 0 : (delay ?? 0) }, y: SPRING.soft }}
    >
      <span className={styles["feedTime"]}>
        <Clock at={entryAt(entry)} calendar={doc.calendar} seconds />
      </span>
      <span className={styles["feedAgent"]}>{AGENT_LABELS[first.agent]}</span>
      <span className={styles["feedAction"]}>
        <ActionPill action={entry.kind === "decision" ? entry.row.action : "SKIP"} />
      </span>
      <span className={`num ${styles["feedSymbol"] ?? ""}`}>{entry.kind === "skips" ? `×${entry.rows.length}` : entry.row.ticker === null ? "—" : symbolOf(entry.row.ticker)}</span>
      <span className={styles["feedReason"]}>
        <Untrusted text={first.reason} clamp={1} />
      </span>
    </m.li>
  );
}

/** Mounts once the day's lines exist, so what is already there is not mistaken for what arrived. */
function Feed({ entries, doc, scope }: { readonly entries: readonly DisplayRow[]; readonly doc: Dashboard; readonly scope: string }): ReactNode {
  const arrivals = useArrivals(entries.map((entry) => entry.id), scope);
  const height = useMediaQuery(NARROW) ? NARROW_ROW_HEIGHT : ROW_HEIGHT;
  return (
    <ul className={styles["feed"]} aria-label={TITLE} style={{ height: entries.length * height }}>
      {entries.map((entry, index) => (
        <Entry key={entry.id} entry={entry} doc={doc} index={index} height={height} arrived={arrivals.has(entry.id)} />
      ))}
    </ul>
  );
}

export function LatestPanel({ doc, span }: { readonly doc: Dashboard; readonly span: Span }): ReactNode {
  const [selected] = useSelectedDate();
  const { data: page } = useDecisionPage(selected);
  const panel = doc.features.decisions;
  const error = panel.state === "error" ? panel.source : null;
  if (selected === null || panel.state === "empty") return <Card title={TITLE} span={span} error={error} empty="No decisions yet" />;
  if (page === null) return <Card title={TITLE} span={span} error={error} loading />;
  const entries = latestDecisions(page.rows);
  if (entries.length === 0) return <Card title={TITLE} span={span} error={error} empty="No decisions yet" />;
  return (
    <Card title={TITLE} span={span} error={error} to={hrefForDate("/decisions", selected)}>
      <Feed entries={entries} doc={doc} scope={selected} />
    </Card>
  );
}
