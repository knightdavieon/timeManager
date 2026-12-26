import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, type Api, type KioskStaff } from '../api';
import { Icon } from '../components/Icon';
import { addDays, formatDay, formatSpan, manilaDay, manilaToUtc } from '../time';
import { kioskErrorMessage } from './errors';
import { PinPad } from './PinPad';

export type RequestKind = 'correction' | 'leave';

export type RequestOutcome =
  | { kind: 'sent' }
  /** Definitely not filed. */
  | { kind: 'refused'; error: unknown }
  /** No clear answer, so the owner may or may not have it. */
  | { kind: 'unclear' };

/** Clears a form someone walked away from. */
export const FORM_IDLE_MS = 2 * 60_000;
export const SENT_MS = 8_000;
/** Longer than a normal result, because there is something to do about it. */
export const UNCLEAR_MS = 60_000;

const MAX_REASON = 500;
const OFFLINE = 'No internet connection, so this request cannot be sent. Try again when the tablet is connected.';

const EMPTY = { staffId: '', date: '', start: '', end: '', toDate: '', reason: '' };
type Fields = typeof EMPTY;

/** The requested hours in UTC. A clock out earlier than the clock in is on the next day. */
function hoursOf({ date, start, end }: Fields) {
  return { clockIn: manilaToUtc(date, start), clockOut: manilaToUtc(end < start ? addDays(date, 1) : date, end) };
}

function problemWith(kind: RequestKind, f: Fields): string | null {
  if (!f.staffId) return 'Choose your name.';
  if (kind === 'leave') {
    if (!f.date || !f.toDate) return 'Choose the first and last day of your leave.';
    if (f.date > f.toDate) return 'The last day must not be before the first day.';
  } else {
    if (!f.date) return 'Choose the day you started work.';
    if (!f.start || !f.end) return 'Enter both the clock in and the clock out time.';
    if (f.start === f.end) return 'The clock in and clock out times must be different.';
    if (Date.parse(hoursOf(f).clockOut) > Date.now()) return 'These hours have not happened yet. Check the day and times.';
  }
  return f.reason.trim() ? null : 'Write a short reason.';
}

function summaryOf(kind: RequestKind, f: Fields): string {
  if (kind === 'leave') {
    return f.date === f.toDate ? `leave on ${formatDay(f.date)}` : `leave from ${formatDay(f.date)} to ${formatDay(f.toDate)}`;
  }
  const { clockIn, clockOut } = hoursOf(f);
  return `${formatDay(f.date)}, ${formatSpan(clockIn, clockOut)}`;
}

interface Props {
  api: Api;
  kind: RequestKind;
  staff: KioskStaff[];
  offline: boolean;
  send: (person: KioskStaff, request: () => Promise<{ id: string }>) => Promise<RequestOutcome>;
  /** Back to the names. Must be stable, as timers depend on it. */
  onClose: () => void;
}

/** Files a correction or a leave request. Everything typed lives only in this component, and the PIN only in PinPad. */
export function RequestFlow({ api, kind, staff, offline, send, onClose }: Props) {
  const [view, setView] = useState<'form' | 'pin' | 'sent' | 'unclear'>('form');
  const [fields, setFields] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  useEffect(() => {
    if (view === 'pin') return; // PinPad has its own timer.
    const timer = setTimeout(onClose, { form: FORM_IDLE_MS, sent: SENT_MS, unclear: UNCLEAR_MS }[view]);
    return () => clearTimeout(timer);
  }, [view, fields, onClose]);

  const person = staff.find((s) => s.id === fields.staffId);

  const set = (name: keyof Fields) => (e: { target: { value: string } }) => {
    setError(null);
    setFields({ ...fields, [name]: e.target.value });
  };

  function next(e: FormEvent) {
    e.preventDefault();
    const problem = problemWith(kind, person ? fields : { ...fields, staffId: '' });
    setError(problem);
    if (!problem && !offline) setView('pin');
  }

  async function submit(pin: string) {
    if (sending.current || !person) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    const reason = fields.reason.trim();
    const outcome = await send(person, () =>
      kind === 'leave'
        ? api.requestLeave(person.id, pin, { fromDate: fields.date, toDate: fields.toDate, reason })
        : api.requestCorrection(person.id, pin, { date: fields.date, ...hoursOf(fields), reason }),
    );
    sending.current = false;
    setBusy(false);
    if (outcome.kind !== 'refused') return setView(outcome.kind);
    const code = outcome.error instanceof ApiError ? outcome.error.code : '';
    // The connection was gone before anything was sent.
    setError(code === 'NETWORK_ERROR' ? 'The request was not sent. Please try again.' : kioskErrorMessage(outcome.error));
    // Only a PIN problem can be fixed on the PIN pad.
    if (code !== 'INVALID_PIN' && code !== 'TOO_MANY_ATTEMPTS') setView('form');
  }

  if (view === 'pin' && person) {
    return (
      <PinPad
        staffName={person.name}
        prompt={`Enter your PIN to send this request: ${summaryOf(kind, fields)}.`}
        busy={busy}
        error={error}
        onSubmit={(pin) => void submit(pin)}
        onCancel={() => {
          setError(null);
          setView('form');
        }}
        cancelLabel="Back to the form"
      />
    );
  }

  if (view === 'sent' || view === 'unclear') {
    return (
      <section className={`card punch-result ${view === 'unclear' ? 'punch-saved' : ''}`}>
        <span className="mark">
          <Icon name={view === 'sent' ? 'check' : 'warn'} size={48} />
        </span>
        <div role="status">
          <h1>{person?.name}</h1>
          <p className="punch-action">{view === 'sent' ? 'Request sent' : 'Request not confirmed'}</p>
          <p>{summaryOf(kind, fields)}</p>
          <p className="notice">
            {view === 'sent'
              ? 'The owner will approve or reject it. Nothing changes until then.'
              : 'The server did not answer clearly, so the owner may or may not have this request. It is not saved on this tablet. Ask the owner before you send it again.'}
          </p>
        </div>
        <button type="button" className="primary" onClick={onClose}>
          Done
        </button>
      </section>
    );
  }

  const today = manilaDay(new Date());
  const overnight = kind === 'correction' && !!fields.start && !!fields.end && fields.end < fields.start;
  return (
    <form className="card request-form" noValidate aria-labelledby="request-title" onSubmit={next}>
      <h1 id="request-title">{kind === 'leave' ? 'Ask for leave' : 'Fix my hours'}</h1>
      <p className="muted">
        {kind === 'leave'
          ? 'Leave is unpaid. The owner has to approve it.'
          : 'For a missed or wrong punch in the current pay period. Enter the full, correct hours. The owner has to approve them.'}
      </p>
      <label>
        Your name
        <select value={person ? fields.staffId : ''} onChange={set('staffId')}>
          <option value="">Choose your name</option>
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {kind === 'leave' ? (
        <div className="fields">
          <label>
            First day
            <input type="date" value={fields.date} onChange={set('date')} />
          </label>
          <label>
            Last day (included)
            <input type="date" min={fields.date} value={fields.toDate} onChange={set('toDate')} />
          </label>
        </div>
      ) : (
        <div className="fields">
          <label>
            Day you started work
            {/* The server decides what the current pay period is. It never starts before this month. */}
            <input type="date" min={`${today.slice(0, 8)}01`} max={today} value={fields.date} onChange={set('date')} />
          </label>
          <label>
            Clock in
            <input type="time" value={fields.start} onChange={set('start')} />
          </label>
          <label>
            Clock out
            <input type="time" value={fields.end} onChange={set('end')} />
          </label>
        </div>
      )}
      <p className="muted">
        {overnight ? 'The clock out is on the next day. ' : ''}
        {kind === 'leave' ? 'Dates are Manila dates.' : 'Times are in Manila time.'}
      </p>
      <label>
        Reason
        <textarea rows={3} maxLength={MAX_REASON} autoComplete="off" value={fields.reason} onChange={set('reason')} />
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {offline && (
        <p role="alert" className="notice">
          {OFFLINE}
        </p>
      )}
      <div className="pin-actions">
        <button type="button" onClick={onClose}>
          Back to names
        </button>
        <button type="submit" className="primary" disabled={offline}>
          Next: enter PIN
        </button>
      </div>
    </form>
  );
}
