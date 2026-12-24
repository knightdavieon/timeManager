import { useState } from 'react';
import { ApiError, type PunchIssue, type PunchIssueReason } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ConfirmAction } from '../../components/ConfirmAction';
import { ErrorText } from '../../components/ErrorText';
import { FLAG_TEXT } from '../../components/syncFlags';
import { useAction, useLoad } from '../../hooks';
import { formatManilaDateTime } from '../../time';

const REASON_TEXT: Record<PunchIssueReason, string> = {
  WRONG_PIN: 'The PIN was wrong. Ask this person if they made the punch.',
  UNMATCHED: 'It does not fit the other punches, for example a clock out with no clock in before it.',
  STAFF_INACTIVE: 'This person’s account was not active.',
  FUTURE_TIME: 'The time is in the future. The tablet’s clock was probably wrong.',
  UNKNOWN_KEY: 'The PIN could not be checked. Ask this person if they made the punch.',
};

const ACTION_TEXT = { in: 'Clock in', out: 'Clock out' } as const;

function IssueDetails({ issue }: { issue: PunchIssue }) {
  return (
    <>
      <td>{issue.staffName}</td>
      <td>
        {ACTION_TEXT[issue.action]}
        <span className="entry-note">{formatManilaDateTime(issue.punchedAt)}</span>
      </td>
      <td>{formatManilaDateTime(issue.receivedAt)}</td>
      <td>
        {REASON_TEXT[issue.reason] ?? 'This punch needs a check.'}
        {issue.flags.map((f) => (
          <span key={f} className="entry-note">
            <span className="badge open">{FLAG_TEXT[f] ?? f}</span>
          </span>
        ))}
      </td>
    </>
  );
}

export function PunchIssuesPage() {
  const { api } = useAuth();
  const issues = useLoad(api.listPunchIssues);
  const { busy, error, run } = useAction();
  const [done, setDone] = useState<string | null>(null);

  const newestFirst = [...(issues.data ?? [])].sort((a, b) => Date.parse(b.punchedAt) - Date.parse(a.punchedAt));
  // Oldest first for open ones: a clock in must be approved before the clock out that follows it.
  const open = newestFirst.filter((i) => i.status === 'open').reverse();
  const decided = newestFirst.filter((i) => i.status !== 'open');

  function decide(issue: PunchIssue, approve: boolean) {
    setDone(null);
    void run(async () => {
      try {
        await (approve ? api.approvePunchIssue(issue.id) : api.rejectPunchIssue(issue.id));
      } catch (err) {
        if (err instanceof ApiError && err.code === 'ALREADY_DECIDED') void issues.reload();
        throw err;
      }
      setDone(
        `${ACTION_TEXT[issue.action]} for ${issue.staffName} ${approve ? 'approved and added to their hours' : 'rejected'}.`,
      );
      void issues.reload();
    });
  }

  const head = (last: string) => (
    <thead>
      <tr>
        <th>Name</th>
        <th>Punch</th>
        <th>Received</th>
        <th>Why it needs a check</th>
        <th>{last}</th>
      </tr>
    </thead>
  );

  return (
    <>
      <div className="section-head">
        <h1>Punch issues</h1>
        <button type="button" disabled={issues.loading} onClick={() => void issues.reload()}>
          Refresh
        </button>
      </div>
      <p>
        These punches were saved on a tablet without a connection and could not be added to the timesheet. They do not
        count in hours unless you approve them.
      </p>
      <ErrorText>{error ?? issues.error}</ErrorText>
      {done && <p role="status">{done}</p>}
      {issues.loading && !issues.data && <p className="muted">Loading punch issues…</p>}
      {issues.data && (
        <section className="card" aria-label="Waiting for you">
          <h2>Waiting for you</h2>
          {open.length === 0 ? (
            <p className="muted">Nothing to check.</p>
          ) : (
            <table>
              {head('Decision')}
              <tbody>
                {open.map((issue) => {
                  const what = `${ACTION_TEXT[issue.action].toLowerCase()} for ${issue.staffName} on ${formatManilaDateTime(issue.punchedAt)}`;
                  return (
                    <tr key={issue.id}>
                      <IssueDetails issue={issue} />
                      <td>
                        <div className="toolbar">
                          <ConfirmAction
                            label="Approve"
                            tone="normal"
                            question={`Approve the ${what}? It will be added to their hours.`}
                            confirmLabel="Yes, approve"
                            disabled={busy}
                            onConfirm={() => decide(issue, true)}
                          />
                          <ConfirmAction
                            label="Reject"
                            question={`Reject the ${what}? It will not count in their hours. This cannot be undone.`}
                            confirmLabel="Yes, reject"
                            disabled={busy}
                            onConfirm={() => decide(issue, false)}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      )}
      {decided.length > 0 && (
        <section className="card" aria-label="Already decided">
          <h2>Already decided</h2>
          <table>
            {head('Decision')}
            <tbody>
              {decided.map((issue) => (
                <tr key={issue.id}>
                  <IssueDetails issue={issue} />
                  <td>
                    {issue.status === 'approved' ? 'Approved' : 'Rejected'}
                    {issue.decidedBy && ` by ${issue.decidedBy}`}
                    {issue.decidedAt && (
                      <span className="entry-note muted">{formatManilaDateTime(issue.decidedAt)}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
