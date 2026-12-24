import { useState } from 'react';
import { ApiError, type PunchAction, type PunchIssue, type PunchIssueReason } from '../../api';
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
  NO_ACTION: 'Nobody answered In or Out on the tablet. Ask this person which one it was.',
  OVERLAP: 'It would overlap other hours already recorded for this person.',
};

const ACTION_TEXT = { in: 'Clock in', out: 'Clock out', unknown: 'In or Out not known' } as const;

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

/** The held clock out the server may approve together with this clock in. */
function outAfter(issue: PunchIssue, open: PunchIssue[]): PunchIssue | undefined {
  return open
    .filter(
      (i) =>
        i.staffId === issue.staffId && i.action === 'out' && Date.parse(i.punchedAt) > Date.parse(issue.punchedAt),
    )
    .sort((a, b) => Date.parse(a.punchedAt) - Date.parse(b.punchedAt))[0];
}

interface DecisionProps {
  issue: PunchIssue;
  /** Every punch still waiting. */
  open: PunchIssue[];
  busy: boolean;
  onApprove: (action: PunchAction) => void;
  onReject: () => void;
}

function Decision({ issue, open, busy, onApprove, onReject }: DecisionProps) {
  const [picked, setPicked] = useState<PunchAction | null>(null);
  const action = issue.action === 'unknown' ? picked : issue.action;
  const when = `for ${issue.staffName} on ${formatManilaDateTime(issue.punchedAt)}`;
  const out = action === 'in' ? outAfter(issue, open) : undefined;
  return (
    <>
      {issue.action === 'unknown' && (
        <fieldset className="weekdays" disabled={busy}>
          <legend>Which one was it?</legend>
          {(['in', 'out'] as const).map((a) => (
            <label key={a}>
              <input type="radio" name={`action-${issue.id}`} checked={picked === a} onChange={() => setPicked(a)} />
              {a === 'in' ? 'In' : 'Out'}
            </label>
          ))}
        </fieldset>
      )}
      <div className="toolbar">
        <ConfirmAction
          // Choosing the other one starts the question again.
          key={action}
          label="Approve"
          tone="normal"
          question={
            `Approve the ${action && ACTION_TEXT[action].toLowerCase()} ${when}? It will be added to their hours.` +
            (out
              ? ` Their clock out on ${formatManilaDateTime(out.punchedAt)} may be approved too. It is waiting because: ${REASON_TEXT[out.reason] ?? 'This punch needs a check.'}`
              : '')
          }
          confirmLabel="Yes, approve"
          disabled={busy || !action}
          onConfirm={() => action && onApprove(action)}
        />
        <ConfirmAction
          label="Reject"
          question={`Reject the ${issue.action === 'unknown' ? 'punch' : ACTION_TEXT[issue.action].toLowerCase()} ${when}? It will not count in their hours. This cannot be undone.`}
          confirmLabel="Yes, reject"
          disabled={busy}
          onConfirm={onReject}
        />
      </div>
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

  /** Approves the punch as `approveAs`, or rejects it when that is null. */
  function decide(issue: PunchIssue, approveAs: PunchAction | null) {
    setDone(null);
    void run(async () => {
      try {
        if (approveAs) await api.approvePunchIssue(issue.id, issue.action === 'unknown' ? approveAs : undefined);
        else await api.rejectPunchIssue(issue.id);
      } catch (err) {
        if (err instanceof ApiError && err.code === 'ALREADY_DECIDED') void issues.reload();
        throw err;
      }
      const action = approveAs ?? issue.action;
      setDone(
        `${action === 'unknown' ? 'Punch' : ACTION_TEXT[action]} for ${issue.staffName} ${approveAs ? 'approved and added to their hours' : 'rejected'}.`,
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
                {open.map((issue) => (
                  <tr key={issue.id}>
                    <IssueDetails issue={issue} />
                    <td>
                      <Decision
                        issue={issue}
                        open={open}
                        busy={busy}
                        onApprove={(action) => decide(issue, action)}
                        onReject={() => decide(issue, null)}
                      />
                    </td>
                  </tr>
                ))}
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
