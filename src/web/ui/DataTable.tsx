import { ChevronRight } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import { cx } from "./cx";
import styles from "./DataTable.module.css";

export interface Column<Row> {
  readonly head: string;
  readonly align?: "start" | "end";
  /** Renders the cell in DM Mono. For columns of figures and ids. */
  readonly mono?: boolean;
  readonly nowrap?: boolean;
  readonly cell: (row: Row) => ReactNode;
}

export function DataTable<Row>(props: {
  readonly rows: readonly Row[];
  readonly rowKey: (row: Row) => string;
  readonly columns: readonly Column<Row>[];
  /** Rows expand in place when given. */
  readonly detail?: (row: Row) => ReactNode;
  /** The table's accessible name. */
  readonly label: string;
  /** Scrolls the body inside this height, with the header held at the top. */
  readonly maxHeight?: number;
  /** Tighter rows, for a small table beside a chart. */
  readonly dense?: boolean;
  /** Takes the height the card has left and scrolls inside it. */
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
  const span = columns.length + (detail === undefined ? 0 : 1);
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
            {columns.map((column) => (
              <th key={column.head} className={cx(styles["th"], column.align === "end" && styles["end"])} scope="col">
                {column.head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = rowKey(row);
            const expanded = open.has(key);
            return (
              <Fragment key={key}>
                <tr className={styles["row"]} data-open={detail !== undefined && expanded}>
                  {detail === undefined ? null : (
                    <td className={cx(styles["td"], styles["toggleCell"])}>
                      <button type="button" className={styles["toggle"]} aria-expanded={expanded} aria-label="Show details" onClick={() => { toggle(key); }}>
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    </td>
                  )}
                  {columns.map((column) => (
                    <td key={column.head} className={cx(styles["td"], column.align === "end" && styles["end"], column.mono === true && "num", column.nowrap === true && styles["nowrap"])}>
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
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
