import { useCallback, useState, type FormEvent } from 'react';
import { ApiError, type PayrollDay, type PayrollPerson } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { DataTable } from '../../components/DataTable';
import { ErrorText } from '../../components/ErrorText';
import { cutoffFor, nextCutoff, previousCutoff, type Cutoff } from '../../cutoff';
import { errorMessage } from '../../errorMessage';
import { useAction, useLoad } from '../../hooks';
import { formatPesos } from '../../money';
import { formatDay, formatDayWithYear, formatManilaTime, formatMinutes, formatSpan, manilaDay } from '../../time';
import { RestDayDecision } from './RestDayDecision';
import { ShortDecision } from './ShortDecision';

/** The shared texts for these codes talk about punches or say too little here. */
function payrollError(err: unknown): string {
  const code = err instanceof ApiError ? err.code : null;
  if (code === 'ALREADY_DECIDED') return 'This day was already decided. The report now shows the latest.';
  if (code === 'VALIDATION_ERROR') {
    return 'This was not accepted, and nothing was changed. The report now shows the latest. Check the day and the amount, then try again.';
  }
  return errorMessage(err);
}

const needsChecking = (d: PayrollDay) => d.flags.includes('NEEDS_CHECKING');
const undecided = (d: PayrollDay) => d.flags.includes('SHORT_UNDECIDED');
const restUndecided = (d: PayrollDay) => d.flags.includes('REST_DAY_UNDECIDED');
/** Under this many minutes on a rest day, the pay is the owner's choice. */
const REST_HALF_DAY = 240;
/** The report does not mark a chosen amount, but such a short rest day has pay only after a decision. */
const restDecided = (d: PayrollDay) =>
  !d.shift && !d.leave && d.workedMinutes > 0 && d.workedMinutes < REST_HALF_DAY && d.pay !== null && d.flags.length === 0;

/** What the owner chose for one day, in centavos. */
type Decision = { deduct: number } | { restDayPay: number };

function resultText(decision: Decision): string {
  if ('restDayPay' in decision) return `${formatPesos(decision.restDayPay)} for rest day work`;
  return decision.deduct === 0 ? 'full day paid' : `${formatPesos(decision.deduct)} deducted`;
}
/** Hours but no amount, and nothing left to review. Usually nobody has set a daily rate. */
const missingPay = (d: PayrollDay) => d.pay === null && d.flags.length === 0 && d.workedMinutes > 0;

function holidayText(holiday: NonNullable<PayrollDay['holiday']>): string {
  const kind = holiday.type === 'regular' ? 'Regular holiday' : holiday.type === 'special' ? 'Special holiday' : 'Holiday';
  return holiday.name ? `${kind}: ${holiday.name}` : kind;
}

function payText(d: PayrollDay): string {
  if (d.flags.length > 0) return 'Pending';
  return d.pay === null ? '—' : formatPesos(d.pay);
}

const DAY_HEADS = ['Date', 'Shift', 'Recorded', 'Worked', 'Short', 'Offset', 'Overtime', 'Pay'];

function DayRow({ day: d, name, busy, onDecide }: {
  day: PayrollDay;
  name: string;
  busy: boolean;
  onDecide: (decision: Decision) => void;
}) {
  return (
    <tr role="row">
      <td role="cell">
        {formatDay(d.date)}
        {d.holiday && <span className="entry-note muted">{holidayText(d.holiday)}</span>}
      </td>
      <td role="cell">{d.shift ? formatSpan(d.shift.start, d.shift.end) : 'Rest day'}</td>
      <td role="cell">
        {d.entries.length === 0 && 'No record'}
        {d.entries.map((e) => (
          <span key={e.id} className="entry-note">
            {e.clockOut ? formatSpan(e.clockIn, e.clockOut) : `${formatManilaTime(e.clockIn)}, no clock out`}
            {e.autoClosed && <span className="muted"> (clocked out automatically)</span>}
          </span>
        ))}
      </td>
      <td role="cell">{formatMinutes(d.workedMinutes)}</td>
      <td role="cell">{formatMinutes(d.shortMinutes)}</td>
      <td role="cell">{formatMinutes(d.offsetMinutes)}</td>
      <td role="cell">{formatMinutes(d.overtimeMinutes)}</td>
      <td role="cell">
        <strong className="pay-amount">{payText(d)}</strong>
        {d.leave && <span className="entry-note">Approved leave, unpaid</span>}
        {needsChecking(d) && (
          <span className="entry-note">
            <span className="badge open">Needs checking</span>
          </span>
        )}
        {undecided(d) && (
          <span className="entry-note">
            <span className="badge open">Short time not decided</span>
          </span>
        )}
        {/* Checking can change the hours, so the short time is decided after it. */}
        {undecided(d) && needsChecking(d) && (
          <span className="entry-note muted">Fix the record first, then decide the short time.</span>
        )}
        {undecided(d) && !needsChecking(d) && (
          <ShortDecision name={name} day={d} disabled={busy} onDecide={(deduct) => onDecide({ deduct })} />
        )}
        {restUndecided(d) && (
          <span className="entry-note">
            <span className="badge open">Rest day pay not decided</span>
          </span>
        )}
        {restUndecided(d) && needsChecking(d) && (
          <span className="entry-note muted">Fix the record first, then decide the rest day pay.</span>
        )}
        {((restUndecided(d) && !needsChecking(d)) || restDecided(d)) && (
          <RestDayDecision
            // Starts empty again once an amount is saved.
            key={String(d.pay)}
            name={name}
            day={d}
            decided={restDecided(d)}
            disabled={busy}
            onDecide={(restDayPay) => onDecide({ restDayPay })}
          />
        )}
      </td>
    </tr>
  );
}

function PersonReport({ person, busy, onDecide }: {
  person: PayrollPerson;
  busy: boolean;
  onDecide: (date: string, decision: Decision) => void;
}) {
  const { name, days, totals } = person;
  const pending = Boolean(totals.pending) || days.some((d) => d.flags.length > 0);
  const noPay = days.some(missingPay);
  const hours: [string, number][] = [
    ['Worked', totals.workedMinutes],
    ['Short', totals.shortMinutes],
    ['Offset', totals.offsetMinutes],
    ['Overtime', totals.overtimeMinutes],
    ['Night', totals.nightMinutes],
    ['Rest day', totals.restDayMinutes],
    ['Regular holiday', totals.regularHolidayMinutes],
    ['Special holiday', totals.specialHolidayMinutes],
  ];

  const waiting = days.filter((d) => d.flags.length > 0);
  const settled = days.filter((d) => d.flags.length === 0);

  const dayTable = (label: string, rows: PayrollDay[]) => (
    <DataTable label={label} heads={DAY_HEADS}>
      {rows.map((d) => (
        <DayRow key={d.date} day={d} name={name} busy={busy} onDecide={(decision) => onDecide(d.date, decision)} />
      ))}
    </DataTable>
  );

  return (
    <section className="slip" aria-label={name}>
      <h2>{name}</h2>
      <dl className="lines" aria-label={`Total hours for ${name}`}>
        {hours.map(([label, minutes]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{formatMinutes(minutes)}</dd>
          </div>
        ))}
      </dl>
      <p className="slip-total">
        <span>{pending || noPay ? 'Pay so far, not final' : 'Total pay'}</span>{' '}
        <strong className="pay">{totals.pay === null ? 'pending' : formatPesos(totals.pay)}</strong>
      </p>
      {pending && <p className="notice">Some days are pending. The total is not final until they are settled.</p>}
      {noPay && (
        <p className="notice">Some worked days have no pay amount. Check the daily rate for {name} in Pay settings.</p>
      )}
      {days.length === 0 && <p className="muted">No days to show in this cutoff.</p>}
      {waiting.length > 0 && (
        <>
          <h3>
            {waiting.length} {waiting.length === 1 ? 'day' : 'days'} waiting for you
          </h3>
          {dayTable(`Days waiting for ${name}`, waiting)}
        </>
      )}
      {settled.length > 0 && (
        <details>
          <summary>
            {waiting.length > 0 ? 'Other days' : 'Days'} ({settled.length})
          </summary>
          {dayTable(`Days for ${name}`, settled)}
        </details>
      )}
    </section>
  );
}

function download(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers start reading the file only after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const STALE_CODES = ['ALREADY_DECIDED', 'VALIDATION_ERROR'];

/** One cutoff. The page gives it a key, so another cutoff starts fresh. */
function CutoffReport({ from, to }: Cutoff) {
  const { api } = useAuth();
  const report = useLoad(useCallback(() => api.payroll(from, to), [api, from, to]));
  const { busy, error, run } = useAction(payrollError);
  const [done, setDone] = useState<string | null>(null);
  const staff = report.data?.staff;

  function decide(person: PayrollPerson, date: string, decision: Decision) {
    setDone(null);
    void run(async () => {
      try {
        const { staffId } = person;
        if ('restDayPay' in decision) await api.decideRestDay({ staffId, date, pay: decision.restDayPay });
        else await api.decideShortTime({ staffId, date, deduct: decision.deduct });
      } catch (err) {
        if (err instanceof ApiError && (err.status === 404 || STALE_CODES.includes(err.code))) void report.reload();
        throw err;
      }
      setDone(`Saved for ${person.name} on ${formatDay(date)}: ${resultText(decision)}.`);
      // The buttons stay off until the new report is in, so nobody decides the same day twice.
      await report.reload();
    });
  }

  function exportCsv() {
    setDone(null);
    void run(async () => download(await api.exportPayroll(from, to), `payroll-hours-${from}-to-${to}.csv`));
  }

  return (
    <>
      <div className="toolbar">
        <button type="button" disabled={busy || report.loading} onClick={() => void report.reload()}>
          Refresh
        </button>
        <button type="button" className="primary" disabled={busy || !report.data} onClick={exportCsv}>
          Download hours (CSV)
        </button>
        <span className="muted">The file has hours only, no pay.</span>
      </div>
      {to >= manilaDay(new Date()) && <p className="notice">This cutoff has not ended, so the report will still change.</p>}
      {report.data?.unsyncedWarning && (
        <p role="alert" className="notice">
          <strong>Some punches may be missing.</strong> A tablet still has unsent punches or has not connected since this
          cutoff ended. Connect it to the internet, check Devices, then refresh before you pay anyone or use the file.
        </p>
      )}
      <ErrorText>{error}</ErrorText>
      <ErrorText>{report.error}</ErrorText>
      {done && <p role="status">{done}</p>}
      {report.loading && !report.data && <p className="muted">Loading payroll…</p>}
      {staff?.length === 0 && <p className="muted">No staff in this cutoff.</p>}
      <div className="slips">
        {staff?.map((p) => (
          <PersonReport key={p.staffId} person={p} busy={busy} onDecide={(date, decision) => decide(p, date, decision)} />
        ))}
      </div>
    </>
  );
}

function CutoffPicker({ cutoffDay }: { cutoffDay: number }) {
  const today = manilaDay(new Date());
  const [cutoff, setCutoff] = useState(() => cutoffFor(today, cutoffDay));
  const [date, setDate] = useState('');

  // On submit, not while typing: a half-typed year is already a date to the browser.
  function goTo(e: FormEvent) {
    e.preventDefault();
    if (date) setCutoff(cutoffFor(date < today ? date : today, cutoffDay));
  }

  return (
    <>
      <h2>
        {formatDayWithYear(cutoff.from)} to {formatDayWithYear(cutoff.to)}
      </h2>
      <form className="fields filters" aria-label="Choose a cutoff" onSubmit={goTo} noValidate>
        <button type="button" onClick={() => setCutoff(previousCutoff(cutoff, cutoffDay))}>
          Previous cutoff
        </button>
        <button type="button" disabled={cutoff.to >= today} onClick={() => setCutoff(nextCutoff(cutoff, cutoffDay))}>
          Next cutoff
        </button>
        <label>
          Any date in the cutoff (Manila)
          <input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <button type="submit" disabled={!date}>
          Show cutoff
        </button>
      </form>
      <CutoffReport key={`${cutoff.from} ${cutoff.to}`} {...cutoff} />
    </>
  );
}

export function PayrollPage() {
  const { api } = useAuth();
  const settings = useLoad(api.getPaySettings);

  return (
    <>
      <h1>Payroll</h1>
      <ErrorText>{settings.error}</ErrorText>
      {settings.error && (
        <button type="button" onClick={() => void settings.reload()}>
          Try again
        </button>
      )}
      {settings.loading && !settings.data && <p className="muted">Loading…</p>}
      {settings.data && <CutoffPicker cutoffDay={settings.data.cutoffDay} />}
    </>
  );
}
