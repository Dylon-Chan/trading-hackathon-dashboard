import { LayoutGrid, List, Moon, ShieldCheck, Sun, SunMoon, TrendingUp, Workflow, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { SessionDate } from "../../contract/time";
import { useDashboard, useNow, useSelectedDate } from "../data";
import { formatDay } from "../format";
import { PAGES, type PageId, type PageSpec } from "../pages";
import { hrefFor, useRoute } from "../route";
import { dataChip, daysWithData, type ChipTone } from "../session";
import { cycleTheme, useTheme, type Theme } from "../theme";
import { Age } from "./Text";
import { PillTabs } from "./PillTabs";
import styles from "./Shell.module.css";

const ICONS: Readonly<Record<PageSpec["icon"], LucideIcon>> = {
  grid: LayoutGrid,
  list: List,
  trend: TrendingUp,
  shield: ShieldCheck,
  flow: Workflow,
};

const CHIP_NAMES: Readonly<Record<ChipTone, string>> = {
  live: "Live",
  stale: "Stale",
  closed: "Market closed",
  unreachable: "Unreachable",
};

const THEME_ICONS: Readonly<Record<Theme, LucideIcon>> = { light: Sun, dark: Moon, system: SunMoon };

function ThemeControl(): ReactNode {
  const theme = useTheme();
  const Icon = THEME_ICONS[theme];
  return (
    <button type="button" className={styles["item"]} aria-label={`Theme, ${theme}`} onClick={cycleTheme}>
      <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
      <span className={styles["tip"]} aria-hidden="true">
        Theme
      </span>
    </button>
  );
}

function DataChip(): ReactNode {
  const { data: doc, unreachable } = useDashboard();
  const now = useNow(15);
  if (doc === null) return null;
  const { tone, ageSeconds } = dataChip(doc, now, unreachable);
  const synced = ageSeconds === null ? null : ((now - ageSeconds * 1000) as typeof now);
  return (
    <p className={styles["chip"]} role="status" title={CHIP_NAMES[tone]}>
      <span className={styles["dot"]} data-tone={tone} aria-hidden="true" />
      <span className="sr-only">{CHIP_NAMES[tone]}, updated </span>
      {synced === null ? "No sync yet" : <Age since={synced} />}
    </p>
  );
}

function DayPills(): ReactNode {
  const { data: doc } = useDashboard();
  const [selected, select] = useSelectedDate();
  if (doc === null || selected === null) return null;
  const withData = daysWithData(doc);
  return (
    <div className={styles["days"]}>
      <PillTabs<SessionDate>
        label="Session day"
        value={selected}
        onChange={select}
        options={doc.calendar.sessions.map((date) => ({ value: date, label: formatDay(date), mono: true, disabled: !withData.has(date) }))}
      />
    </div>
  );
}

/** True once the page has scrolled off its top. A sentinel at the top says so, so nothing reads the scroll position. */
function useStuck(): readonly [boolean, RefObject<HTMLDivElement | null>] {
  const [stuck, setStuck] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = sentinel.current;
    if (node === null) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      setStuck(entry !== undefined && !entry.isIntersecting);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, []);
  return [stuck, sentinel];
}

export function Shell({ page, children }: { readonly page: PageId; readonly children: ReactNode }): ReactNode {
  const route = useRoute();
  const [stuck, sentinel] = useStuck();
  return (
    <>
      <div className={styles["sentinel"]} ref={sentinel} aria-hidden="true" />
      <a className={styles["skip"]} href="#content" onClick={(event) => { event.preventDefault(); document.getElementById("content")?.focus(); }}>
        Skip to content
      </a>
      <nav className={styles["rail"]} aria-label="Pages">
        <div className={styles["group"]}>
          {(Object.keys(PAGES) as PageId[]).map((id) => {
            const spec = PAGES[id];
            const Icon = ICONS[spec.icon];
            return (
              <a key={id} className={styles["item"]} href={hrefFor(spec.path, route)} aria-current={id === page ? "page" : undefined} aria-label={spec.title}>
                <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
                <span className={styles["tip"]} aria-hidden="true">
                  {spec.title}
                </span>
              </a>
            );
          })}
        </div>
        <ThemeControl />
      </nav>
      <header className={styles["bar"]} data-stuck={stuck}>
        <div className={styles["header"]}>
          <div className={styles["titleBox"]}>
            <h1 className={styles["title"]}>{PAGES[page].title}</h1>
          </div>
          <div className={styles["controls"]}>
            <DayPills />
            <DataChip />
          </div>
        </div>
      </header>
      <main className={styles["main"]} id="content" tabIndex={-1}>
        {children}
      </main>
    </>
  );
}
