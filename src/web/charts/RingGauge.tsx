import type { ReactNode } from "react";
import type { LimitGauge, LimitId } from "../../contract/dashboard";
import { formatNumber, formatRatio } from "../format";
import styles from "./Ring.module.css";

const LABELS: Readonly<Record<LimitId, string>> = {
  "largest-position": "Largest position",
  "gross-exposure": "Gross exposure",
  "open-positions": "Open positions",
  "orders-today": "Orders today",
  "distinct-tickers": "Distinct tickers",
  "risk-per-trade": "Risk per trade",
};

const CENTRE = 36;
const RADIUS = 28;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function limitLabel(id: LimitId): string {
  return LABELS[id];
}

export function formatLimitValue(gauge: Pick<LimitGauge, "unit">, value: number | null): string {
  if (value === null) return "—";
  return gauge.unit === "count" ? formatNumber(value, 0) : formatRatio(value, value >= 1 ? 0 : 1);
}

/** The bound that binds first: the smallest for a ceiling, the largest for a floor. */
export function bindingBound(gauge: LimitGauge): number {
  const values = gauge.bounds.map((bound) => bound.value);
  return gauge.sense === "at-most" ? Math.min(...values) : Math.max(...values);
}

function pointOnRing(fraction: number, radius: number): { readonly x: number; readonly y: number } {
  const angle = fraction * 2 * Math.PI;
  return { x: CENTRE + radius * Math.sin(angle), y: CENTRE - radius * Math.cos(angle) };
}

/** A ring that fills to `usage`, with a tick on the ring at each bound and a dot where the session's peak reached. */
export function RingGauge({ gauge }: { readonly gauge: LimitGauge }): ReactNode {
  const scale = Math.max(...gauge.bounds.map((bound) => bound.value));
  const fraction = gauge.usage === null ? 0 : Math.min(1, Math.max(0, gauge.usage / scale));
  const tone = gauge.status === "breached" ? "tripped" : gauge.status === "near" ? "watch" : "ok";
  const cap = bindingBound(gauge);
  const peak = gauge.peak === null ? null : pointOnRing(Math.min(1, gauge.peak / scale), RADIUS);
  const detail = [
    `${LABELS[gauge.id]} ${formatLimitValue(gauge, gauge.usage)}`,
    gauge.peak === null ? null : `peak ${formatLimitValue(gauge, gauge.peak)}`,
    ...gauge.bounds.map((bound) => `${bound.owner} ${gauge.sense === "at-least" ? "minimum" : "cap"} ${formatLimitValue(gauge, bound.value)}`),
  ]
    .filter((part): part is string => part !== null)
    .join(", ");
  return (
    <figure className={styles["figure"]} aria-label={detail} title={detail}>
      <div className={styles["ring"]}>
        <svg viewBox="0 0 72 72" aria-hidden="true">
          {fraction > 0 ? (
            <circle
              className={styles["arc"]}
              data-tone={tone}
              cx={CENTRE}
              cy={CENTRE}
              r={RADIUS}
              strokeDasharray={`${Math.max(1.5, fraction * CIRCUMFERENCE)} ${CIRCUMFERENCE}`}
              transform={`rotate(-90 ${CENTRE} ${CENTRE})`}
            />
          ) : null}
          {gauge.bounds.map((bound) => {
            const inner = pointOnRing(Math.min(1, bound.value / scale), RADIUS - 5);
            const outer = pointOnRing(Math.min(1, bound.value / scale), RADIUS + 5);
            return <line key={bound.owner} className={styles["boundTick"]} x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} />;
          })}
          {peak === null || gauge.peak === gauge.usage ? null : <circle className={styles["peak"]} cx={peak.x} cy={peak.y} r={4} />}
        </svg>
        <span className={`num ${styles["core"] ?? ""}`}>{formatLimitValue(gauge, gauge.usage)}</span>
      </div>
      <figcaption className={styles["caption"]}>
        <span className={styles["name"]}>{LABELS[gauge.id]}</span>
        <span className={`num ${styles["cap"] ?? ""}`}>
          {gauge.sense === "at-least" ? "min" : "cap"} {formatLimitValue(gauge, cap)}
        </span>
      </figcaption>
    </figure>
  );
}
