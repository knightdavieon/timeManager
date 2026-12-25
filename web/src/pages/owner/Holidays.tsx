import { useCallback, useState, type FormEvent } from 'react';
import type { Holiday, HolidayInput } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ConfirmAction } from '../../components/ConfirmAction';
import { ErrorText } from '../../components/ErrorText';
import { useAction, useLoad } from '../../hooks';
import { formatDay, manilaDay } from '../../time';

const TYPE_TEXT: Record<HolidayInput['type'], string> = { regular: 'Regular', special: 'Special' };

/** The holidays of one year. */
function HolidayList({ year, onRemoved }: { year: string; onRemoved: (holiday: Holiday) => void }) {
  const { api } = useAuth();
  const holidays = useLoad(useCallback(() => api.listHolidays(year), [api, year]));
  const { busy, error, run } = useAction();
  const sorted = [...(holidays.data ?? [])].sort((a, b) => a.date.localeCompare(b.date));

  function remove(holiday: Holiday) {
    void run(async () => {
      await api.deleteHoliday(holiday.id);
      onRemoved(holiday);
      void holidays.reload();
    });
  }

  return (
    <>
      <ErrorText>{error}</ErrorText>
      <ErrorText>{holidays.error}</ErrorText>
      {holidays.error && (
        <button type="button" onClick={() => void holidays.reload()}>
          Try again
        </button>
      )}
      {holidays.loading && !holidays.data && <p className="muted">Loading holidays…</p>}
      {holidays.data?.length === 0 && <p className="muted">No holidays for {year}.</p>}
      {sorted.length > 0 && (
        <table aria-label={`Holidays in ${year}`}>
          <thead>
            <tr>
              <th>Date</th>
              <th>Name</th>
              <th>Type</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((h) => (
              <tr key={h.id}>
                <td>{formatDay(h.date)}</td>
                <td>{h.name}</td>
                <td>{TYPE_TEXT[h.type] ?? h.type}</td>
                <td>
                  <ConfirmAction
                    label={`Delete ${h.name}`}
                    question={`Delete ${h.name} on ${formatDay(h.date)}? Pay for that day can change.`}
                    confirmLabel="Yes, delete"
                    disabled={busy}
                    onConfirm={() => remove(h)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

export function Holidays() {
  const { api } = useAuth();
  const [year, setYear] = useState(() => Number(manilaDay(new Date()).slice(0, 4)));
  /** Goes up after adding, to load the list again. */
  const [version, setVersion] = useState(0);
  const [form, setForm] = useState<HolidayInput>({ date: '', name: '', type: 'regular' });
  const [done, setDone] = useState<string | null>(null);
  const { busy, error, setError, run } = useAction();

  function show(nextYear: number) {
    setDone(null);
    setYear(nextYear);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setDone(null);
    const holiday = { ...form, name: form.name.trim() };
    if (!holiday.date || !holiday.name) {
      setError('Enter a date and a name.');
      return;
    }
    void run(async () => {
      // A day in the report has room for one holiday, and the contract does not say what a second one does.
      const sameDay = (await api.listHolidays(holiday.date.slice(0, 4))).find((h) => h.date === holiday.date);
      if (sameDay) {
        setError(`${sameDay.name} is already on ${formatDay(holiday.date)}. Delete it first to change it.`);
        return;
      }
      await api.addHoliday(holiday);
      setForm({ ...form, date: '', name: '' });
      setYear(Number(holiday.date.slice(0, 4)));
      setVersion((v) => v + 1);
      setDone(`${holiday.name} was added.`);
    });
  }

  return (
    <section className="card" aria-label="Holidays">
      <div className="section-head">
        <h2>Holidays in {year}</h2>
        <div className="toolbar">
          <button type="button" disabled={busy} onClick={() => show(year - 1)}>
            Show {year - 1}
          </button>
          <button type="button" disabled={busy} onClick={() => show(year + 1)}>
            Show {year + 1}
          </button>
        </div>
      </div>
      <HolidayList
        key={`${year}-${version}`}
        year={String(year)}
        onRemoved={(h) => setDone(`${h.name} was deleted.`)}
      />
      <form aria-label="Add a holiday" onSubmit={onSubmit} noValidate>
        <div className="fields">
          <label>
            Date (Manila)
            <input
              type="date"
              value={form.date}
              disabled={busy}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
            />
          </label>
          <label>
            Holiday name
            <input
              value={form.name}
              autoComplete="off"
              disabled={busy}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </label>
          <label>
            Type
            <select
              value={form.type}
              disabled={busy}
              onChange={(e) => setForm({ ...form, type: e.target.value as HolidayInput['type'] })}
            >
              <option value="regular">Regular</option>
              <option value="special">Special</option>
            </select>
          </label>
          <button type="submit" disabled={busy}>
            Add holiday
          </button>
        </div>
        <ErrorText>{error}</ErrorText>
        {done && <p role="status">{done}</p>}
      </form>
    </section>
  );
}
