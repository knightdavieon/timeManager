import { useCallback, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { ErrorText } from '../../components/ErrorText';
import { WeekCalendar, WeekNav } from '../../components/WeekCalendar';
import { useLoad } from '../../hooks';
import { addDays, dayRange, formatSpan, manilaDay, weekStart } from '../../time';

export function MyShiftsPage() {
  const { api } = useAuth();
  const [monday, setMonday] = useState(() => weekStart(manilaDay(new Date())));
  const shifts = useLoad(
    useCallback(() => api.listShifts(dayRange(monday, addDays(monday, 6))), [api, monday]),
  );

  return (
    <>
      <h1>My shifts</h1>
      <WeekNav monday={monday} onChange={setMonday} />
      <ErrorText>{shifts.error}</ErrorText>
      {shifts.error && (
        <button type="button" onClick={() => void shifts.reload()}>
          Try again
        </button>
      )}
      {shifts.loading && !shifts.data && <p className="muted">Loading shifts…</p>}
      {shifts.data && (
        <WeekCalendar
          monday={monday}
          shifts={shifts.data}
          renderShift={(s) => (
            <div className="shift">
              <strong>{formatSpan(s.start, s.end)}</strong>
              {s.note && <span className="muted">{s.note}</span>}
            </div>
          )}
        />
      )}
    </>
  );
}
