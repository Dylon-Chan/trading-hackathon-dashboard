import { useLayoutEffect, useRef, type ReactNode } from "react";
import styles from "./PillTabs.module.css";

export interface TabOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly disabled?: boolean;
  readonly mono?: boolean;
}

/** A track with an ink indicator that slides to the selected tab. */
export function PillTabs<Value extends string>(props: {
  readonly options: readonly TabOption<Value>[];
  readonly value: Value;
  readonly onChange: (value: Value) => void;
  readonly label?: string;
}): ReactNode {
  const { options, value, onChange, label } = props;
  const trackRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const selectedRef = useRef<HTMLButtonElement | null>(null);

  useLayoutEffect(() => {
    const track = trackRef.current;
    const indicator = indicatorRef.current;
    if (track === null || indicator === null) return;
    const place = (): void => {
      const selected = selectedRef.current;
      if (selected === null) {
        indicator.style.width = "0px";
        return;
      }
      indicator.style.width = `${selected.offsetWidth}px`;
      indicator.style.transform = `translateX(${selected.offsetLeft}px)`;
    };
    place();
    const frame = requestAnimationFrame(() => {
      indicator.dataset["animate"] = "";
    });
    const observer = new ResizeObserver(place);
    observer.observe(track);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [value, options]);

  return (
    <div className={styles["track"]} ref={trackRef} role="group" aria-label={label}>
      <span className={styles["indicator"]} ref={indicatorRef} aria-hidden="true" />
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={selected ? selectedRef : undefined}
            type="button"
            className={`${styles["tab"] ?? ""}${option.mono === true ? " num" : ""}`}
            aria-pressed={selected}
            disabled={option.disabled === true}
            onClick={() => {
              onChange(option.value);
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
