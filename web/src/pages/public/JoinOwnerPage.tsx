import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, type Api } from '../../api';
import type { Transport } from '../../api/transport';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { errorMessage } from '../../errorMessage';
import { useAction } from '../../hooks';
import { MIN_PASSWORD } from '../../limits';
import { LinkGate, linkProblem, type LinkProblem } from './LinkGate';

const MESSAGES: Record<LinkProblem, string> = {
  LINK_INVALID: 'This link is not valid. Open the whole link the owner sent you, or ask the owner for a new one.',
  LINK_EXPIRED: 'This link has expired. Ask the owner for a new one.',
  LINK_USED: 'This link has already been used. If you used it, log in with the password you chose.',
  LINK_CANCELLED: 'This link is no longer valid. Ask the owner for a new one.',
};

function acceptError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'INVITATION_MISMATCH') {
      return 'The email or the code is not right. Check both with the owner who invited you. Five wrong tries cancel the invitation.';
    }
    if (err.code === 'EMAIL_TAKEN') {
      return 'This email now belongs to another account, so you cannot use this invitation. Ask the owner for a new one with another email.';
    }
    if (err.code === 'TOO_MANY_ATTEMPTS') return 'Too many tries from here. Wait 15 minutes, then try again.';
    if (err.status === 0 || err.status >= 500) {
      return 'We do not know yet if this worked. Check your connection and try again. If the link then says it was already used, log in with the password you chose.';
    }
  }
  return errorMessage(err);
}

function AcceptForm({ api, token, onEnded }: { api: Api; token: string; onEnded: (problem: LinkProblem) => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const { busy, error, setError, run } = useAction(acceptError);

  async function accept(e: FormEvent) {
    e.preventDefault();
    if (!email.trim()) return setError('Enter the email this invitation was made for.');
    if (!/^\d{6}$/.test(code.trim())) return setError('Enter the 6-digit code the owner told you.');
    if (password.length < MIN_PASSWORD) return setError(`The password needs at least ${MIN_PASSWORD} characters.`);
    let ended: LinkProblem | null = null;
    const ok = await run(async () => {
      try {
        await api.acceptOwnerInvitation({ token, email: email.trim(), code: code.trim(), password });
      } catch (err) {
        ended = linkProblem(err);
        throw err;
      }
    });
    if (ok) {
      setPassword('');
      setDone(true);
    } else if (ended) onEnded(ended);
  }

  if (done) {
    return (
      <>
        <p role="status">You are now a co-owner. Log in with your email and the password you chose.</p>
        <Link className="textlink" to="/login">
          Go to the login page
        </Link>
      </>
    );
  }
  return (
    <form className="stack" aria-label="Accept the invitation" onSubmit={(e) => void accept(e)} noValidate>
      <p>Type the email this invitation was made for and the code the owner told you, then choose your own password.</p>
      <Field label="Email" type="email" autoComplete="username" value={email} disabled={busy} onChange={setEmail} />
      <Field
        label="6-digit code"
        inputMode="numeric"
        maxLength={6}
        autoComplete="off"
        value={code}
        disabled={busy}
        onChange={setCode}
      />
      <Field
        label={`Your new password (at least ${MIN_PASSWORD} characters)`}
        type="password"
        autoComplete="new-password"
        value={password}
        disabled={busy}
        onChange={setPassword}
      />
      <ErrorText>{error}</ErrorText>
      <button type="submit" className="primary" disabled={busy}>
        {busy ? 'Accepting…' : 'Accept'}
      </button>
    </form>
  );
}

export function JoinOwnerPage({ transport }: { transport: Transport }) {
  return (
    <LinkGate transport={transport} title="Co-owner invitation" messages={MESSAGES}>
      {(link) => <AcceptForm {...link} />}
    </LinkGate>
  );
}
