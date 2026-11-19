import { useState } from "react";
import { FEATURES, FUNNEL_STAGES, type FunnelDay, type FunnelStage, type ReasonCount } from "../../contract/dashboard";
import { FunnelChart, ReasonList } from "../charts/FunnelChart";
import { useSelectedDate } from "../data";
import { formatDay } from "../format";
import type { PanelComponent } from "../panels";
import { hrefFor, useRoute } from "../route";
import { Card, PillTabs } from "../ui";

type Scope = "all" | "day";

function merge(days: readonly FunnelDay[]): FunnelDay {
  const stages = FUNNEL_STAGES.map((id): FunnelStage => {
    const parts = days.flatMap((day) => day.stages.filter((stage) => stage.stage === id));
    const lost = new Map<string, ReasonCount>();
    for (const stage of parts) {
      for (const reason of stage.lostBefore) {
        const key = `${reason.reason.untrusted}|${String(reason.leg)}`;
        const held = lost.get(key);
        lost.set(key, held === undefined ? reason : { ...held, count: held.count + reason.count });
      }
    }
    return {
      stage: id,
      records: parts.reduce((sum, stage) => sum + stage.records, 0),
      distinct: parts.reduce((sum, stage) => sum + stage.distinct, 0),
      lostBefore: [...lost.values()].sort((a, b) => b.count - a.count),
    };
  });
  return { date: days[0]?.date ?? ("" as FunnelDay["date"]), stages };
}

/** The overview tile shows the picked day. The Decisions page shows the funnel beside the reasons, with a tab for all days. */
export const FunnelPanel: PanelComponent<"funnel"> = ({ view, size, span, rows, error }) => {
  const route = useRoute();
  const [selected] = useSelectedDate();
  const [scope, setScope] = useState<Scope>("day");
  const picked = view.days.find((day) => day.date === selected) ?? null;
  const mode: Scope = scope === "all" || picked === null ? "all" : "day";
  const day = mode === "all" ? (view.days.length === 0 ? null : merge(view.days)) : picked;

  if (size === "tile") {
    return (
      <Card title={FEATURES.funnel.title} span={span} rows={rows} error={error} to={hrefFor("/decisions", route)} {...(picked === null ? { empty: "No candidates yet" } : {})}>
        {picked === null ? null : <FunnelChart day={picked} />}
      </Card>
    );
  }
  const groups = day === null ? [] : day.stages.flatMap((stage) => (stage.lostBefore.length === 0 ? [] : [{ stage: stage.stage, reasons: stage.lostBefore }]));
  return (
    <>
      <Card
        title={FEATURES.funnel.title}
        span={5}
        error={error}
        aside={
          <PillTabs<Scope>
            label="Range"
            value={mode}
            onChange={setScope}
            options={[
              { value: "day", label: picked === null ? "Day" : formatDay(picked.date), mono: picked !== null, disabled: picked === null },
              { value: "all", label: "All" },
            ]}
          />
        }
        {...(day === null ? { empty: "No candidates yet" } : {})}
      >
        {day === null ? null : <FunnelChart day={day} />}
      </Card>
      <Card title="Skip and reject reasons" span={7} error={error} {...(groups.length === 0 ? { empty: "No skips or rejects yet" } : {})}>
        {groups.length === 0 ? null : <ReasonList groups={groups} />}
      </Card>
    </>
  );
};
