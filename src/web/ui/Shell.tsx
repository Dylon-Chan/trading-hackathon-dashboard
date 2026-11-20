import { LayoutGrid, List, Moon, ShieldCheck, Sun, SunMoon, TrendingUp, Workflow, type LucideIcon } from "lucide-react";
import { m } from "motion/react";
import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode, type RefObject } from "react";
import type { SessionDate } from "../../contract/time";
import { useDashboard, useNow, useSelectedDate } from "../data";
import { formatDay } from "../format";
import { PAGE_KEYS, useShortcuts } from "../keys";
import { DELAY, DURATION, EASE, SPRING, usePollToken, useStart } from "../motion";
import { PAGES, type PageId, type PageSpec } from "../pages";
import { hrefFor, useRoute } from "../route";
import { dataChip, daysWithData, type ChipTone } from "../session";
import { cycleTheme, useTheme, type Theme } from "../theme";
import { Presence } from "./Motion";
import { PillTabs } from "./PillTabs";
import { useSlide } from "./Slide";
import { Age } from "./Text";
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

/** A tooltip shows for a mouse resting on the item or a keyboard focus on it, and not for a touch. */
function useTip(): { readonly shown: boolean; readonly handlers: Pick<HTMLAttributes<HTMLElement>, "onPointerEnter" | "onPointerLeave" | "onFocus" | "onBlur"> } {
  const [shown, setShown] = useState(false);
  return {
    shown,
    handlers: {
      onPointerEnter: (event) => {
        if (event.pointerType === "mouse") setShown(true);
      },
      onPointerLeave: () => {
        setShown(false);
      },
      onFocus: (event) => {
        if (event.currentTarget.matches(":focus-visible")) setShown(true);
      },
      onBlur: () => {
        setShown(false);
      },
    },
  };
}

function Tip({ shown, children }: { readonly shown: boolean; readonly children: ReactNode }): ReactNode {
  const initial = useStart({ opacity: 0, x: -6, y: "-50%" });
  return (
    <Presence>
      {shown ? (
        <m.span
          key="tip"
          className={styles["tip"]}
          aria-hidden="true"
          initial={initial}
          animate={{ opacity: 1, x: 0, y: "-50%", transition: { ...SPRING.snappy, delay: DELAY.tooltip } }}
          exit={{ opacity: 0, y: "-50%", transition: { duration: DURATION.instant } }}
        >
          {children}
        </m.span>
      ) : null}
    </Presence>
  );
}

function ThemeControl(): ReactNode {
  const theme = useTheme();
  const Icon = THEME_ICONS[theme];
  const tip = useTip();
  return (
    <button type="button" className={styles["item"]} aria-label={`Theme, ${theme}`} onClick={cycleTheme} {...tip.handlers}>
      <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
      <Tip shown={tip.shown}>
        Theme
        <Keycap>t</Keycap>
      </Tip>
    </button>
  );
}

function Keycap({ children }: { readonly children: string }): ReactNode {
  return <kbd className={styles["keycap"]}>{children}</kbd>;
}

function RailItem({ id, active, lit, keycap }: { readonly id: PageId; readonly active: boolean; readonly lit: boolean; readonly keycap: string }): ReactNode {
  const route = useRoute();
  const tip = useTip();
  const spec = PAGES[id];
  const Icon = ICONS[spec.icon];
  return (
    <a className={styles["item"]} href={hrefFor(spec.path, route)} aria-current={active ? "page" : undefined} aria-label={spec.title} data-slide={id} data-lit={lit} draggable={false} {...tip.handlers}>
      <Icon className={styles["icon"]} size={20} strokeWidth={1.75} aria-hidden="true" />
      <Tip shown={tip.shown}>
        {spec.title}
        <Keycap>{keycap}</Keycap>
      </Tip>
    </a>
  );
}

function Title({ text }: { readonly text: string }): ReactNode {
  const initial = useStart({ opacity: 0, x: -6 });
  return (
    <m.h1 className={styles["title"]} initial={initial} animate={{ opacity: 1, x: 0 }} transition={{ duration: DURATION.base, ease: EASE.out }}>
      {text}
    </m.h1>
  );
}

function DataChip(): ReactNode {
  const { data: doc, unreachable } = useDashboard();
  const now = useNow(15);
  const poll = usePollToken();
  if (doc === null) return null;
  const { tone, ageSeconds } = dataChip(doc, now, unreachable);
  const synced = ageSeconds === null ? null : ((now - ageSeconds * 1000) as typeof now);
  return (
    <p className={styles["chip"]} role="status" title={CHIP_NAMES[tone]}>
      <span className={styles["dotBox"]} aria-hidden="true">
        <span className={styles["dot"]} data-tone={tone} />
        {poll === 0 ? null : <span key={poll} className={styles["ring"]} data-tone={tone} />}
      </span>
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

/** `page` is where the reader is going, so the rail answers at once. `shown` is the page still on screen, so the title changes with the content. */
export function Shell({ page, shown, children }: { readonly page: PageId; readonly shown: PageId; readonly children: ReactNode }): ReactNode {
  const [stuck, sentinel] = useStuck();
  useShortcuts();
  const route = useRoute();
  const group = useRef<HTMLDivElement>(null);
  const slide = useSlide(
    group,
    page,
    (id: PageId) => {
      location.hash = hrefFor(PAGES[id].path, route);
    },
    styles["disc"] ?? "",
  );
  return (
    <>
      <div className={styles["sentinel"]} ref={sentinel} aria-hidden="true" />
      <a className={styles["skip"]} href="#content" onClick={(event) => { event.preventDefault(); document.getElementById("content")?.focus(); }}>
        Skip to content
      </a>
      <nav className={styles["rail"]} aria-label="Pages">
        <div ref={group} className={styles["group"]} data-dragging={slide.dragging} {...slide.handlers}>
          {slide.indicator}
          {(Object.keys(PAGES) as PageId[]).map((id, index) => (
            <RailItem key={id} id={id} active={id === page} lit={id === slide.lit} keycap={PAGE_KEYS[index] ?? ""} />
          ))}
        </div>
        <ThemeControl />
      </nav>
      <header className={styles["bar"]} data-stuck={stuck}>
        <div className={styles["header"]}>
          <div className={styles["titleBox"]}>
            <Title key={shown} text={PAGES[shown].title} />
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
