import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { DateRangeInputs, DateRangeNote, rangeProblem, thisWeek } from '../../components/DateRange';
import { EntriesTable } from '../../components/EntriesTable';
import { ErrorText } from '../../components/ErrorText';
import { Icon } from '../../components/Icon';
import { useLoad } from '../../hooks';
import { dayRange, formatMinutes } from '../../time';
import { StaffFilter } from './StaffFilter';

export function TimesheetPage() {
  const { api } = useAuth();
  const [range, setRange] = useState(thisWeek);
  const [staffId, setStaffId] = useState('');
  const problem = rangeProblem(range);

  const staff = useLoad(api.listStaff);
  const sheet = useLoad(
    useCallback(
      async () => (rangeProblem(range) ? [] : api.timesheet({ ...dayRange(range.first, range.last), staffId })),
      [api, range, staffId],
    ),
  );

  return (
    <>
      <div className="section-head">
        <h1>Timesheet</h1>
        <Link className="btn" to="/owner/timesheet/print">
          <Icon name="print" size={20} />
          Print timesheets
        </Link>
      </div>
      <div className="fields filters">
        <DateRangeInputs value={range} onChange={setRange} />
        <StaffFilter staff={staff.data} value={staffId} onChange={setStaffId} />
        <button type="button" disabled={sheet.loading} onClick={() => void sheet.reload()}>
          Refresh
        </button>
      </div>
      {!problem && <DateRangeNote {...range} />}
      <ErrorText>{problem ?? sheet.error ?? staff.error}</ErrorText>
      {sheet.loading && !sheet.data && <p className="muted">Loading timesheet…</p>}
      {!problem && sheet.data?.length === 0 && <p className="muted">No time entries for these dates.</p>}
      {!problem &&
        sheet.data?.map((row) => (
          <section key={row.staffId} className="sheet" aria-label={row.name}>
            <div className="sheet-head">
              <h2>{row.name}</h2>
              <strong>
                Total in these dates: {formatMinutes(row.totalMinutes)} ({row.totalMinutes} minutes)
              </strong>
            </div>
            {row.entries.length === 0 ? (
              <p className="muted">No entries for these dates.</p>
            ) : (
              <EntriesTable entries={row.entries} label={`Entries for ${row.name}`} showChecks />
            )}
            {row.entries.some((e) => !e.clockOut) && (
              <p className="notice">{row.name} has not clocked out of an entry, so this total is not final.</p>
            )}
            {row.entries.some((e) => e.autoClosed) && (
              <p className="notice">
                {row.name} did not clock out of at least one entry, so the system closed it. Check the real finish time
                with them; this total may be wrong.
              </p>
            )}
          </section>
        ))}
    </>
  );
}
