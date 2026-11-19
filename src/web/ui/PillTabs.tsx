import { m } from "motion/react";
import { useId, type ReactNode } from "react";
import { Indicator } from "./Motion";
import styles from "./PillTabs.module.css";

export interface TabOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly disabled?: boolean;
  readonly mono?: boolean;
}

/** The ink pill is one element that springs to whichever tab is selected. Each group has its own, so it never flies to another group. */
export function PillTabs<Value extends string>(props: {
  readonly options: readonly TabOption<Value>[];
  readonly value: Value;
  readonly onChange: (value: Value) => void;
  readonly label?: string;
}): ReactNode {
  const { options, value, onChange, label } = props;
  const group = useId();
  return (
    <m.div layoutScroll className={styles["track"]} role="group" aria-label={label}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            className={`${styles["tab"] ?? ""}${option.mono === true ? " num" : ""}`}
            aria-pressed={selected}
            disabled={option.disabled === true}
            onClick={() => {
              onChange(option.value);
            }}
          >
            <Indicator id={group} active={selected} className={styles["indicator"] ?? ""} />
            <span className={styles["label"]}>{option.label}</span>
          </button>
        );
      })}
    </m.div>
  );
}
