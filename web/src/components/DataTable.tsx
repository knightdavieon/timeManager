import type { CSSProperties, ReactNode } from 'react';

interface Props {
  heads: string[];
  label?: string;
  className?: string;
  /** `<tr role="row">` with `<td role="cell">`, in the order of `heads`. */
  children: ReactNode;
}

/**
 * A table whose rows become blocks on a phone, each value under its column name.
 * The names reach the stylesheet as --h1, --h2 and so on. The roles are spelled out because
 * some browsers stop treating a table as one once its rows are blocks.
 */
export function DataTable({ heads, label, className, children }: Props) {
  const names = Object.fromEntries(heads.map((h, i) => [`--h${i + 1}`, JSON.stringify(h)]));
  return (
    <table role="table" aria-label={label} className={className} style={names as CSSProperties}>
      <thead role="rowgroup">
        <tr role="row">
          {heads.map((h) => (
            <th key={h} role="columnheader" scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">{children}</tbody>
    </table>
  );
}
