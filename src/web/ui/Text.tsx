import type { ReactNode } from "react";
import { exchangeClockOf, sessionDateOf, type Instant, type TradingCalendar } from "../../contract/time";
import type { UntrustedJson, UntrustedText } from "../../contract/vocabulary";
import { useNow } from "../data";
import { ageParts, formatClock, formatDay, formatSigned, type SignedFormat } from "../format";
import { cx } from "./cx";
import { Num, type Flash } from "./Motion";
import styles from "./Text.module.css";

/** The only component that unwraps `UntrustedText`. Emits a text node. Never a link, never HTML. */
export function Untrusted({ text, clamp }: { readonly text: UntrustedText; readonly clamp?: 1 | 2 | 3 }): ReactNode {
  return (
    <span className={cx(styles["untrusted"], clamp !== undefined && styles[`clamp${clamp}`])} title={clamp === undefined ? undefined : text.untrusted}>
      {text.untrusted}
    </span>
  );
}

export function UntrustedBlock({ content }: { readonly content: UntrustedJson | UntrustedText }): ReactNode {
  const value = "untrustedJson" in content ? content.untrustedJson : content.untrusted;
  return (
    <pre className={styles["block"]} tabIndex={0}>
      {value}
    </pre>
  );
}

/** Green for a gain and burnt orange for a loss, and those two colours appear nowhere else. A sign always comes with the figure. */
export function Signed({ value, format }: { readonly value: number | null; readonly format: SignedFormat }): ReactNode {
  if (value === null) return <span className={cx("num", styles["none"])}>{"—"}</span>;
  const { text, direction } = formatSigned(value, format);
  return <span className={cx("num", direction === 1 && styles["gain"], direction === -1 && styles["loss"])}>{text}</span>;
}

/** A signed figure that counts to its value. Its colour follows the sign it ends on. */
export function SignedNum({ value, format, flash }: { readonly value: number | null; readonly format: SignedFormat; readonly flash?: Flash | undefined }): ReactNode {
  if (value === null) return <span className={styles["none"]}>{"—"}</span>;
  const { direction } = formatSigned(value, format);
  return (
    <span className={cx(direction === 1 && styles["gain"], direction === -1 && styles["loss"])}>
      <Num value={value} format={(latest) => formatSigned(latest, format).text} flash={flash} />
    </span>
  );
}

export function Stat({ label, children, size = "stat" }: { readonly label: string; readonly children: ReactNode; readonly size?: "stat" | "hero" }): ReactNode {
  return (
    <div className={styles["stat"]}>
      <span className={styles["statLabel"]}>{label}</span>
      <span className={cx("num", styles["statValue"], size === "hero" && styles["hero"])}>{children}</span>
    </div>
  );
}

export function Clock({ at, calendar, withDate = false, seconds = false }: { readonly at: Instant; readonly calendar: TradingCalendar; readonly withDate?: boolean; readonly seconds?: boolean }): ReactNode {
  const clock = formatClock(at, calendar.timezone, seconds);
  return (
    <span className="num" title={`${sessionDateOf(at, calendar)} ${exchangeClockOf(at, calendar)} ET`}>
      {withDate ? `${formatDay(sessionDateOf(at, calendar))} ${clock}` : clock}
    </span>
  );
}

/** `reserve` holds the width of the longest age, "10 min ago", so a refresh does not move what sits beside it. */
export function Age({ since, reserve = false }: { readonly since: Instant | null; readonly reserve?: boolean }): ReactNode {
  const now = useNow(15);
  const className = cx(styles["age"], reserve && styles["ageReserved"]);
  if (since === null) return <span className={className}>never</span>;
  const { value, unit } = ageParts(Math.max(0, (now - since) / 1000));
  return value === null ? (
    <span className={className}>just now</span>
  ) : (
    <span className={className}>
      <span className="num">{value}</span> {unit} ago
    </span>
  );
}
