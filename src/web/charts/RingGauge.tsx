import type { ReactNode } from "react";
import type { LimitGauge, LimitId } from "../../contract/dashboard";
import { formatNumber, formatRatio } from "../format";
import { meterTone } from "../ui/Status";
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
  if (gauge.unit === "count") return formatNumber(value, 0);
  return formatRatio(value, value >= 1 ? 0 : value >= 0.01 ? 1 : 2);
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

type Tone = "ok" | "watch" | "tripped";

const STATUS_TONES: Readonly<Record<LimitGauge["status"], Tone>> = { ok: "ok", near: "watch", breached: "tripped", unknown: "ok" };

/**
 * A ring that fills to `usage`, with a tick on the ring at each bound. After the close, with the account flat,
 * it fills to the session's peak instead, so the ring still shows how far the day went. A dot marks the peak
 * whenever the ring is not already filled to it.
 */
export function RingGauge({ gauge, atRest }: { readonly gauge: LimitGauge; readonly atRest: boolean }): ReactNode {
  const scale = Math.max(...gauge.bounds.map((bound) => bound.value));
  const cap = bindingBound(gauge);
  const flat = gauge.usage === null || gauge.usage === 0;
  const drawn = atRest && flat && gauge.peak !== null ? gauge.peak : gauge.usage;
  const fraction = drawn === null ? 0 : Math.min(1, Math.max(0, drawn / scale));
  const tone: Tone = drawn === gauge.usage || gauge.sense === "at-least" ? STATUS_TONES[gauge.status] : meterTone(drawn ?? 0, cap);
  const peak = gauge.peak === null || gauge.peak === drawn ? null : pointOnRing(Math.min(1, gauge.peak / scale), RADIUS);
  const usageText = formatLimitValue(gauge, gauge.usage);
  const peakText = gauge.peak === null ? null : formatLimitValue(gauge, gauge.peak);
  const detail = [
    `${LABELS[gauge.id]} ${usageText}`,
    peakText === null ? null : `peak ${peakText}`,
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
          {peak === null ? null : <circle className={styles["peak"]} cx={peak.x} cy={peak.y} r={4} />}
        </svg>
        <span className={`num ${styles["core"] ?? ""}`}>{usageText}</span>
      </div>
      <figcaption className={styles["caption"]}>
        <span className={styles["name"]}>{LABELS[gauge.id]}</span>
        <span className={`num ${styles["cap"] ?? ""}`}>
          {gauge.sense === "at-least" ? "min" : "cap"} {formatLimitValue(gauge, cap)}
        </span>
        {peakText === null || peakText === usageText ? null : <span className={`num ${styles["cap"] ?? ""}`}>peak {peakText}</span>}
      </figcaption>
    </figure>
  );
}
