import { useCallback, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { DateRangeInputs, DateRangeNote, rangeProblem, thisWeek } from '../../components/DateRange';
import { EntriesTable } from '../../components/EntriesTable';
import { ErrorText } from '../../components/ErrorText';
import { useLoad } from '../../hooks';
import { dayRange, formatManilaDateTime, formatMinutes, minutesInRange } from '../../time';

export function MyHoursPage() {
  const { api } = useAuth();
  const [range, setRange] = useState(thisWeek);
  const problem = rangeProblem(range);
  const status = useLoad(api.clockStatus);
  const entries = useLoad(
    useCallback(
      async () => (rangeProblem(range) ? [] : api.myEntries(dayRange(range.first, range.last))),
      [api, range],
    ),
  );
  // /me/entries has no total, so count here by the contract's rule: only the part inside the range.
  const bounds = problem ? null : dayRange(range.first, range.last);
  const finished = entries.data?.reduce(
    (n, e) => n + (bounds && e.clockOut ? minutesInRange(e.clockIn, e.clockOut, bounds) : 0),
    0,
  );

  return (
    <>
      <h1>My hours</h1>
      <section className="card" aria-label="Clock status">
        <ErrorText>{status.error}</ErrorText>
        {status.loading && !status.data && <p className="muted">Checking…</p>}
        {status.data && (
          <p className={status.data.clockedIn ? 'clock-state in' : 'clock-state'}>
            {status.data.clockedIn ? 'You are clocked in' : 'You are not clocked in'}
            {status.data.clockedIn && status.data.since && ` since ${formatManilaDateTime(status.data.since)}`}
          </p>
        )}
        <p className="muted">Clock in and out on the cafe kiosk tablet. If something looks wrong, tell the owner.</p>
      </section>
      <div className="fields filters">
        <DateRangeInputs value={range} onChange={setRange} />
        <button
          type="button"
          disabled={entries.loading || status.loading}
          onClick={() => {
            void entries.reload();
            void status.reload();
          }}
        >
          Refresh
        </button>
      </div>
      {!problem && <DateRangeNote {...range} />}
      <ErrorText>{problem ?? entries.error}</ErrorText>
      {entries.loading && !entries.data && <p className="muted">Loading hours…</p>}
      {!problem && entries.data && (
        <section className="card">
          {entries.data.length === 0 ? (
            <p className="muted">No time entries for these dates.</p>
          ) : (
            <>
              <EntriesTable entries={entries.data} label="My time entries" />
              <p>
                <strong>Total finished time in these dates: {formatMinutes(finished ?? 0)}</strong>
              </p>
              {entries.data.some((e) => e.autoClosed) && (
                <p className="notice">
                  You did not clock out of at least one entry, so the system closed it. Tell the owner your real finish
                  time.
                </p>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
