import type { ReactNode } from "react";
import { cx } from "./cx";
import styles from "./Status.module.css";

export type LampTone = "ok" | "watch" | "tripped" | "idle";

/** A 12px disc with a soft outer ring, always beside a word. A lamp reports state. It is never a control. */
export function StatusLamp({ tone, children }: { readonly tone: LampTone; readonly children: ReactNode }): ReactNode {
  return (
    <span className={styles["lamp"]}>
      <span className={styles["disc"]} data-tone={tone} aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}

export type MeterTone = "ok" | "watch" | "tripped";

/** Where `used` sits against `cap`: amber from 80% of the cap, burnt orange at the cap. The tick marks the cap. */
export function meterTone(used: number, cap: number): MeterTone {
  return used >= cap ? "tripped" : used >= cap * 0.8 ? "watch" : "ok";
}

const METER_HEADROOM = 1.25;

/** An 8px inset track with a pill fill and a tick at the cap. The track runs to 125% of the cap so a breach shows past the tick. */
export function Meter({ label, used, cap, children }: { readonly label: string; readonly used: number; readonly cap: number; readonly children: ReactNode }): ReactNode {
  const scale = cap * METER_HEADROOM;
  const width = Math.min(1, Math.max(0, used / scale)) * 100;
  const tone = meterTone(used, cap);
  return (
    <div className={styles["meter"]}>
      <div className={styles["meterHead"]}>
        <span className={styles["meterLabel"]}>{label}</span>
        <span className={cx("num", styles["meterValue"])}>{children}</span>
      </div>
      <div className={styles["track"]} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={cap} aria-valuenow={Math.min(used, cap)}>
        <span className={styles["fill"]} data-tone={tone} style={{ width: `${width}%` }} />
        <span className={styles["tick"]} style={{ left: `${(1 / METER_HEADROOM) * 100}%` }} />
      </div>
    </div>
  );
}

/** Equal segments with 2px gaps. `used` of `cap` filled. */
export function SegmentBar({ used, cap, segments = cap }: { readonly used: number; readonly cap: number; readonly segments?: number }): ReactNode {
  const filled = Math.round(Math.min(1, Math.max(0, used / cap)) * segments);
  return (
    <div className={styles["segments"]} role="meter" aria-valuemin={0} aria-valuemax={cap} aria-valuenow={Math.min(used, cap)} aria-label="Progress toward the sample">
      {Array.from({ length: segments }, (_, index) => (
        <span key={index} className={styles["segment"]} data-filled={index < filled} />
      ))}
    </div>
  );
}

export function Button({ kind, onClick, children }: { readonly kind: "solid" | "quiet"; readonly onClick: () => void; readonly children: ReactNode }): ReactNode {
  return (
    <button type="button" className={cx(styles["button"], styles[kind])} onClick={onClick}>
      {children}
    </button>
  );
}

/** The tactile switch. Used for view options only. The dashboard has no control that acts on the trading system. */
export function Switch({ label, on, onChange }: { readonly label: string; readonly on: boolean; readonly onChange: (on: boolean) => void }): ReactNode {
  return (
    <label className={styles["switch"]}>
      <input className={styles["switchInput"]} type="checkbox" role="switch" checked={on} onChange={(event) => { onChange(event.target.checked); }} />
      <span className={styles["switchTrack"]}>
        <span className={styles["switchKnob"]} />
      </span>
      {label}
    </label>
  );
}
