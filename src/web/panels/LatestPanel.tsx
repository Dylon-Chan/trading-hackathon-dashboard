import type { ReactNode } from "react";
import type { Dashboard } from "../../contract/dashboard";
import { useDecisionPage, useSelectedDate } from "../data";
import { AGENT_LABELS, symbolOf } from "../labels";
import type { Span } from "../pages";
import { hrefForDate } from "../route";
import { Card, Clock, Untrusted } from "../ui";
import { ActionPill, entryAt, latestDecisions, type DisplayRow } from "./decisionRows";
import styles from "./Panels.module.css";

const TITLE = "Latest decisions";

function Entry({ entry, doc }: { readonly entry: DisplayRow; readonly doc: Dashboard }): ReactNode {
  const first = entry.kind === "decision" ? entry.row : entry.rows[0];
  if (first === undefined) return null;
  return (
    <li className={styles["feedRow"]}>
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
    </li>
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
      <ul className={styles["feed"]} aria-label={TITLE}>
        {entries.map((entry) => (
          <Entry key={entry.id} entry={entry} doc={doc} />
        ))}
      </ul>
    </Card>
  );
}
