import { ChevronRight } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import { cx } from "./cx";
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

export function DataTable<Row>(props: {
  readonly rows: readonly Row[];
  readonly rowKey: (row: Row) => string;
  readonly columns: readonly Column<Row>[];
  readonly detail?: (row: Row) => ReactNode;
  readonly label: string;
  readonly maxHeight?: number;
  readonly dense?: boolean;
  readonly fill?: boolean;
}): ReactNode {
  const { rows, rowKey, columns, detail, label, maxHeight, dense = false, fill = false } = props;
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
          {rows.map((row) => {
            const key = rowKey(row);
            const expanded = open.has(key);
            const lines = stacked.filter((column) => column.empty?.(row) !== true);
            return (
              <Fragment key={key}>
                <tr className={styles["row"]} data-open={detail !== undefined && expanded} data-stacked={lines.length > 0}>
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
                </tr>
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
                {detail !== undefined && expanded ? (
                  <tr className={styles["detail"]}>
                    <td colSpan={span}>{detail(row)}</td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
