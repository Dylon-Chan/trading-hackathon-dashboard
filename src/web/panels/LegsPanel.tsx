import { CumulativeRChart } from "../charts/CumulativeRChart";
import { MINUS } from "../format";
import { LEG_LABELS } from "../labels";
import type { PanelComponent } from "../panels";
import { Card, SegmentBar, Signed, Stat, StatusLamp, type LampTone } from "../ui";
import styles from "./Panels.module.css";

const STATE: Readonly<Record<"ok" | "watch" | "invalidated", { readonly tone: LampTone; readonly word: string }>> = {
  ok: { tone: "ok", word: "Within rule" },
  watch: { tone: "watch", word: "Watch" },
  invalidated: { tone: "tripped", word: "Invalidated" },
};

/** One card per leg: cumulative R, trades toward the sample, the state as a lamp and the rule in one line. */
export const LegsPanel: PanelComponent<"legs"> = ({ view, span, error }) => (
  <>
    {view.legs.map((leg) => {
      const { reachable, documented } = leg;
      const rule =
        reachable.cumulativeRAtOrBelow === null
          ? `Negative expectancy over ${documented.minTrades} trades`
          : `Invalid at ${MINUS}${Math.abs(reachable.cumulativeRAtOrBelow)}R after ${reachable.minTrades} trades, or negative expectancy over ${documented.minTrades}`;
      return (
        <Card
          key={leg.leg}
          title={LEG_LABELS[leg.leg]}
          span={(span / 2) as 3}
          error={error}
          aside={<StatusLamp tone={STATE[leg.state].tone}>{STATE[leg.state].word}</StatusLamp>}
        >
          <Stat label="Cumulative R">
            <Signed value={leg.cumulativeR} format="r" />
          </Stat>
          <CumulativeRChart leg={leg} />
          <div className={styles["progress"]}>
            <SegmentBar used={leg.closed} cap={reachable.minTrades} />
            <div className={styles["progressText"]}>
              <span>Closed trades</span>
              <span className="num">
                {leg.closed} of {reachable.minTrades}
              </span>
            </div>
          </div>
          <p className={styles["legRule"]}>{rule}</p>
        </Card>
      );
    })}
  </>
);
