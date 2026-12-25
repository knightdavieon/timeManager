import { useState, type ReactNode } from 'react';
import { ApiError, type Correction, type Leave, type StaffRequest, type TimeEntry } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ConfirmAction } from '../../components/ConfirmAction';
import { ErrorText } from '../../components/ErrorText';
import { errorMessage } from '../../errorMessage';
import { useAction, useLoad } from '../../hooks';
import { formatDay, formatManilaDateTime, formatManilaTime, formatSpan, manilaDay } from '../../time';

/** The shared texts for these codes talk about punches. */
function requestError(err: unknown): string {
  const code = err instanceof ApiError ? err.code : null;
  if (code === 'PUNCH_CONFLICT') {
    return 'These hours overlap a record you did not tick. Nothing was changed, and the request is still waiting. The list now shows the latest records. Tick every record this correction should replace, then approve again. If the requested times are wrong, reject the request and ask them to send a new one.';
  }
  if (code === 'VALIDATION_ERROR') {
    return 'This request was not accepted. The recorded hours may have changed. Nothing was changed. The list now shows the latest records, so check your choices and try again.';
  }
  if (code === 'ALREADY_DECIDED') return 'This request was already approved or rejected. The list now shows the latest.';
  return errorMessage(err);
}

/** Hours that start on `date`, unless the text says otherwise. */
function hoursText(date: string, start: string, end: string | null): string {
  const startDay = manilaDay(start);
  const hours = end ? formatSpan(start, end) : `${formatManilaTime(start)}, no clock out`;
  return startDay === date ? hours : `${formatDay(startDay)}, ${hours}`;
}

const requestedHours = (c: Correction) => hoursText(c.date, c.clockIn, c.clockOut);

/** The old values an approval replaced. */
function replacedHours(c: Correction): ReactNode {
  if (c.replacedEntries.length === 0) return 'Nothing replaced';
  return (
    <ul className="plain-list">
      {c.replacedEntries.map((e, i) => (
        <li key={i}>{hoursText(c.date, e.clockIn, e.clockOut)}</li>
      ))}
    </ul>
  );
}

function approveCorrectionQuestion(c: Correction, chosen: TimeEntry[]): string {
  const removed = chosen.map((e) => hoursText(c.date, e.clockIn, e.clockOut)).join('; and ');
  const change = removed
    ? `This will be removed: ${removed}. This will be added in its place: ${requestedHours(c)}.`
    : `Nothing will be removed. This will be added as a new record: ${requestedHours(c)}.`;
  return `Approve this correction for ${c.staffName} on ${formatDay(c.date)}? ${change} This cannot be undone here.`;
}

interface RecordChoiceProps {
  correction: Correction;
  chosen: TimeEntry[];
  disabled: boolean;
  onToggle: (entryId: string) => void;
}

/** The day's records, to tick the ones the correction replaces. */
function RecordChoice({ correction: c, chosen, disabled, onToggle }: RecordChoiceProps) {
  if (c.dayEntries.length === 0) return 'Nothing recorded';
  return (
    <fieldset className="plain record-choice" disabled={disabled}>
      <legend className="muted">Tick what this replaces. Tick nothing to add the hours.</legend>
      {c.dayEntries.map((e) => (
        <label key={e.id}>
          <input type="checkbox" checked={chosen.includes(e)} onChange={() => onToggle(e.id)} />
          <span>
            {hoursText(c.date, e.clockIn, e.clockOut)}
            {e.autoClosed && <span className="entry-note muted">Clocked out automatically</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

const leaveDays = (l: Leave) =>
  l.fromDate === l.toDate ? formatDay(l.fromDate) : `${formatDay(l.fromDate)} to ${formatDay(l.toDate)}`;

interface Column<T> {
  head: string;
  cell: (request: T, busy: boolean) => ReactNode;
}

interface SectionProps<T extends StaffRequest> {
  title: string;
  /** "correction" or "leave request". */
  noun: string;
  load: () => Promise<T[]>;
  decide: (request: T, decision: 'approve' | 'reject') => Promise<void>;
  columns: Column<T>[];
  /** Columns for decided requests, when they differ. */
  decidedColumns?: Column<T>[];
  approveQuestion: (request: T) => string;
}

/** After these answers the list on screen may be out of date. */
const STALE_CODES = ['ALREADY_DECIDED', 'PUNCH_CONFLICT', 'VALIDATION_ERROR'];

function RequestSection<T extends StaffRequest>({
  title,
  noun,
  load,
  decide,
  columns,
  decidedColumns = columns,
  approveQuestion,
}: SectionProps<T>) {
  const requests = useLoad(load);
  const { busy, error, run } = useAction(requestError);
  const [done, setDone] = useState<string | null>(null);

  const oldestFirst = [...(requests.data ?? [])].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const open = oldestFirst.filter((r) => r.status === 'open');
  const decided = oldestFirst.filter((r) => r.status !== 'open').reverse();

  function choose(request: T, decision: 'approve' | 'reject') {
    setDone(null);
    void run(async () => {
      try {
        await decide(request, decision);
      } catch (err) {
        if (err instanceof ApiError && (err.status === 404 || STALE_CODES.includes(err.code))) void requests.reload();
        throw err;
      }
      setDone(`The ${noun} for ${request.staffName} was ${decision === 'approve' ? 'approved' : 'rejected'}.`);
      void requests.reload();
    });
  }

  const table = (rows: T[], shown: Column<T>[], decision: (request: T) => ReactNode) => (
    <table>
      <thead>
        <tr>
          <th>Name</th>
          {shown.map((c) => (
            <th key={c.head}>{c.head}</th>
          ))}
          <th>Reason</th>
          <th>Decision</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>
              {r.staffName}
              <span className="entry-note muted">Sent {formatManilaDateTime(r.createdAt)}</span>
            </td>
            {shown.map((c) => (
              <td key={c.head}>{c.cell(r, busy)}</td>
            ))}
            <td className="request-text">{r.reason}</td>
            <td>{decision(r)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <section className="card" aria-label={title}>
      <div className="section-head">
        <h2>{title}</h2>
        <button
          type="button"
          aria-label={`Refresh ${title.toLowerCase()}`}
          disabled={requests.loading}
          onClick={() => void requests.reload()}
        >
          Refresh
        </button>
      </div>
      <ErrorText>{error}</ErrorText>
      <ErrorText>{requests.error}</ErrorText>
      {done && <p role="status">{done}</p>}
      {requests.loading && !requests.data && <p className="muted">Loading…</p>}
      {requests.data && open.length === 0 && <p className="muted">Nothing waiting for you.</p>}
      {open.length > 0 &&
        table(open, columns, (r) => (
          <div className="toolbar">
            <ConfirmAction
              label="Approve"
              tone="normal"
              question={approveQuestion(r)}
              confirmLabel="Yes, approve"
              disabled={busy}
              onConfirm={() => choose(r, 'approve')}
            />
            <ConfirmAction
              label="Reject"
              question={`Reject this ${noun} for ${r.staffName}? Nothing changes in their hours. This cannot be undone.`}
              confirmLabel="Yes, reject"
              disabled={busy}
              onConfirm={() => choose(r, 'reject')}
            />
          </div>
        ))}
      {decided.length > 0 && (
        <details>
          <summary>Already decided ({decided.length})</summary>
          {table(decided, decidedColumns, (r) => (
            <>
              {r.status === 'approved' ? 'Approved' : 'Rejected'}
              {r.decidedBy && ` by ${r.decidedBy}`}
              {r.decidedAt && <span className="entry-note muted">{formatManilaDateTime(r.decidedAt)}</span>}
            </>
          ))}
        </details>
      )}
    </section>
  );
}

export function RequestsPage() {
  const { api } = useAuth();
  /** Ticked record ids for each correction. */
  const [ticked, setTicked] = useState<Record<string, string[]>>({});
  // Only records still on the list, so what is confirmed is what is sent.
  const chosenFor = (c: Correction) => c.dayEntries.filter((e) => ticked[c.id]?.includes(e.id));

  function toggle(correctionId: string, entryId: string) {
    setTicked((all) => {
      const ids = all[correctionId] ?? [];
      const next = ids.includes(entryId) ? ids.filter((id) => id !== entryId) : [...ids, entryId];
      return { ...all, [correctionId]: next };
    });
  }

  const day: Column<Correction> = { head: 'Day', cell: (c) => formatDay(c.date) };
  const requested: Column<Correction> = { head: 'Requested', cell: (c) => <strong>{requestedHours(c)}</strong> };

  return (
    <>
      <h1>Requests</h1>
      <p>Staff send these from the kiosk tablet. Nothing changes until you approve. Dates and times are in Manila time.</p>
      <RequestSection<Correction>
        title="Corrections"
        noun="correction"
        load={api.listCorrections}
        decide={(c, decision) =>
          decision === 'approve'
            ? api.approveCorrection(
                c.id,
                chosenFor(c).map((e) => e.id),
              )
            : api.rejectCorrection(c.id)
        }
        columns={[
          day,
          {
            head: 'Recorded',
            cell: (c, busy) => (
              <RecordChoice
                correction={c}
                chosen={chosenFor(c)}
                disabled={busy}
                onToggle={(entryId) => toggle(c.id, entryId)}
              />
            ),
          },
          requested,
        ]}
        decidedColumns={[day, { head: 'Replaced', cell: replacedHours }, requested]}
        approveQuestion={(c) => approveCorrectionQuestion(c, chosenFor(c))}
      />
      <RequestSection<Leave>
        title="Leave"
        noun="leave request"
        load={api.listLeave}
        decide={(l, decision) => api.decideLeave(l.id, decision)}
        columns={[{ head: 'Days', cell: leaveDays }]}
        approveQuestion={(l) =>
          `Approve leave for ${l.staffName}, ${leaveDays(l)}? These days are unpaid. This cannot be undone here.`
        }
      />
    </>
  );
}
