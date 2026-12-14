import type { ReactNode } from "react";

/**
 * design/components.md › Table: header, hover row, stale row (className "stale"), low grade ("grade-low"),
 * numeric columns right-aligned ("num"). Wrapped in horizontal scroll for narrow screens.
 */
export function Table({ columns, children, minWidth }: { columns: readonly { label: string; num?: boolean }[]; children: ReactNode; minWidth?: number }) {
  return (
    <div className="tbl-wrap">
      <table className="tbl" style={minWidth !== undefined ? { minWidth } : undefined}>
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th key={i} className={c.num ? "num" : undefined}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
