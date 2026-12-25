import { useCallback, useState } from 'react';
import type { User } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ConfirmAction } from '../../components/ConfirmAction';
import { ErrorText } from '../../components/ErrorText';
import { useAction, useLoad } from '../../hooks';
import { formatPesos, parsePesos } from '../../money';
import { formatDayWithYear, manilaDay } from '../../time';

function PersonRates({ person }: { person: User }) {
  const { api } = useAuth();
  const rates = useLoad(useCallback(() => api.listRates(person.id), [api, person.id]));
  const [amount, setAmount] = useState('');
  const [from, setFrom] = useState(() => manilaDay(new Date()));
  const [done, setDone] = useState<string | null>(null);
  const { busy, error, run } = useAction();

  const dailyRate = parsePesos(amount);
  const newestFirst = [...(rates.data ?? [])].sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  const sameDay = newestFirst.find((r) => r.effectiveFrom === from);

  function question(): string {
    const parts = [`Pay ${person.name} ${formatPesos(dailyRate ?? 0)} a day from ${from && formatDayWithYear(from)}?`];
    if (sameDay) parts.push(`There is already a rate from that date: ${formatPesos(sameDay.dailyRate)}.`);
    if (from < manilaDay(new Date())) parts.push('That date is in the past, so pay from then on can change.');
    parts.push('A saved rate cannot be deleted here.');
    return parts.join(' ');
  }

  function save() {
    if (!dailyRate || !from) return;
    setDone(null);
    void run(async () => {
      const saved = await api.setRate(person.id, { dailyRate, effectiveFrom: from });
      setAmount('');
      setDone(
        `Saved: ${formatPesos(saved.dailyRate)} a day for ${person.name} from ${formatDayWithYear(saved.effectiveFrom)}.`,
      );
      void rates.reload();
    });
  }

  return (
    <>
      <ErrorText>{rates.error}</ErrorText>
      {rates.error && (
        <button type="button" onClick={() => void rates.reload()}>
          Try again
        </button>
      )}
      {rates.loading && !rates.data && <p className="muted">Loading rates…</p>}
      {rates.data?.length === 0 && <p className="notice">{person.name} has no daily rate yet.</p>}
      {newestFirst.length > 0 && (
        <table aria-label={`Daily rates for ${person.name}`}>
          <thead>
            <tr>
              <th>From</th>
              <th>Daily rate</th>
            </tr>
          </thead>
          <tbody>
            {newestFirst.map((r, i) => (
              <tr key={i}>
                <td>{formatDayWithYear(r.effectiveFrom)}</td>
                <td className="pay-amount">{formatPesos(r.dailyRate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {/* Enter must not skip the confirmation, so the form itself never submits. */}
      <form aria-label="New daily rate" onSubmit={(e) => e.preventDefault()} noValidate>
        <div className="fields">
          <label>
            New daily rate (₱)
            <input
              inputMode="decimal"
              autoComplete="off"
              placeholder="650.50"
              value={amount}
              disabled={busy}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label>
            Starts on (Manila date)
            <input type="date" value={from} disabled={busy} onChange={(e) => setFrom(e.target.value)} />
          </label>
        </div>
        {amount && !dailyRate && <ErrorText>Enter an amount above zero, such as 650 or 650.50.</ErrorText>}
        <ErrorText>{error}</ErrorText>
        {done && <p role="status">{done}</p>}
        <ConfirmAction
          label="Save rate"
          tone="normal"
          question={question()}
          confirmLabel="Yes, save rate"
          // Wait for the list, so the question can say when a rate from that date exists.
          disabled={busy || !dailyRate || !from || !rates.data}
          onConfirm={save}
        />
      </form>
    </>
  );
}

export function DailyRates() {
  const { api } = useAuth();
  const staff = useLoad(api.listStaff);
  const [staffId, setStaffId] = useState('');
  const people = staff.data?.filter((s) => s.role === 'staff') ?? [];
  const person = people.find((s) => s.id === staffId);

  return (
    <section className="card" aria-label="Daily rates">
      <h2>Daily rates</h2>
      <p className="muted">Earlier rates are kept. A new rate counts from its start date.</p>
      <ErrorText>{staff.error}</ErrorText>
      {staff.error && (
        <button type="button" onClick={() => void staff.reload()}>
          Try again
        </button>
      )}
      <div className="fields">
        <label>
          Staff member
          <select value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            <option value="">Choose a person</option>
            {people.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.active ? '' : ' (inactive)'}
              </option>
            ))}
          </select>
        </label>
      </div>
      {person && <PersonRates key={person.id} person={person} />}
    </section>
  );
}
