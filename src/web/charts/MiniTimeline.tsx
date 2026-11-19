import { scaleLinear } from "d3-scale";
import type { ReactNode } from "react";
import type { TradingCalendar } from "../../contract/time";
import type { Run } from "../../contract/vocabulary";
import { DURATION, STAGGER, useArrivals } from "../motion";
import chart from "./Chart.module.css";
import { Mark } from "./Mark";
import { failed, minuteOf, timelineDomain } from "./PipelineTimeline";
import timeline from "./Timeline.module.css";
import { useElementWidth } from "./useElementWidth";

const HEIGHT = 24;
const MARK_HEIGHT = 14;
const MIN_MARK = 3;

/** The day's runs on one line, 24px high. A glance at when the agents worked and which runs failed. */
export function MiniTimeline({ runs, calendar }: { readonly runs: readonly Run[]; readonly calendar: TradingCalendar }): ReactNode {
  const [frame, width] = useElementWidth();
  const arrivals = useArrivals(runs.map((run) => run.id), runs[0]?.date ?? "");
  if (width === 0 || runs.length === 0) return <div ref={frame} className={chart["frame"]} style={{ height: HEIGHT }} />;
  const { first, last } = timelineDomain(runs, calendar);
  const x = scaleLinear().domain([first, last]).range([0, width]);
  return (
    <div ref={frame} className={chart["frame"]} style={{ height: HEIGHT }}>
      <svg className={chart["svg"]} width={width} height={HEIGHT} role="img" aria-label={`${runs.length} runs across the day`}>
        {runs.map((run) => {
          const start = minuteOf(run.startedAt, calendar);
          const left = x(start);
          const mark = run.provenance === "setup-check" ? timeline["setup"] : failed(run) ? timeline["fail"] : "";
          return (
            <Mark
              key={run.id}
              x={left}
              y={(HEIGHT - MARK_HEIGHT) / 2}
              width={Math.max(MIN_MARK, x(start + run.activeSeconds / 60) - left)}
              height={MARK_HEIGHT}
              tone={mark ?? ""}
              fadeDelay={(left / width) * (STAGGER.timeline - DURATION.base)}
              arrived={arrivals.has(run.id)}
              running={run.outcome.kind === "running"}
            />
          );
        })}
      </svg>
    </div>
  );
}
