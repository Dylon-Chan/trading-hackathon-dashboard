import { useRef, type ReactNode } from "react";
import { useSlide } from "./Slide";
import styles from "./PillTabs.module.css";

export interface TabOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly disabled?: boolean;
  readonly mono?: boolean;
}

export function PillTabs<Value extends string>(props: {
  readonly options: readonly TabOption<Value>[];
  readonly value: Value;
  readonly onChange: (value: Value) => void;
  readonly label?: string;
}): ReactNode {
  const { options, value, onChange, label } = props;
  const track = useRef<HTMLDivElement>(null);
  const slide = useSlide(track, value, onChange, styles["indicator"] ?? "");
  return (
    <div ref={track} className={styles["track"]} role="group" aria-label={label} data-dragging={slide.dragging} {...slide.handlers}>
      {slide.indicator}
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            className={`${styles["tab"] ?? ""}${option.mono === true ? " num" : ""}`}
            aria-pressed={selected}
            data-slide={option.value}
            data-lit={option.value === slide.lit}
            disabled={option.disabled === true}
            onClick={() => {
              onChange(option.value);
            }}
          >
            <span className={styles["label"]}>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
