import { FEATURES } from "../../contract/dashboard";
import { formatNumber, formatRatio } from "../format";
import type { PanelComponent } from "../panels";
import { hrefFor, useRoute } from "../route";
import { Card, Num, SignedNum, Stat } from "../ui";
import styles from "./Panels.module.css";

const formatHitRate = (value: number): string => formatRatio(value, 0);

export const MetricsPanel: PanelComponent<"metrics"> = ({ view, span, rows, error }) => {
  const route = useRoute();
  const { trades, sharpe } = view;
  return (
    <Card title={FEATURES.metrics.title} span={span} rows={rows} error={error} to={hrefFor("/trades", route)}>
      <Stat label="Cumulative return" size="hero">
        <SignedNum value={view.cumulativeReturn} format="percent" flash="signed" />
      </Stat>
      <div className={styles["grid2"]}>
        <div className={styles["cell"]}>
          <Stat label="Max drawdown">
            <SignedNum value={-view.maxDrawdown.intraday} format="percent" flash="signed" />
          </Stat>
        </div>
        <div className={styles["cell"]}>
          <Stat label="Worst day">
            <SignedNum value={view.worstDay === null ? null : view.worstDay.dayReturn} format="percent" flash="signed" />
          </Stat>
        </div>
        <div className={styles["cell"]}>
          <Stat label={`Sharpe, n = ${sharpe.n}`}>
            {sharpe.annualised === null ? "—" : <Num value={sharpe.annualised} format={formatNumber} flash="neutral" />}
            {sharpe.standardError === null ? null : <span className={styles["plus"]}> ±{formatNumber(sharpe.standardError)}</span>}
          </Stat>
        </div>
        <div className={styles["cell"]}>
          <Stat label="Hit rate">{trades.hitRate === null ? "—" : <Num value={trades.hitRate} format={formatHitRate} flash="neutral" />}</Stat>
        </div>
        <div className={styles["cell"]}>
          <Stat label="Expectancy">
            <SignedNum value={trades.expectancyUsd} format="usd" flash="signed" />
          </Stat>
        </div>
        <div className={styles["cell"]}>
          <Stat label="Profit factor">{trades.profitFactor === null ? "—" : <Num value={trades.profitFactor} format={formatNumber} flash="neutral" />}</Stat>
        </div>
      </div>
    </Card>
  );
};
