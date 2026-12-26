import type { ReactNode } from 'react';
import type { BulkResult, BulkSkipped } from '../../api';
import { DataTable } from '../../components/DataTable';
import { formatDay, formatSpan, manilaDay } from '../../time';
import type { BulkMode } from './bulkRequest';

const DONE: Record<BulkMode, string> = { add: 'added', copy: 'added', change: 'changed', delete: 'deleted' };

const REASONS: Record<BulkSkipped['reason'], string> = {
  DUPLICATE: 'This person already has a shift at exactly this time',
  STAFF_INACTIVE: 'This staff member is inactive',
};

export const countShifts = (n: number) => `${n} ${n === 1 ? 'shift' : 'shifts'}`;

interface Row {
  staffId: string;
  start: string;
  end: string;
}

interface TableProps<T extends Row> {
  label: string;
  rows: T[];
  nameOf: (id: string) => string;
  lastHeading: string;
  renderLast: (row: T) => ReactNode;
}

function ShiftTable<T extends Row>({ label, rows, nameOf, lastHeading, renderLast }: TableProps<T>) {
  const sorted = [...rows].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return (
    <div className="bulk-list" role="region" aria-label={`${label} list`} tabIndex={0}>
      <DataTable label={label} heads={['Staff member', 'Date', 'Time (Manila)', lastHeading]}>
          {sorted.map((s, i) => (
            <tr role="row" key={i}>
              <td role="cell">{nameOf(s.staffId)}</td>
              <td role="cell">
                {formatDay(manilaDay(s.start))}, {manilaDay(s.start).slice(0, 4)}
              </td>
              <td role="cell">{formatSpan(s.start, s.end)}</td>
              <td role="cell">{renderLast(s)}</td>
            </tr>
          ))}
        </DataTable>
    </div>
  );
}

interface Props {
  mode: BulkMode;
  result: BulkResult;
  nameOf: (id: string) => string;
  children?: ReactNode;
}

/** Shows a preview, or what was saved. */
export function BulkResultView({ mode, result, nameOf, children }: Props) {
  const { preview, shifts, skipped } = result;
  const skippedText = skipped.length ? ` ${countShifts(skipped.length)} skipped.` : '';
  return (
    <section className="card" aria-label={preview ? 'Preview' : 'Result'}>
      <h2>{preview ? 'Preview' : 'Done'}</h2>
      <p role="status">
        {preview
          ? `${countShifts(shifts.length)} will be ${DONE[mode]}.${skippedText} Nothing has been saved yet.`
          : `${countShifts(shifts.length)} ${DONE[mode]}.${skippedText}`}
      </p>
      {shifts.length > 0 && (
        <>
          {mode === 'change' && <p className="muted">The times below are the new times.</p>}
          <ShiftTable
            label={preview ? `Shifts to be ${DONE[mode]}` : `Shifts ${DONE[mode]}`}
            rows={shifts}
            nameOf={nameOf}
            lastHeading="Note"
            renderLast={(s) => s.note || '—'}
          />
        </>
      )}
      {skipped.length > 0 && (
        <>
          <h3>Skipped</h3>
          <ShiftTable
            label="Skipped shifts"
            rows={skipped}
            nameOf={nameOf}
            lastHeading="Why"
            renderLast={(s) => REASONS[s.reason] ?? 'Not possible for this shift'}
          />
        </>
      )}
      {children}
    </section>
  );
}
