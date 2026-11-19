import { scaleLinear } from "d3-scale";
import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { assertNever } from "../../contract/assert";
import type { Instant, TradingCalendar } from "../../contract/time";
import type { Run, RunId, RunKind } from "../../contract/vocabulary";
import { formatClock, formatSeconds } from "../format";
import { STAGGER, DURATION, useArrivals } from "../motion";
import { Presence } from "../ui/Motion";
import { Untrusted } from "../ui/Text";
import { Mark } from "./Mark";
import styles from "./Chart.module.css";
import { TipHead, TipRow, Tooltip } from "./Tooltip";
import timeline from "./Timeline.module.css";
import { minutesOfDay } from "./time";
import { useElementWidth } from "./useElementWidth";

export type LaneId = "scout" | "entries" | "spy_close" | "watchdog" | "report" | "setup";

export const LANES: readonly { readonly id: LaneId; readonly name: string }[] = [
  { id: "scout", name: "Scout" },
  { id: "entries", name: "Entries" },
  { id: "spy_close", name: "SPY close" },
  { id: "watchdog", name: "Watchdog" },
  { id: "report", name: "Report" },
  { id: "setup", name: "Setup checks" },
];

function laneOfKind(kind: RunKind): LaneId {
  switch (kind) {
    case "scout":
    case "prepare":
      return "scout";
    case "entries":
      return "entries";
    case "spy_close":
      return "spy_close";
    case "watchdog":
      return "watchdog";
    case "report":
      return "report";
    case "unknown":
      return "setup";
    default:
      return assertNever(kind);
  }
}

/** A setup-check run is never a trading run, whatever template it used. A run of a kind this page does not know falls in the same lane. */
export function laneOf(run: Run): LaneId {
  return run.provenance === "setup-check" ? "setup" : laneOfKind(run.kind);
}

export function outcomeWord(run: Run): string {
  switch (run.outcome.kind) {
    case "running":
      return "Running";
    case "ok":
      return "Finished";
    case "halted":
      return "Halted";
    case "terminated":
      return "Terminated";
    default:
      return assertNever(run.outcome);
  }
}

export function failed(run: Run): boolean {
  return run.outcome.kind === "halted" || run.outcome.kind === "terminated";
}

export function TimelineLegend(): ReactNode {
  return (
    <ul className={styles["legend"]} aria-label="Legend">
      <li className={styles["legendItem"]}>
        <span className={`${styles["swatch"] ?? ""} ${timeline["swatchOk"] ?? ""}`} aria-hidden="true" />
        Finished
      </li>
      <li className={styles["legendItem"]}>
        <span className={`${styles["swatch"] ?? ""} ${timeline["swatchFail"] ?? ""}`} aria-hidden="true" />
        Halted or terminated
      </li>
    </ul>
  );
}

const LABEL_WIDTH = 112;
const NARROW_LABEL_WIDTH = 84;
const MIN_TICK_SPACING = 56;
const LANE_HEIGHT = 40;
const MARK_HEIGHT = 18;
const AXIS_HEIGHT = 28;
const MIN_MARK = 3;
const HIT_RADIUS = 14;

export function minuteOf(at: Instant, calendar: TradingCalendar): number {
  return minutesOfDay(at, calendar) + (at % 60_000) / 60_000;
}

/** The minutes the day's runs span, padded out to the whole hours around the session. */
export function timelineDomain(runs: readonly Run[], calendar: TradingCalendar): { readonly first: number; readonly last: number } {
  const starts = runs.map((run) => minuteOf(run.startedAt, calendar));
  const ends = runs.map((run) => minuteOf(run.endedAt ?? run.startedAt, calendar));
  return { first: Math.min(9 * 60, Math.floor(Math.min(...starts) / 60) * 60), last: Math.max(16 * 60 + 30, Math.ceil(Math.max(...ends) / 60) * 60) };
}

export function PipelineTimeline(props: {
  readonly runs: readonly Run[];
  readonly calendar: TradingCalendar;
  readonly selected: RunId | null;
  readonly onOpen: (id: RunId) => void;
}): ReactNode {
  const { runs, calendar, selected, onOpen } = props;
  const [frame, width] = useElementWidth();
  const [hover, setHover] = useState<RunId | null>(null);
  const [cursor, setCursor] = useState<{ readonly lane: LaneId; readonly index: number } | null>(null);
  const arrivals = useArrivals(runs.map((run) => run.id), runs[0]?.date ?? "");

  const height = LANES.length * LANE_HEIGHT + AXIS_HEIGHT;
  if (width === 0 || runs.length === 0) return <div ref={frame} className={styles["frame"]} style={{ height }} />;

  const { first, last } = timelineDomain(runs, calendar);
  const labelWidth = width < 480 ? NARROW_LABEL_WIDTH : LABEL_WIDTH;
  const plotWidth = Math.max(40, width - labelWidth - 8);
  const x = scaleLinear().domain([first, last]).range([0, plotWidth]);
  const hours: number[] = [];
  const tickEvery = Math.max(1, Math.ceil(MIN_TICK_SPACING / (plotWidth / ((last - first) / 60))));
  for (let minute = Math.ceil(first / 60) * 60, index = 0; minute <= last; minute += 60, index += 1) if (index % tickEvery === 0) hours.push(minute);

  const markOf = (run: Run): { readonly left: number; readonly width: number } => {
    const start = minuteOf(run.startedAt, calendar);
    const left = x(start);
    return { left, width: Math.max(MIN_MARK, x(start + run.activeSeconds / 60) - left) };
  };
  const byLane = (lane: LaneId): readonly Run[] => runs.filter((run) => laneOf(run) === lane).sort((a, b) => a.startedAt - b.startedAt);

  const nearest = (lane: LaneId, localX: number): Run | null => {
    let best: Run | null = null;
    let bestDistance = HIT_RADIUS;
    for (const run of byLane(lane)) {
      const { left, width: markWidth } = markOf(run);
      const distance = Math.abs(left + markWidth / 2 - localX);
      if (distance <= bestDistance) {
        best = run;
        bestDistance = distance;
      }
    }
    return best;
  };

  const onMove = (lane: LaneId, event: PointerEvent<SVGRectElement>): void => {
    const box = event.currentTarget.getBoundingClientRect();
    const found = nearest(lane, event.clientX - box.left);
    setHover(found === null ? null : found.id);
  };

  const onKey = (lane: LaneId, event: KeyboardEvent<SVGGElement>): void => {
    const list = byLane(lane);
    if (list.length === 0) return;
    const index = cursor !== null && cursor.lane === lane ? cursor.index : 0;
    if (event.key === "ArrowRight") setCursor({ lane, index: Math.min(list.length - 1, index + 1) });
    else if (event.key === "ArrowLeft") setCursor({ lane, index: Math.max(0, index - 1) });
    else if (event.key === "Enter" || event.key === " ") {
      const run = list[index];
      if (run !== undefined) onOpen(run.id);
    } else return;
    event.preventDefault();
  };

  const cursorRun = cursor === null ? null : (byLane(cursor.lane)[cursor.index] ?? null);
  const shownId = hover ?? cursorRun?.id ?? null;
  const shown = shownId === null ? null : runs.find((run) => run.id === shownId);
  const anchor = shown === null || shown === undefined ? null : { x: labelWidth + markOf(shown).left, y: LANES.findIndex((entry) => entry.id === laneOf(shown)) * LANE_HEIGHT };

  return (
    <div ref={frame} className={styles["frame"]} style={{ height }}>
      <svg className={styles["svg"]} width={width} height={height} role="group" aria-label="Runs of the day by schedule family. Each lane has arrow-key navigation.">
        {LANES.map((lane, row) => {
          const top = row * LANE_HEIGHT;
          const list = byLane(lane.id);
          const focused = cursor !== null && cursor.lane === lane.id;
          return (
            <g
              key={lane.id}
              tabIndex={list.length === 0 ? -1 : 0}
              role="group"
              aria-label={`${lane.name}, ${list.length} runs. Arrow keys move between runs, Enter opens one.`}
              onKeyDown={(event) => { onKey(lane.id, event); }}
              onFocus={() => { setCursor((held) => (held !== null && held.lane === lane.id ? held : { lane: lane.id, index: 0 })); }}
              onBlur={() => { setCursor(null); }}
            >
              <line className={timeline["laneLine"]} x1={0} x2={width} y1={top + LANE_HEIGHT} y2={top + LANE_HEIGHT} />
              <text className={timeline["laneName"]} x={0} y={top + LANE_HEIGHT / 2} dy="0.32em">
                {lane.name}
              </text>
              <g transform={`translate(${labelWidth},${top})`}>
                {list.map((run) => {
                  const { left, width: markWidth } = markOf(run);
                  const mark = lane.id === "setup" ? timeline["setup"] : failed(run) ? timeline["fail"] : "";
                  const emphasised = run.id === selected || run.id === shownId;
                  return (
                    <g key={run.id}>
                      <Mark
                        x={left}
                        y={(LANE_HEIGHT - MARK_HEIGHT) / 2}
                        width={markWidth}
                        height={MARK_HEIGHT}
                        tone={mark ?? ""}
                        fadeDelay={(left / plotWidth) * (STAGGER.timeline - DURATION.base)}
                        arrived={arrivals.has(run.id)}
                        running={run.outcome.kind === "running"}
                      />
                      {emphasised ? <rect className={timeline["ring"]} x={left - 3} y={(LANE_HEIGHT - MARK_HEIGHT) / 2 - 3} width={markWidth + 6} height={MARK_HEIGHT + 6} rx={4} /> : null}
                    </g>
                  );
                })}
                <rect
                  className={timeline["hit"]}
                  x={0}
                  y={0}
                  width={plotWidth}
                  height={LANE_HEIGHT}
                  onPointerMove={(event) => { onMove(lane.id, event); }}
                  onPointerLeave={() => { setHover(null); }}
                  onClick={(event) => {
                    const box = event.currentTarget.getBoundingClientRect();
                    const run = nearest(lane.id, event.clientX - box.left);
                    if (run !== null) onOpen(run.id);
                  }}
                />
              </g>
              {focused ? <rect className={timeline["laneFocus"]} x={-4} y={top + 1} width={width + 8} height={LANE_HEIGHT - 2} /> : null}
            </g>
          );
        })}
        <g transform={`translate(${labelWidth},${LANES.length * LANE_HEIGHT})`}>
          {hours.map((minute) => (
            <text key={minute} className={styles["axisText"]} x={x(minute)} y={20} textAnchor="middle">
              {`${String(minute / 60).padStart(2, "0")}:00`}
            </text>
          ))}
        </g>
      </svg>
      <Presence>
      {shown === null || shown === undefined || anchor === null ? null : (
        <Tooltip key="tip" x={anchor.x} y={anchor.y + LANE_HEIGHT + 4} width={width}>
          <TipHead>
            {formatClock(shown.startedAt, calendar.timezone, true)} ET
          </TipHead>
          <div>
            <Untrusted text={shown.title} clamp={1} />
          </div>
          <TipRow name="Outcome">{outcomeWord(shown)}</TipRow>
          <TipRow name="Agents">{shown.agents.length}</TipRow>
          <TipRow name="Active">{formatSeconds(shown.activeSeconds)}</TipRow>
          <TipRow name="Credits">{shown.credits.toFixed(1)}</TipRow>
        </Tooltip>
      )}
      </Presence>
    </div>
  );
}
