import { ChevronRight } from "lucide-react";
import { m } from "motion/react";
import { Fragment, useState, type ReactNode } from "react";
import { DURATION, EASE, SPRING, rowDelay, useArrivals, useStart } from "../motion";
import { cx } from "./cx";
import { Presence } from "./Motion";
import { useMediaQuery } from "./useMediaQuery";
import styles from "./DataTable.module.css";

export interface Column<Row> {
  readonly head: string;
  readonly align?: "start" | "end";
  readonly mono?: boolean;
  readonly nowrap?: boolean;
  /** Under 640px the column leaves the row for a line beneath it: "text" takes the full width, "figure" is a labelled figure that wraps with the others. */
  readonly stack?: "text" | "figure";
  /** True for a row whose stacked figure has nothing to show, so the line leaves it out. */
  readonly empty?: (row: Row) => boolean;
  readonly cell: (row: Row) => ReactNode;
}

const NARROW = "(width < 640px)";
const ARRIVAL_DROP = 8;

export function DataTable<Row>(props: {
  readonly rows: readonly Row[];
  readonly rowKey: (row: Row) => string;
  readonly columns: readonly Column<Row>[];
  readonly detail?: (row: Row) => ReactNode;
  readonly label: string;
  readonly maxHeight?: number;
  readonly dense?: boolean;
  readonly fill?: boolean;
  /** What a change of rows must not cross. A row that appears within one scope arrived live. A new scope, such as another day or filter, is a new table. */
  readonly scope?: string;
}): ReactNode {
  const { rows, rowKey, columns, detail, label, maxHeight, dense = false, fill = false, scope = label } = props;
  const arrivals = useArrivals(rows.map(rowKey), scope);
  const fade = useStart({ opacity: 0 });
  const drop = useStart({ opacity: 0, y: -ARRIVAL_DROP });
  const unfold = useStart({ height: 0, opacity: 0 });
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string): void => {
    setOpen((held) => {
      const next = new Set(held);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const narrow = useMediaQuery(NARROW);
  const inline = narrow ? columns.filter((column) => column.stack === undefined) : columns;
  const stacked = narrow ? columns.filter((column) => column.stack !== undefined) : [];
  const span = inline.length + (detail === undefined ? 0 : 1);
  return (
    <div className={cx(styles["scroll"], fill && styles["fill"])} tabIndex={0} role="region" aria-label={label} style={maxHeight === undefined ? undefined : { maxHeight }}>
      <table className={cx(styles["table"], dense && styles["dense"])}>
        <thead>
          <tr>
            {detail === undefined ? null : (
              <th className={styles["th"]}>
                <span className="sr-only">Details</span>
              </th>
            )}
            {inline.map((column, index) => (
              <th key={index} className={cx(styles["th"], column.align === "end" && styles["end"])} scope="col">
                {column.head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const key = rowKey(row);
            const arrived = arrivals.has(key);
            const delay = rowDelay(index);
            const expanded = open.has(key);
            const lines = stacked.filter((column) => column.empty?.(row) !== true);
            const cells = (
              <>
                {detail === undefined ? null : (
                  <td className={cx(styles["td"], styles["toggleCell"])}>
                    <button type="button" className={styles["toggle"]} aria-expanded={expanded} aria-label="Show details" onClick={() => { toggle(key); }}>
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  </td>
                )}
                {inline.map((column, index) => (
                  <td key={index} className={cx(styles["td"], column.align === "end" && styles["end"], column.mono === true && "num", column.nowrap === true && styles["nowrap"])}>
                    {column.cell(row)}
                  </td>
                ))}
              </>
            );
            return (
              <Fragment key={key}>
                {delay === null && !arrived ? (
                  <tr className={styles["row"]} data-open={detail !== undefined && expanded} data-stacked={lines.length > 0}>
                    {cells}
                  </tr>
                ) : (
                  <m.tr
                    className={cx(styles["row"], arrived && styles["arrived"])}
                    data-open={detail !== undefined && expanded}
                    data-stacked={lines.length > 0}
                    initial={arrived ? drop : fade}
                    animate={{ opacity: 1, y: 0 }}
                    transition={arrived ? SPRING.soft : { duration: DURATION.base, ease: EASE.out, delay: delay ?? 0 }}
                  >
                    {cells}
                  </m.tr>
                )}
                {lines.length === 0 ? null : (
                  <tr className={styles["stackRow"]}>
                    <td className={styles["td"]} colSpan={span}>
                      <div className={styles["stack"]}>
                        {lines.map((column, index) =>
                          column.stack === "text" ? (
                            <div key={index} className={styles["stackText"]}>
                              {column.cell(row)}
                            </div>
                          ) : (
                            <span key={index} className={styles["stackFigure"]}>
                              <span className={styles["stackLabel"]}>{column.head}</span>
                              <span className={cx(column.mono === true && "num")}>{column.cell(row)}</span>
                            </span>
                          ),
                        )}
                      </div>
                    </td>
                  </tr>
                )}
                <Presence>
                  {detail !== undefined && expanded ? (
                    <tr key="detail" className={styles["detail"]}>
                      <td colSpan={span}>
                        <m.div
                          className={styles["unfold"]}
                          initial={unfold}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ height: SPRING.soft, opacity: { duration: DURATION.base, ease: EASE.out } }}
                        >
                          {detail(row)}
                        </m.div>
                      </td>
                    </tr>
                  ) : null}
                </Presence>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
