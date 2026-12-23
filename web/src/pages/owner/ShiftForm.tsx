import { useState, type FormEvent } from 'react';
import type { Shift, User } from '../../api';
import { ConfirmAction } from '../../components/ConfirmAction';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks';
import { addDays, formatDay, manilaDay, manilaTimeInput, manilaToUtc } from '../../time';

export interface ShiftInput {
  staffId: string;
  start: string;
  end: string;
  note?: string;
}

interface Props {
  shift?: Shift;
  day: string;
  staffId: string;
  staff: User[];
  onSave: (input: ShiftInput) => Promise<unknown>;
  onDelete?: () => Promise<unknown>;
  onClose: () => void;
}

export function ShiftForm({ shift, day: initialDay, staffId: initialStaff, staff, onSave, onDelete, onClose }: Props) {
  const [staffId, setStaffId] = useState(shift?.staffId ?? initialStaff);
  const [day, setDay] = useState(shift ? manilaDay(shift.start) : initialDay);
  const [start, setStart] = useState(shift ? manilaTimeInput(shift.start) : '09:00');
  const [end, setEnd] = useState(shift ? manilaTimeInput(shift.end) : '17:00');
  const [note, setNote] = useState(shift?.note ?? '');
  const { busy, error, setError, run } = useAction();

  const overnight = Boolean(day && start && end && end < start);
  // Inactive staff can keep the shifts they have but not get new ones.
  const choices = staff.filter((s) => s.role === 'staff' && (s.active || s.id === shift?.staffId));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!staffId || !day || !start || !end) {
      setError('Choose a staff member, a date, a start time and an end time.');
      return;
    }
    if (start === end) {
      setError('The end time must be different from the start time.');
      return;
    }
    const trimmed = note.trim();
    void run(() =>
      onSave({
        staffId,
        start: manilaToUtc(day, start),
        end: manilaToUtc(overnight ? addDays(day, 1) : day, end),
        // When editing, an empty note has to be sent to clear the old one.
        ...(trimmed || shift ? { note: trimmed } : {}),
      }),
    );
  }

  return (
    <form className="card" aria-label={shift ? 'Edit shift' : 'New shift'} onSubmit={onSubmit} noValidate>
      <h2>{shift ? 'Edit shift' : 'New shift'}</h2>
      <div className="fields">
        <label>
          Staff member
          <select value={staffId} onChange={(e) => setStaffId(e.target.value)} disabled={busy}>
            <option value="">Choose…</option>
            {choices.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.active ? '' : ' (inactive)'}
              </option>
            ))}
          </select>
        </label>
        <label>
          Date
          <input type="date" value={day} onChange={(e) => setDay(e.target.value)} disabled={busy} />
        </label>
        <label>
          Start time
          <input type="time" value={start} onChange={(e) => setStart(e.target.value)} disabled={busy} />
        </label>
        <label>
          End time
          <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} disabled={busy} />
        </label>
        <label>
          Note (optional)
          <input value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} />
        </label>
      </div>
      {overnight && (
        <p className="muted">
          {end === '00:00' ? 'Ends at midnight.' : `Continues into the next day, ${formatDay(addDays(day, 1))}.`}
        </p>
      )}
      <ErrorText>{error}</ErrorText>
      <div className="toolbar">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save shift'}
        </button>
        <button type="button" onClick={onClose} disabled={busy}>
          Close
        </button>
        {onDelete && (
          <ConfirmAction
            label="Delete shift"
            question="Delete this shift? This cannot be undone."
            confirmLabel="Yes, delete"
            disabled={busy}
            onConfirm={() => void run(onDelete)}
          />
        )}
      </div>
    </form>
  );
}
