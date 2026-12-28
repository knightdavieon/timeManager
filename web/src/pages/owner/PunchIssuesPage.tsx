import { useState } from 'react';
import { ApiError, type PunchAction, type PunchIssue, type PunchIssueReason } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ConfirmAction } from '../../components/ConfirmAction';
import { DataTable } from '../../components/DataTable';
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
  NOT_SIGNED:
    'This person had not signed, or an earlier punch of theirs was still waiting for review. You can approve it even if they have not signed.',
};

/** Nobody answered on the tablet, so the owner chooses, and may choose again while the punch is open. */
const needsAnswer = (issue: PunchIssue) => issue.reason === 'NO_ACTION' || issue.action === 'unknown';

function reasonText(issue: PunchIssue): string {
  if (issue.reason === 'NO_ACTION' && issue.action !== 'unknown') {
    return `Nobody answered In or Out on the tablet. ${ANSWER_TEXT[issue.action]} was chosen on this page.`;
  }
  if (issue.reason === 'NOT_SIGNED' && issue.action === 'out') {
    return 'An earlier punch of theirs was still waiting for review, so this one was saved for review too. Check the earlier one first.';
  }
  return REASON_TEXT[issue.reason] ?? 'This punch needs a check.';
}

function savedNotApplied(issue: PunchIssue, action: PunchAction): string {
  const next =
    action === 'in'
      ? 'If their clock out is also waiting here, choose Out for it if it has no answer, then approve this In again.'
      : 'If their clock in is also waiting here, approve that first, then approve this Out if it is still waiting.';
  return (
    `${ANSWER_TEXT[action]} was saved for ${issue.staffName}, but it is not applied yet and does not count in their hours. ` +
    `It does not fit the hours already recorded. What to do next: check the timesheet. ${next} ` +
    `If ${ANSWER_TEXT[action]} is wrong, choose the other one and approve again. If the punch is not needed, reject it.`
  );
}

const ISSUE_HEADS = ['Name', 'Punch', 'Received', 'Why it needs a check', 'Decision'];
const ANSWER_TEXT = { in: 'In', out: 'Out' } as const;
const ACTION_TEXT = { in: 'Clock in', out: 'Clock out', unknown: 'In or Out not known' } as const;

function IssueDetails({ issue }: { issue: PunchIssue }) {
  return (
    <>
      <td role="cell">{issue.staffName}</td>
      <td role="cell">
        {ACTION_TEXT[issue.action]}
        <span className="entry-note">{formatManilaDateTime(issue.punchedAt)}</span>
        {issue.status === 'open' && issue.reason === 'NO_ACTION' && issue.action !== 'unknown' && (
          <span className="entry-note">
            <span className="badge open">Saved, not applied yet</span>
          </span>
        )}
      </td>
      <td role="cell">{formatManilaDateTime(issue.receivedAt)}</td>
      <td role="cell">
        {reasonText(issue)}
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
  const action = picked ?? (issue.action === 'unknown' ? null : issue.action);
  const when = `for ${issue.staffName} on ${formatManilaDateTime(issue.punchedAt)}`;
  const out = action === 'in' ? outAfter(issue, open) : undefined;
  return (
    <>
      {needsAnswer(issue) && (
        <fieldset className="weekdays" disabled={busy}>
          <legend>Which one was it?</legend>
          {(['in', 'out'] as const).map((a) => (
            <label key={a}>
              <input type="radio" name={`action-${issue.id}`} checked={action === a} onChange={() => setPicked(a)} />
              {ANSWER_TEXT[a]}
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
              ? ` Their clock out on ${formatManilaDateTime(out.punchedAt)} may be approved too. It is waiting because: ${reasonText(out)}`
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
  const { busy, error, setError, run } = useAction();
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
        if (approveAs) await api.approvePunchIssue(issue.id, needsAnswer(issue) ? approveAs : undefined);
        else await api.rejectPunchIssue(issue.id);
      } catch (err) {
        const code = err instanceof ApiError ? err.code : null;
        if (code === 'ALREADY_DECIDED') void issues.reload();
        if (code === 'PUNCH_CONFLICT' && approveAs && issue.reason === 'NO_ACTION') {
          // The server kept the answer, so show it from the list.
          await issues.reload();
          setError(savedNotApplied(issue, approveAs));
          return;
        }
        throw err;
      }
      const action = approveAs ?? issue.action;
      setDone(
        `${action === 'unknown' ? 'Punch' : ACTION_TEXT[action]} for ${issue.staffName} ${approveAs ? 'approved and added to their hours' : 'rejected'}.`,
      );
      void issues.reload();
    });
  }

  return (
    <>
      <div className="section-head">
        <h1>Punch issues</h1>
        <button type="button" disabled={issues.loading} onClick={() => void issues.reload()}>
          Refresh
        </button>
      </div>
      <p>
        These punches could not be added to the timesheet. Most were saved on a tablet without a connection. They do not
        count in hours unless you approve them.
      </p>
      <ErrorText>{error}</ErrorText>
      <ErrorText>{issues.error}</ErrorText>
      {done && <p role="status">{done}</p>}
      {issues.loading && !issues.data && <p className="muted">Loading punch issues…</p>}
      {issues.data && (
        <section className="card" aria-label="Waiting for you">
          <h2>Waiting for you</h2>
          {open.length === 0 ? (
            <p className="muted">Nothing to check.</p>
          ) : (
            <DataTable heads={ISSUE_HEADS}>
                {open.map((issue) => (
                  <tr role="row" key={issue.id}>
                    <IssueDetails issue={issue} />
                    <td role="cell">
                      <Decision
                        // A newly saved answer replaces what was picked here.
                        key={issue.action}
                        issue={issue}
                        open={open}
                        busy={busy}
                        onApprove={(action) => decide(issue, action)}
                        onReject={() => decide(issue, null)}
                      />
                    </td>
                  </tr>
                ))}
              </DataTable>
          )}
        </section>
      )}
      {decided.length > 0 && (
        <section className="card" aria-label="Already decided">
          <h2>Already decided</h2>
          <DataTable heads={ISSUE_HEADS}>
              {decided.map((issue) => (
                <tr role="row" key={issue.id}>
                  <IssueDetails issue={issue} />
                  <td role="cell">
                    {issue.status === 'approved' ? 'Approved' : 'Rejected'}
                    {issue.decidedBy && ` by ${issue.decidedBy}`}
                    {issue.decidedAt && (
                      <span className="entry-note muted">{formatManilaDateTime(issue.decidedAt)}</span>
                    )}
                  </td>
                </tr>
              ))}
            </DataTable>
        </section>
      )}
    </>
  );
}
