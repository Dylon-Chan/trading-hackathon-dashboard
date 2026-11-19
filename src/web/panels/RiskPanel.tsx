import type { ReactNode } from "react";
import { FEATURES, type RiskView } from "../../contract/dashboard";
import { HeartbeatDot } from "../charts/HeartbeatDot";
import { formatDay, formatRatio } from "../format";
import { AGENT_LABELS } from "../labels";
import type { PanelComponent } from "../panels";
import { hrefFor, useRoute } from "../route";
import { Card, Clock, DataTable, Meter, StatusLamp, Untrusted, meterTone, type LampTone } from "../ui";
import styles from "./Panels.module.css";

const TONE: Readonly<Record<ReturnType<typeof meterTone>, LampTone>> = { ok: "ok", watch: "watch", tripped: "tripped" };
const TONE_WORD: Readonly<Record<ReturnType<typeof meterTone>, string>> = { ok: "Clear", watch: "Near", tripped: "Tripped" };

function RiskState({ view }: { readonly view: RiskView }): ReactNode {
  const { killSwitch, day, drawdown } = view;
  const dayUsed = day === null ? 0 : Math.max(0, -day.pnlRatio);
  return (
    <div className={styles["rows"]}>
      <div className={styles["row"]}>
        <span className={styles["label"]}>Kill switch</span>
        {killSwitch === null ? <StatusLamp tone="idle">Unknown</StatusLamp> : killSwitch.active ? <StatusLamp tone="tripped">Tripped</StatusLamp> : <StatusLamp tone="ok">Off</StatusLamp>}
      </div>
      <div className={styles["row"]}>
        {day === null ? (
          <>
            <span className={styles["label"]}>Daily loss</span>
            <StatusLamp tone="idle">No reading</StatusLamp>
          </>
        ) : (
          <Meter label={`Daily loss, ${formatDay(day.date)}`} used={dayUsed} cap={day.stopAt}>
            {formatRatio(dayUsed, 2)} of {formatRatio(day.stopAt, 1)}
          </Meter>
        )}
      </div>
      <div className={styles["row"]}>
        <Meter label="Drawdown" used={drawdown.fromStart} cap={drawdown.killAt}>
          {formatRatio(drawdown.fromStart, 2)} of {formatRatio(drawdown.killAt, 1)}
        </Meter>
      </div>
      <div className={styles["row"]}>
        <span className={styles["label"]}>Watchdog</span>
        <HeartbeatDot heartbeat={view.heartbeat} />
      </div>
    </div>
  );
}

interface Rung {
  readonly name: string;
  readonly threshold: string;
  readonly tone: LampTone;
  readonly word: string;
  /** How close this step is to firing, 0 to 1. Null for a step with no measure in the view. */
  readonly used: number | null;
}

function rungs(view: RiskView): readonly Rung[] {
  const dayUsed = view.day === null ? 0 : Math.max(0, -view.day.pnlRatio) / view.day.stopAt;
  const tripped = view.killSwitch?.active === true;
  const killUsed = tripped ? 1 : view.drawdown.fromStart / view.drawdown.killAt;
  const stopAt = view.day?.stopAt ?? 0.03;
  const lamp = (used: number): Pick<Rung, "tone" | "word"> => ({ tone: TONE[meterTone(used, 1)], word: TONE_WORD[meterTone(used, 1)] });
  return [
    { name: "Position stop", threshold: "Per trade", tone: "ok", word: "Armed", used: null },
    { name: `Day −${formatRatio(stopAt, 0)}`, threshold: "Flatten and halt", ...lamp(dayUsed), used: dayUsed },
    { name: `Account −${formatRatio(view.drawdown.killAt, 0)}`, threshold: "Kill switch", ...lamp(killUsed), used: killUsed },
  ];
}

function Ladder({ view }: { readonly view: RiskView }): ReactNode {
  const steps = rungs(view);
  const nearest = steps.reduce<number>((best, step, index) => ((step.used ?? 0) > (steps[best]?.used ?? 0) ? index : best), 0);
  return (
    <ol className={styles["ladder"]}>
      {steps.map((step, index) => (
        <li key={step.name} className={styles["rung"]} aria-current={index === nearest ? "step" : undefined}>
          <span className={styles["rungHead"]}>
            <span>{step.name}</span>
            <StatusLamp tone={step.tone}>{step.word}</StatusLamp>
          </span>
          <span className={styles["label"]}>{step.threshold}</span>
        </li>
      ))}
    </ol>
  );
}

const KIND_LAMP: Readonly<Record<RiskView["halts"][number]["kind"], { readonly tone: LampTone; readonly word: string }>> = {
  routine: { tone: "idle", word: "Routine" },
  risk: { tone: "tripped", word: "Risk" },
  failure: { tone: "watch", word: "Failure" },
};

export const RiskPanel: PanelComponent<"risk"> = ({ view, doc, size, span, rows, error }) => {
  const route = useRoute();
  if (size === "tile") {
    return (
      <Card title={FEATURES.risk.title} span={span} rows={rows} error={error} to={hrefFor("/risk", route)}>
        <RiskState view={view} />
      </Card>
    );
  }
  return (
    <>
      <Card title={FEATURES.risk.title} span={3} error={error}>
        <RiskState view={view} />
      </Card>
      <Card title="Halts and stops" span={6} order={1} error={error}>
        {view.halts.length === 0 ? (
          <p className={styles["flat"]}>None</p>
        ) : (
          <DataTable
            label="Halts and stops"
            maxHeight={300}
            rows={view.halts}
            rowKey={(halt) => halt.decisionId}
            columns={[
              { head: "Time", nowrap: true, cell: (halt) => <Clock at={halt.at} calendar={doc.calendar} withDate /> },
              { head: "Kind", nowrap: true, cell: (halt) => <StatusLamp tone={KIND_LAMP[halt.kind].tone}>{KIND_LAMP[halt.kind].word}</StatusLamp> },
              { head: "Agent", nowrap: true, cell: (halt) => AGENT_LABELS[halt.agent] },
              { head: "Reason", stack: "text", cell: (halt) => <Untrusted text={halt.reason} clamp={2} /> },
            ]}
          />
        )}
      </Card>
      <Card title="Drawdown ladder" span={3} order={2} error={error}>
        <Ladder view={view} />
      </Card>
    </>
  );
};
