import { useCallback, useState } from 'react';
import type { Shift } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ErrorText } from '../../components/ErrorText';
import { WeekCalendar, WeekNav } from '../../components/WeekCalendar';
import { useLoad } from '../../hooks';
import { addDays, dayRange, formatDay, formatSpan, manilaDay, weekStart } from '../../time';
import { ShiftForm, type ShiftInput } from './ShiftForm';
import { StaffFilter } from './StaffFilter';

export function ShiftsPage() {
  const { api } = useAuth();
  const [monday, setMonday] = useState(() => weekStart(manilaDay(new Date())));
  const [staffId, setStaffId] = useState('');
  const [editing, setEditing] = useState<{ day: string; shift?: Shift } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const staff = useLoad(api.listStaff);
  const shifts = useLoad(
    useCallback(
      () => api.listShifts({ ...dayRange(monday, addDays(monday, 6)), staffId }),
      [api, monday, staffId],
    ),
  );
  const nameOf = (id: string) => staff.data?.find((s) => s.id === id)?.name ?? 'Unknown staff member';

  function open(day: string, shift?: Shift) {
    setMessage(null);
    setEditing({ day, shift });
  }

  function done(text: string) {
    setEditing(null);
    setMessage(text);
    void shifts.reload();
  }

  async function save(input: ShiftInput) {
    if (editing?.shift) await api.updateShift(editing.shift.id, input);
    else await api.createShift(input);
    done(`Shift saved for ${nameOf(input.staffId)}, ${formatDay(manilaDay(input.start))}.`);
  }

  async function remove(shift: Shift) {
    await api.deleteShift(shift.id);
    done('Shift deleted.');
  }

  return (
    <>
      <h1>Shifts</h1>
      <WeekNav
        monday={monday}
        onChange={(next) => {
          setEditing(null);
          setMonday(next);
        }}
      />
      <div className="fields">
        <StaffFilter staff={staff.data} value={staffId} onChange={setStaffId} />
      </div>
      {message && <p role="status">{message}</p>}
      <ErrorText>{staff.error}</ErrorText>
      <ErrorText>{shifts.error}</ErrorText>
      {(staff.error || shifts.error) && (
        <button
          type="button"
          onClick={() => {
            void staff.reload();
            void shifts.reload();
          }}
        >
          Try again
        </button>
      )}
      {editing && staff.data && (
        <ShiftForm
          key={editing.shift?.id ?? editing.day}
          shift={editing.shift}
          day={editing.day}
          staffId={staffId}
          staff={staff.data}
          onSave={save}
          onDelete={editing.shift && (() => remove(editing.shift!))}
          onClose={() => setEditing(null)}
        />
      )}
      {shifts.loading && !shifts.data && <p className="muted">Loading shifts…</p>}
      {shifts.data && staff.data && (
        <WeekCalendar
          monday={monday}
          shifts={shifts.data}
          renderShift={(s) => (
            <button type="button" className="shift" onClick={() => open(manilaDay(s.start), s)}>
              <strong>{nameOf(s.staffId)}</strong>
              <span>{formatSpan(s.start, s.end)}</span>
              {s.note && <span className="muted">{s.note}</span>}
            </button>
          )}
          renderDayAction={(day) => (
            <button type="button" aria-label={`Add shift on ${formatDay(day)}`} onClick={() => open(day)}>
              + Add
            </button>
          )}
        />
      )}
    </>
  );
}
