import { useState, type FormEvent } from 'react';
import { ApiError, type OwnerInvitation, type OwnerRow } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { DataTable } from '../../components/DataTable';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { LinkBox } from '../../components/LinkBox';
import { errorMessage } from '../../errorMessage';
import { useAction, useLoad } from '../../hooks';
import { MAX_NAME } from '../../limits';
import { formatManilaDateTime } from '../../time';

const STATUS: Record<OwnerRow['status'], string> = {
  main: 'Main owner',
  co_owner: 'Co-owner',
  removed: 'Removed',
  invited: 'Invited',
};

const ACTIONS: Record<string, string> = {
  invited: 'Invited',
  cancelled: 'Invitation cancelled',
  accepted: 'Accepted the invitation',
  removed: 'Removed',
  restored: 'Restored',
};

const unclear = (err: unknown) => err instanceof ApiError && (err.status === 0 || err.status >= 500);

function inviteError(err: unknown): string {
  if (unclear(err)) {
    return 'We do not know if the invitation was made. Check the list below. If the person is there as Invited, cancel that invitation and make a new one, because its link cannot be shown again.';
  }
  if (err instanceof ApiError) {
    if (err.code === 'INVALID_CURRENT_PASSWORD') return 'Your own password is wrong. No invitation was made.';
    if (err.code === 'OWNER_REMOVED') return 'This email belongs to a removed co-owner. Restore them in the list below instead.';
    if (err.code === 'EMAIL_TAKEN') {
      return 'Another account already uses this email, or it has an open invitation or a waiting application. Use another email, or decide or cancel that one first.';
    }
  }
  return errorMessage(err);
}

function changeError(err: unknown): string {
  if (unclear(err)) return 'We do not know if this worked. The list shows the latest state we could load. Check it, then try again if needed.';
  if (err instanceof ApiError) {
    if (err.code === 'INVALID_CURRENT_PASSWORD') return 'Your own password is wrong. Nothing was changed.';
    if (err.code === 'EMAIL_MISMATCH') return 'The email you typed is not this person’s email. Nothing was changed.';
    if (err.code === 'ALREADY_DECIDED') return 'This invitation was already accepted, so this person is now a co-owner. You can remove them in the list.';
  }
  return errorMessage(err);
}

function InviteForm({ onInvited, onFailed, onClose }: {
  onInvited: (invitation: OwnerInvitation, name: string) => void;
  onFailed: () => void;
  onClose: () => void;
}) {
  const { api } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [email2, setEmail2] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, setError, run } = useAction(inviteError);

  async function invite(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return setError('Enter a name and an email.');
    if (email.trim().toLowerCase() !== email2.trim().toLowerCase()) {
      return setError('The two emails are different. No invitation was made.');
    }
    if (!password) return setError('Enter your own password.');
    setPassword('');
    const ok = await run(async () =>
      onInvited(await api.inviteOwner({ name: name.trim(), email: email.trim(), password }), name.trim()),
    );
    if (!ok) onFailed();
  }

  return (
    <form className="card" aria-label="Add co-owner" onSubmit={(e) => void invite(e)} noValidate>
      <h2>Add co-owner</h2>
      <p className="muted">They have no access until they accept. A co-owner can do everything except manage owners.</p>
      <div className="fields">
        <Field label="Name" autoComplete="off" maxLength={MAX_NAME} value={name} disabled={busy} onChange={setName} />
        <Field label="Email" type="email" autoComplete="off" value={email} disabled={busy} onChange={setEmail} />
        <Field label="Email again" type="email" autoComplete="off" value={email2} disabled={busy} onChange={setEmail2} />
        <Field
          label="Your own password"
          type="password"
          autoComplete="current-password"
          value={password}
          disabled={busy}
          onChange={setPassword}
        />
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="toolbar">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Making the invitation…' : 'Make invitation'}
        </button>
        <button type="button" disabled={busy} onClick={onClose}>
          Close
        </button>
      </div>
    </form>
  );
}

function ChangeForm({ person, change, onDone, onFailed, onClose }: {
  person: OwnerRow;
  change: 'remove' | 'restore';
  onDone: (message: string) => void;
  onFailed: () => void;
  onClose: () => void;
}) {
  const { api } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, setError, run } = useAction(changeError);
  const verb = change === 'remove' ? 'Remove' : 'Restore';

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) return setError(`Type the email of ${person.name} and your own password.`);
    setPassword('');
    const ok = await run(async () => {
      await api.changeOwner(person.id, change, { password, email: email.trim() });
      onDone(
        change === 'remove'
          ? `${person.name} was removed and logged out everywhere. Their records are kept.`
          : `${person.name} is a co-owner again and can log in with their old password.`,
      );
    });
    if (!ok) onFailed();
  }

  return (
    <form className="card" aria-label={`${verb} ${person.name}`} onSubmit={(e) => void save(e)} noValidate>
      <h2>
        {verb} {person.name}
      </h2>
      {change === 'remove' ? (
        <div className="notice">
          <p>They are logged out at once and cannot log in. Everything they did is kept. Removing does not stop:</p>
          <ul>
            <li>staff passwords and PINs they know. Set new ones on the Staff page.</li>
            <li>tablets they paired. Revoke them on the Devices page.</li>
            <li>Telegram alerts they receive. Those are changed on the server.</li>
          </ul>
        </div>
      ) : (
        <p className="notice">
          They can log in again with their old password. If someone else may know it, reset it first with the server
          command.
        </p>
      )}
      <div className="fields">
        <Field
          label={`Type the email of ${person.name}`}
          type="email"
          autoComplete="off"
          value={email}
          disabled={busy}
          onChange={setEmail}
        />
        <Field
          label="Your own password"
          type="password"
          autoComplete="current-password"
          value={password}
          disabled={busy}
          onChange={setPassword}
        />
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="toolbar">
        <button type="submit" className={change === 'remove' ? 'danger' : 'primary'} disabled={busy}>
          {busy ? 'Saving…' : `${verb} ${person.name}`}
        </button>
        <button type="button" disabled={busy} onClick={onClose}>
          Close
        </button>
      </div>
    </form>
  );
}

type Open = { view: 'add' } | { view: 'change'; person: OwnerRow; change: 'remove' | 'restore' };

export function OwnersPage() {
  const { api, user } = useAuth();
  const owners = useLoad(api.listOwners);
  const history = useLoad(api.ownerHistory);
  const [open, setOpen] = useState<Open | null>(null);
  /** Only kept on this screen. It cannot be shown again. */
  const [made, setMade] = useState<(OwnerInvitation & { name: string }) | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const cancelling = useAction(changeError);
  const isMain = owners.data?.some((o) => o.status === 'main' && o.id === user?.id) ?? false;

  function reload() {
    void owners.reload();
    void history.reload();
  }

  function show(next: Open | null) {
    setMessage(null);
    cancelling.setError(null);
    setOpen(next);
  }

  async function cancel(person: OwnerRow, invitationId: string) {
    show(null);
    await cancelling.run(async () => {
      await api.cancelOwnerInvitation(invitationId);
      if (made?.id === invitationId) setMade(null);
      setMessage(`The invitation for ${person.name} was cancelled. Its link no longer works.`);
    });
    reload();
  }

  function action(o: OwnerRow) {
    const { invitationId } = o;
    if (o.status === 'invited' && invitationId) {
      return (
        <button type="button" className="danger" disabled={cancelling.busy} onClick={() => void cancel(o, invitationId)}>
          Cancel invitation for {o.name}
        </button>
      );
    }
    if (o.status !== 'co_owner' && o.status !== 'removed') return null;
    const change = o.status === 'co_owner' ? 'remove' : 'restore';
    return (
      <button
        type="button"
        className={change === 'remove' ? 'danger' : undefined}
        onClick={() => show({ view: 'change', person: o, change })}
      >
        {change === 'remove' ? 'Remove' : 'Restore'} {o.name}
      </button>
    );
  }

  return (
    <>
      <div className="section-head">
        <h1>Owners</h1>
        {isMain && (
          <button type="button" className="primary" onClick={() => show({ view: 'add' })}>
            Add co-owner
          </button>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      <ErrorText>{cancelling.error}</ErrorText>
      {made && (
        <section className="card" aria-label={`Invitation for ${made.name}`}>
          <h2>Invitation for {made.name}</h2>
          <p className="notice">
            The link and the code are shown only now. Send the link yourself. Tell the code by phone, not in the same
            chat. The app sends nothing.
          </p>
          <div className="stack">
            <LinkBox label="Link" path="/join-owner" token={made.token} />
          </div>
          <p>Code</p>
          <p className="pairing-code">{made.code}</p>
          <p>Works once. It stops working on {formatManilaDateTime(made.expiresAt)}.</p>
        </section>
      )}
      {open?.view === 'add' && (
        <InviteForm
          onInvited={(invitation, name) => {
            setMade({ ...invitation, name });
            show(null);
            reload();
          }}
          onFailed={reload}
          onClose={() => show(null)}
        />
      )}
      {open?.view === 'change' && (
        <ChangeForm
          key={`${open.person.id} ${open.change}`}
          person={open.person}
          change={open.change}
          onDone={(text) => {
            show(null);
            setMessage(text);
            reload();
          }}
          onFailed={reload}
          onClose={() => show(null)}
        />
      )}
      <section className="card" aria-label="Owner accounts">
        {owners.data && !isMain && (
          <p className="muted">Only the main owner can add, remove or restore co-owners.</p>
        )}
        <ErrorText>{owners.error}</ErrorText>
        {owners.error && (
          <button type="button" onClick={() => void owners.reload()}>
            Try again
          </button>
        )}
        {owners.loading && !owners.data && <p className="muted">Loading owners…</p>}
        {owners.data && (
          <DataTable heads={isMain ? ['Name', 'Email', 'Status', 'Action'] : ['Name', 'Email', 'Status']}>
            {owners.data.map((o) => (
              <tr role="row" key={o.invitationId ?? o.id}>
                <td role="cell">{o.name}</td>
                <td role="cell">{o.email}</td>
                <td role="cell">
                  <span className="badge">{STATUS[o.status]}</span>
                  {o.status === 'invited' && o.expiresAt && (
                    <span className="entry-note">
                      {Date.parse(o.expiresAt) > Date.now()
                        ? `No access yet. Link works until ${formatManilaDateTime(o.expiresAt)}`
                        : 'No access. The link has expired'}
                    </span>
                  )}
                </td>
                {isMain && <td role="cell">{action(o)}</td>}
              </tr>
            ))}
          </DataTable>
        )}
      </section>
      <section className="card" aria-label="Owner history">
        <h2>History</h2>
        <ErrorText>{history.error}</ErrorText>
        {history.error && (
          <button type="button" aria-label="Try again: history" onClick={() => void history.reload()}>
            Try again
          </button>
        )}
        {history.loading && !history.data && <p className="muted">Loading the history…</p>}
        {history.data?.length === 0 && <p className="muted">Nothing recorded yet.</p>}
        {!!history.data?.length && (
          <DataTable heads={['When', 'What', 'Who', 'Email', 'By']}>
            {[...history.data]
              .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
              .map((h, i) => (
                <tr role="row" key={i}>
                  <td role="cell">{formatManilaDateTime(h.at)}</td>
                  <td role="cell">{ACTIONS[h.action] ?? h.action}</td>
                  <td role="cell">{h.name}</td>
                  <td role="cell">{h.email}</td>
                  <td role="cell">{h.by ?? 'The app'}</td>
                </tr>
              ))}
          </DataTable>
        )}
      </section>
    </>
  );
}
