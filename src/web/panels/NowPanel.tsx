import type { ReactNode } from "react";
import { assertNever } from "../../contract/assert";
import type { Dashboard } from "../../contract/dashboard";
import type { Instant } from "../../contract/time";
import { useNow } from "../data";
import { useChangeToken } from "../motion";
import { formatCountdown, formatDay, formatNumber, formatRatio, formatWeekdayClock } from "../format";
import { nextRun, nowFigures, type NextRun } from "../now";
import type { Span } from "../pages";
import { sessionState, type SessionState } from "../session";
import { Card, Num, SignedNum, StatusLamp, type LampTone } from "../ui";
import styles from "./Now.module.css";

const DAY_MILLISECONDS = 86_400_000;

const formatDollars = (value: number): string => `$${formatNumber(value)}`;

function Cell({ label, children }: { readonly label: string; readonly children: ReactNode }): ReactNode {
  return (
    <div className={styles["cell"]}>
      <span className={styles["label"]}>{label}</span>
      {children}
    </div>
  );
}

interface SessionWords {
  readonly word: string;
  readonly tone: LampTone;
  /** Whether `next` is the open or the close. */
  readonly verb: "opens" | "closes";
}

function wordsOf(state: SessionState): SessionWords {
  switch (state.kind) {
    case "pre-market":
      return { word: "Pre-market", tone: "idle", verb: "opens" };
    case "open":
      return { word: "Open", tone: "ok", verb: "closes" };
    case "half-day-open":
      return { word: "Half day open", tone: "ok", verb: "closes" };
    case "closed":
      return { word: "Closed", tone: "idle", verb: "opens" };
    default:
      return assertNever(state);
  }
}

/** Under a day it counts down. Past a day it names the moment, because a countdown of 62 hours says little. */
function countdownText(verb: SessionWords["verb"], next: Instant | null, now: Instant, timezone: string): string | null {
  if (next === null) return null;
  const remaining = next - now;
  return remaining > DAY_MILLISECONDS ? `${verb} ${formatWeekdayClock(next, timezone)}` : `${verb} in ${formatCountdown(remaining)}`;
}

function SessionCell({ doc, now }: { readonly doc: Dashboard; readonly now: Instant }): ReactNode {
  const state = sessionState(doc.calendar, now);
  const { word, tone, verb } = wordsOf(state);
  const countdown = countdownText(verb, state.next, now, doc.calendar.timezone);
  return (
    <Cell label="Session">
      <div className={styles["line"]}>
        <span className={styles["word"]}>
          <StatusLamp tone={tone}>{word}</StatusLamp>
        </span>
        {countdown === null ? null : <span className={`num ${styles["aside"] ?? ""}`}>{countdown}</span>}
      </div>
    </Cell>
  );
}

const RUN_TONES: Readonly<Record<NextRun["kind"], LampTone>> = { in: "ok", due: "ok", idle: "idle", late: "tripped", unknown: "idle" };

function nextRunText(run: NextRun, now: Instant): string {
  switch (run.kind) {
    case "in":
      return `in ${formatCountdown(run.at - now, "auto")}`;
    case "due":
      return "Due now";
    case "idle":
      return "Idle";
    case "late":
      return "Late";
    case "unknown":
      return "Unknown";
    default:
      return assertNever(run);
  }
}

export function NowPanel({ doc, span }: { readonly doc: Dashboard; readonly span: Span }): ReactNode {
  const now = useNow(1);
  const { equity, today, exposure, heartbeat } = nowFigures(doc);
  const run = heartbeat === null ? null : nextRun(heartbeat, now);
  const beat = useChangeToken(heartbeat?.lastBeatAt ?? null);
  return (
    <Card hero label="Now" span={span}>
      <div className={styles["strip"]}>
        <Cell label="Equity">
          <div className={styles["line"]}>
            <span className={`num ${styles["equity"] ?? ""}`}>{equity === null ? "—" : <Num value={equity} format={formatDollars} flash="signed" />}</span>
          </div>
        </Cell>
        <Cell label={today === null || today.date === doc.focus ? "Today" : formatDay(today.date)}>
          <div className={styles["line"]}>
            <span className={`num ${styles["value"] ?? ""}`}>{today === null ? "—" : <SignedNum value={today.pnl} format="usd" flash="signed" />}</span>
            {today === null ? null : (
              <span className={`num ${styles["aside"] ?? ""}`}>
                <SignedNum value={today.ratio} format="percent" flash="signed" />
              </span>
            )}
          </div>
        </Cell>
        <SessionCell doc={doc} now={now} />
        <Cell label="Positions">
          <div className={styles["line"]}>
            {exposure === null ? (
              <span className={`num ${styles["value"] ?? ""}`}>—</span>
            ) : exposure.count === 0 ? (
              <span className={styles["word"]}>Flat</span>
            ) : (
              <>
                <span className={`num ${styles["value"] ?? ""}`}>
                  <Num value={exposure.count} format={(value) => formatNumber(value, 0)} flash="neutral" />
                </span>
                <span className={`num ${styles["aside"] ?? ""}`}>
                  <Num value={exposure.gross} format={(value) => formatRatio(value, 1)} flash="neutral" /> gross
                </span>
              </>
            )}
          </div>
        </Cell>
        <Cell label="Next run">
          <div className={styles["line"]}>
            {run === null ? (
              <span className={`num ${styles["value"] ?? ""}`}>—</span>
            ) : (
              <span className={`num ${styles["value"] ?? ""}`}>
                <StatusLamp tone={RUN_TONES[run.kind]} pulse={RUN_TONES[run.kind] === "ok" ? beat : 0}>
                  {nextRunText(run, now)}
                </StatusLamp>
              </span>
            )}
          </div>
        </Cell>
      </div>
    </Card>
  );
}
