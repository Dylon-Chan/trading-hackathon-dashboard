import { FEATURES } from "../../contract/dashboard";
import { formatNumber, formatRatio } from "../format";
import type { PanelComponent } from "../panels";
import { hrefFor, useRoute } from "../route";
import { Card, Signed, Stat } from "../ui";
import styles from "./Panels.module.css";

/** Cumulative return leads. Everything else is a figure in a ruled grid, Sharpe with its sample size and error. */
export const MetricsPanel: PanelComponent<"metrics"> = ({ view, span, rows, error }) => {
  const route = useRoute();
  const { trades, sharpe } = view;
  return (
    <Card title={FEATURES.metrics.title} span={span} rows={rows} error={error} to={hrefFor("/trades", route)}>
      <div className={styles["hero"]}>
        <Stat label="Cumulative return" size="hero">
          <Signed value={view.cumulativeReturn} format="percent" />
        </Stat>
        <Stat label="Equity">{view.latestEquity === null ? "—" : `$${formatNumber(view.latestEquity.equity)}`}</Stat>
      </div>
      <div className={styles["grid2"]}>
        <div className={styles["cell"]}>
          <Stat label="Max drawdown">
            <Signed value={-view.maxDrawdown.intraday} format="percent" />
          </Stat>
        </div>
        <div className={styles["cell"]}>
          <Stat label="Worst day">
            <Signed value={view.worstDay === null ? null : view.worstDay.dayReturn} format="percent" />
          </Stat>
        </div>
        <div className={styles["cell"]}>
          <Stat label={`Sharpe, n = ${sharpe.n}`}>
            {sharpe.annualised === null ? "—" : formatNumber(sharpe.annualised)}
            {sharpe.standardError === null ? null : <span className={styles["plus"]}> ±{formatNumber(sharpe.standardError)}</span>}
          </Stat>
        </div>
        <div className={styles["cell"]}>
          <Stat label="Hit rate">{trades.hitRate === null ? "—" : formatRatio(trades.hitRate, 0)}</Stat>
        </div>
        <div className={styles["cell"]}>
          <Stat label="Expectancy">
            <Signed value={trades.expectancyUsd} format="usd" />
          </Stat>
        </div>
        <div className={styles["cell"]}>
          <Stat label="Profit factor">{trades.profitFactor === null ? "—" : formatNumber(trades.profitFactor)}</Stat>
        </div>
      </div>
    </Card>
  );
};
