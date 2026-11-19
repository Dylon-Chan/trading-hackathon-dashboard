import { scaleSqrt } from "d3-scale";
import type { ReactNode } from "react";
import type { FunnelDay, FunnelStageId, ReasonCount } from "../../contract/dashboard";
import { formatNumber } from "../format";
import { Grow, Num } from "../ui/Motion";
import { Untrusted } from "../ui/Text";
import styles from "./Funnel.module.css";

export const STAGE_NAMES: Readonly<Record<FunnelStageId, string>> = {
  scouted: "Scouted",
  proposed: "Proposed",
  approved: "Approved",
  filled: "Filled",
  exited: "Exited",
};

export const LOSS_NAMES: Readonly<Record<FunnelStageId, string>> = {
  scouted: "Dropped at scouting",
  proposed: "Skipped by the Strategist",
  approved: "Rejected by the Risk Manager",
  filled: "Cancelled before a fill",
  exited: "Still open",
};

const formatCount = (value: number): string => formatNumber(value, 0);

/** Stage bars on a square-root scale, so a stage of 3 beside a stage of 20 stays visible. The count is the journal record count. */
export function FunnelChart({ day }: { readonly day: FunnelDay }): ReactNode {
  const peak = Math.max(1, ...day.stages.map((stage) => stage.records));
  const width = scaleSqrt().domain([0, peak]).range([0, 100]);
  return (
    <ol className={styles["funnel"]} aria-label="Decision funnel">
      {day.stages.map((stage, index) => (
        <li key={stage.stage} className={styles["stage"]} title={`${stage.distinct} distinct`}>
          <span className={styles["name"]}>{STAGE_NAMES[stage.stage]}</span>
          <span className={styles["track"]} aria-hidden="true">
            {stage.records === 0 ? null : <Grow className={styles["bar"] ?? ""} index={index} percent={Math.max(4, width(stage.records))} />}
          </span>
          <span className={`num ${styles["count"] ?? ""}`}>
            <Num value={stage.records} format={formatCount} flash="neutral" />
          </span>
        </li>
      ))}
    </ol>
  );
}

export function ReasonList({ groups }: { readonly groups: readonly { readonly stage: FunnelStageId; readonly reasons: readonly ReasonCount[] }[] }): ReactNode {
  return (
    <div className={styles["reasons"]}>
      {groups.map((group) => {
        const peak = Math.max(1, ...group.reasons.map((reason) => reason.count));
        return (
          <section key={group.stage} className={styles["group"]} aria-label={LOSS_NAMES[group.stage]}>
            <h3 className={styles["groupName"]}>{LOSS_NAMES[group.stage]}</h3>
            <ul className={styles["group"]}>
              {group.reasons.map((reason, index) => (
                <li key={`${reason.reason.untrusted}|${String(reason.leg)}|${index}`} className={styles["reason"]}>
                  <span className={styles["reasonText"]}>
                    <Untrusted text={reason.reason} clamp={2} />
                  </span>
                  <span className={styles["thin"]} aria-hidden="true">
                    <Grow className={styles["thinFill"] ?? ""} index={index} percent={(reason.count / peak) * 100} />
                  </span>
                  <span className={`num ${styles["reasonCount"] ?? ""}`}>{formatNumber(reason.count, 0)}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
