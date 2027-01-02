import { useState, type FormEvent } from 'react';
import { ApiError, type Application, type ApproveInput, type EmployeeLink, type EmploymentType, type NewEmployeeLink } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ConfirmAction } from '../../components/ConfirmAction';
import { DataTable } from '../../components/DataTable';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { LinkBox } from '../../components/LinkBox';
import { EMPLOYMENT_TYPES } from '../../documents';
import { errorMessage } from '../../errorMessage';
import { useAction, useLoad } from '../../hooks';
import { MAX_NAME } from '../../limits';
import { parsePesos } from '../../money';
import { PERSONAL_FIELDS } from '../../personal';
import { formatManilaDateTime } from '../../time';

const STATUS: Record<EmployeeLink['status'], string> = {
  open: 'Open',
  waiting: 'Waiting for approval',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  expired: 'Expired',
};

const unclear = (err: unknown) => err instanceof ApiError && (err.status === 0 || err.status >= 500);

function createError(err: unknown): string {
  return unclear(err)
    ? 'We do not know if the link was made. Check the list below. If a new one is there, cancel it and make another, because a link cannot be shown again.'
    : errorMessage(err);
}

function cancelError(err: unknown): string {
  return err instanceof ApiError && err.code === 'ALREADY_DECIDED'
    ? 'The form for this link was already filled in, so the link was not cancelled. You can reject the person under Waiting for approval.'
    : errorMessage(err);
}

function decideError(err: unknown): string {
  if (unclear(err)) return 'We do not know if this was saved. If the person is still in the list below, try again.';
  if (err instanceof ApiError) {
    if (err.code === 'ALREADY_DECIDED') return 'This was already decided, maybe by another owner. The lists now show the latest.';
    if (err.code === 'EMAIL_TAKEN') {
      return 'Not approved: another account already uses this email. The person is still waiting. Change the email of the other account, or reject this one and send a new link.';
    }
  }
  return errorMessage(err);
}

function ApplicationCard({ person, busy, onApprove, onReject }: {
  person: Application;
  busy: boolean;
  onApprove: (job: ApproveInput) => void;
  onReject: () => void;
}) {
  const [position, setPosition] = useState('');
  const [startDate, setStartDate] = useState('');
  const [employmentType, setEmploymentType] = useState<EmploymentType | ''>('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);

  function approve(e: FormEvent) {
    e.preventDefault();
    const dailyRate = parsePesos(amount);
    const missing = [
      !position.trim() && 'position',
      !startDate && 'start date',
      !employmentType && 'employment type',
      !dailyRate && 'daily rate above zero, such as 650 or 650.50',
    ].filter(Boolean);
    if (!startDate || !employmentType || !dailyRate || missing.length > 0) {
      setError(`Not approved yet. Fill in: ${missing.join(', ')}.`);
      return;
    }
    setError(null);
    onApprove({ position: position.trim(), startDate, employmentType, dailyRate });
  }

  return (
    <details>
      <summary>
        {person.name}
        {person.label && ` (link: ${person.label})`}, sent {formatManilaDateTime(person.sentAt)}
      </summary>
      <p className="notice">Check that this is really the person you sent the link to.</p>
      <dl className="lines">
        <div>
          <dt>Name</dt>
          <dd className="request-text">{person.name}</dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd className="request-text">{person.email}</dd>
        </div>
        {PERSONAL_FIELDS.map(({ key, label }) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd className="request-text">{person[key]}</dd>
          </div>
        ))}
        <div>
          <dt>Password and PIN</dt>
          <dd>Set by the person, not shown</dd>
        </div>
      </dl>
      <form aria-label={`Approve ${person.name}`} onSubmit={approve} noValidate>
        <div className="fields">
          <Field label="Position" autoComplete="off" value={position} disabled={busy} onChange={setPosition} />
          <Field label="Start date" type="date" value={startDate} disabled={busy} onChange={setStartDate} />
          <label>
            Employment type
            <select
              value={employmentType}
              disabled={busy}
              onChange={(e) => setEmploymentType(e.target.value as EmploymentType | '')}
            >
              <option value="">Choose one</option>
              {EMPLOYMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <Field
            label="Daily rate (₱)"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            disabled={busy}
            onChange={setAmount}
          />
        </div>
        <p className="muted">The rate counts from the start date.</p>
        <ErrorText>{error}</ErrorText>
        <div className="toolbar">
          <button type="submit" className="primary" disabled={busy}>
            Approve {person.name}
          </button>
          <ConfirmAction
            label={`Reject ${person.name}`}
            question={`Reject ${person.name}? Their details, password and PIN are erased and cannot be brought back. If this is a mistake, they need a new link.`}
            confirmLabel="Yes, reject and erase"
            disabled={busy}
            onConfirm={onReject}
          />
        </div>
      </form>
    </details>
  );
}

export function NewEmployeesPage() {
  const { api } = useAuth();
  const links = useLoad(api.listEmployeeLinks);
  const applications = useLoad(api.listApplications);
  const [label, setLabel] = useState('');
  /** Only kept on this screen. It cannot be shown again. */
  const [made, setMade] = useState<(NewEmployeeLink & { label: string }) | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const creating = useAction(createError);
  const cancelling = useAction(cancelError);
  const deciding = useAction(decideError);

  function start() {
    setMessage(null);
    for (const a of [creating, cancelling, deciding]) a.setError(null);
  }

  // After every try, also a failed one: it may have arrived, or another owner was first.
  function reload() {
    void links.reload();
    void applications.reload();
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    start();
    const text = label.trim();
    await creating.run(async () => {
      setMade({ ...(await api.createEmployeeLink(text || undefined)), label: text });
      setLabel('');
    });
    reload();
  }

  async function cancel(link: EmployeeLink) {
    start();
    await cancelling.run(async () => {
      await api.cancelEmployeeLink(link.id);
      if (made?.id === link.id) setMade(null);
      setMessage('The link was cancelled and no longer works.');
    });
    reload();
  }

  async function decide(action: () => Promise<unknown>, done: string) {
    start();
    await deciding.run(async () => {
      await action();
      setMessage(done);
    });
    reload();
  }

  return (
    <>
      <h1>New employees</h1>
      {message && <p role="status">{message}</p>}
      <section className="card" aria-label="Waiting for approval">
        <h2>Waiting for approval{applications.data ? ` (${applications.data.length})` : ''}</h2>
        <ErrorText>{deciding.error}</ErrorText>
        <ErrorText>{applications.error}</ErrorText>
        {applications.error && (
          <button type="button" aria-label="Try again: applications" onClick={() => void applications.reload()}>
            Try again
          </button>
        )}
        {applications.loading && !applications.data && <p className="muted">Loading applications…</p>}
        {applications.data?.length === 0 && <p className="muted">Nobody is waiting.</p>}
        {applications.data?.map((person) => (
          <ApplicationCard
            key={person.id}
            person={person}
            busy={deciding.busy}
            onApprove={(job) =>
              void decide(
                () => api.approveApplication(person.id, job),
                `${person.name} is approved and can log in with the password they chose. They are now in Staff and on the tablet.`,
              )
            }
            onReject={() =>
              void decide(
                () => api.rejectApplication(person.id),
                `${person.name} was rejected. Their details, password and PIN were erased.`,
              )
            }
          />
        ))}
      </section>
      <form className="card" aria-label="Make a link" onSubmit={(e) => void create(e)} noValidate>
        <h2>Make a link</h2>
        <p className="muted">
          One link is for one person and works for 3 days. Nothing is active until an owner approves the form.
        </p>
        <div className="fields">
          <Field
            label="Label (optional), such as “Dina, barista”"
            autoComplete="off"
            maxLength={MAX_NAME}
            value={label}
            disabled={creating.busy}
            onChange={setLabel}
          />
          <button type="submit" className="primary" disabled={creating.busy}>
            {creating.busy ? 'Making the link…' : 'Make link'}
          </button>
        </div>
        <ErrorText>{creating.error}</ErrorText>
        {made && (
          <div role="group" aria-label="New link">
            <p className="notice">This link is shown only now. Copy it and send it yourself. The app sends nothing.</p>
            <div className="stack">
              <LinkBox label={made.label ? `Link for ${made.label}` : 'Link'} path="/join" token={made.token} />
            </div>
            <p>It stops working on {formatManilaDateTime(made.expiresAt)}.</p>
          </div>
        )}
      </form>
      <section className="card" aria-label="Links">
        <h2>Links</h2>
        <ErrorText>{cancelling.error}</ErrorText>
        <ErrorText>{links.error}</ErrorText>
        {links.error && (
          <button type="button" aria-label="Try again: links" onClick={() => void links.reload()}>
            Try again
          </button>
        )}
        {links.loading && !links.data && <p className="muted">Loading links…</p>}
        {links.data?.length === 0 && <p className="muted">No links yet.</p>}
        {!!links.data?.length && (
          <DataTable heads={['Label', 'Made by', 'Ends', 'Status', 'Action']}>
            {[...links.data]
              .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
              .map((l) => (
                <tr role="row" key={l.id}>
                  <td role="cell">{l.label || 'No label'}</td>
                  <td role="cell">{l.createdBy}</td>
                  <td role="cell">{formatManilaDateTime(l.expiresAt)}</td>
                  <td role="cell">{STATUS[l.status]}</td>
                  <td role="cell">
                    {l.status === 'open' && (
                      <button type="button" className="danger" disabled={cancelling.busy} onClick={() => void cancel(l)}>
                        {l.label ? `Cancel link for ${l.label}` : 'Cancel link'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
          </DataTable>
        )}
      </section>
    </>
  );
}
