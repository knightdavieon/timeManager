import { useState, type ReactNode } from 'react';
import { ApiError, type Correction, type Leave, type StaffRequest } from '../../api';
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
    return 'These hours overlap other hours already recorded for this person. Nothing was changed, and the request is still waiting. Check the timesheet. If the requested times are wrong, reject the request and ask them to send a new one.';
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

function originalHours(c: Correction): string {
  if (c.originalClockIn) return hoursText(c.date, c.originalClockIn, c.originalClockOut);
  return c.originalClockOut ? `No clock in, clock out ${formatManilaTime(c.originalClockOut)}` : 'Nothing recorded';
}

const leaveDays = (l: Leave) =>
  l.fromDate === l.toDate ? formatDay(l.fromDate) : `${formatDay(l.fromDate)} to ${formatDay(l.toDate)}`;

interface SectionProps<T extends StaffRequest> {
  title: string;
  /** "correction" or "leave request". */
  noun: string;
  load: () => Promise<T[]>;
  decide: (id: string, decision: 'approve' | 'reject') => Promise<void>;
  columns: { head: string; cell: (request: T) => ReactNode }[];
  approveQuestion: (request: T) => string;
}

function RequestSection<T extends StaffRequest>({ title, noun, load, decide, columns, approveQuestion }: SectionProps<T>) {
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
        await decide(request.id, decision);
      } catch (err) {
        if (err instanceof ApiError && (err.status === 404 || err.code === 'ALREADY_DECIDED')) void requests.reload();
        throw err;
      }
      setDone(`The ${noun} for ${request.staffName} was ${decision === 'approve' ? 'approved' : 'rejected'}.`);
      void requests.reload();
    });
  }

  const table = (rows: T[], decision: (request: T) => ReactNode) => (
    <table>
      <thead>
        <tr>
          <th>Name</th>
          {columns.map((c) => (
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
            {columns.map((c) => (
              <td key={c.head}>{c.cell(r)}</td>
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
        table(open, (r) => (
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
          {table(decided, (r) => (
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
  return (
    <>
      <h1>Requests</h1>
      <p>Staff send these from the kiosk tablet. Nothing changes until you approve. Dates and times are in Manila time.</p>
      <RequestSection<Correction>
        title="Corrections"
        noun="correction"
        load={api.listCorrections}
        decide={api.decideCorrection}
        columns={[
          { head: 'Day', cell: (c) => formatDay(c.date) },
          { head: 'Original', cell: originalHours },
          { head: 'Requested', cell: (c) => <strong>{requestedHours(c)}</strong> },
        ]}
        approveQuestion={(c) =>
          `Approve this correction for ${c.staffName}? Their hours on ${formatDay(c.date)} will be ${requestedHours(c)}. This cannot be undone here.`
        }
      />
      <RequestSection<Leave>
        title="Leave"
        noun="leave request"
        load={api.listLeave}
        decide={api.decideLeave}
        columns={[{ head: 'Days', cell: leaveDays }]}
        approveQuestion={(l) =>
          `Approve leave for ${l.staffName}, ${leaveDays(l)}? These days are unpaid. This cannot be undone here.`
        }
      />
    </>
  );
}
