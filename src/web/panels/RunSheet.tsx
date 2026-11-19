import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { TradingCalendar } from "../../contract/time";
import type { Run } from "../../contract/vocabulary";
import { assertNever } from "../../contract/assert";
import { failed, outcomeWord } from "../charts/PipelineTimeline";
import { formatSeconds } from "../format";
import { AGENT_LABELS } from "../labels";
import { Button, Clock, Stat, StatusLamp, Untrusted, type LampTone } from "../ui";
import styles from "./RunSheet.module.css";

export function outcomeTone(run: Run): LampTone {
  switch (run.outcome.kind) {
    case "running":
      return "watch";
    case "ok":
      return "ok";
    case "halted":
    case "terminated":
      return "tripped";
    default:
      return assertNever(run.outcome);
  }
}

/** The session's threads on the run's own time axis: when each agent started and ended, so the gaps between them are the hand-offs. */
export function RunDetail({ run, calendar }: { readonly run: Run; readonly calendar: TradingCalendar }): ReactNode {
  const begin = run.startedAt;
  const lastEnd = run.agents.reduce<number>((latest, agent) => Math.max(latest, agent.endedAt ?? agent.startedAt), begin);
  const total = Math.max(1, (run.endedAt ?? lastEnd) - begin);
  return (
    <>
      <div className={styles["summary"]}>
        <Stat label="Started">
          <Clock at={run.startedAt} calendar={calendar} seconds />
        </Stat>
        <Stat label="Active">{formatSeconds(run.activeSeconds)}</Stat>
        <Stat label="Credits">{run.credits.toFixed(1)}</Stat>
        <Stat label="Outcome">
          <StatusLamp tone={outcomeTone(run)}>{outcomeWord(run)}</StatusLamp>
        </Stat>
      </div>
      {run.outcome.kind === "terminated" && run.outcome.stopReason !== null ? (
        <p className={styles["reason"]}>
          <Untrusted text={run.outcome.stopReason} />
        </p>
      ) : null}
      <ul className={styles["threads"]} aria-label="Agent threads">
        {run.agents.map((agent) => {
          const start = ((agent.startedAt - begin) / total) * 100;
          const end = (((agent.endedAt ?? agent.startedAt) - begin) / total) * 100;
          return (
            <li key={`${agent.agent}-${agent.startedAt}`} className={styles["thread"]}>
              <span className={styles["threadHead"]}>
                <span className={styles["threadName"]}>{AGENT_LABELS[agent.agent]}</span>
                <span className={`num ${styles["threadMeta"] ?? ""}`}>
                  {agent.role === "coordinator" ? "coordinator" : `+${formatSeconds((agent.startedAt - begin) / 1000)}`} · {formatSeconds(agent.activeSeconds)} · {agent.credits.toFixed(1)}
                </span>
              </span>
              <span className={styles["track"]} aria-hidden="true">
                <span className={styles["span"]} style={{ left: `${start}%`, width: `${Math.max(0.5, end - start)}%` }} />
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** The side sheet on the Agents page. Not modal: the timeline stays usable beside it. Escape closes it and focus goes back to where it was. */
export function RunSheet({ run, calendar, onClose }: { readonly run: Run; readonly calendar: TradingCalendar; readonly onClose: () => void }): ReactNode {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [onClose]);
  return createPortal(
    <aside className={styles["sheet"]} ref={ref} tabIndex={-1} role="dialog" aria-label={`Run ${run.title.untrusted}`} data-failed={failed(run)}>
      <div className={styles["head"]}>
        <h2 className={styles["title"]}>
          <Untrusted text={run.title} />
        </h2>
        <Button kind="quiet" onClick={onClose}>
          Close
        </Button>
      </div>
      <RunDetail run={run} calendar={calendar} />
    </aside>,
    document.body,
  );
}
