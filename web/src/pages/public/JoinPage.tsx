import { useRef, useState, type FormEvent } from 'react';
import { ApiError, type Api, type JoinInput } from '../../api';
import type { Transport } from '../../api/transport';
import { cafeName } from '../../cafeName';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { newPunchId } from '../../kiosk/pinCrypto';
import { MAX_NAME, MIN_PASSWORD } from '../../limits';
import { PERSONAL_FIELDS, personalProblem } from '../../personal';
import { LinkGate, linkProblem, type LinkProblem } from './LinkGate';

const MESSAGES: Record<LinkProblem, string> = {
  LINK_INVALID: 'This link is not valid. Open the whole link the owner sent you, or ask the owner for a new one.',
  LINK_EXPIRED: 'This link has expired. Ask the owner for a new one.',
  LINK_USED: 'The form for this link was already sent. The owner will check it. If you did not send it, tell the owner.',
  LINK_CANCELLED: 'This link was cancelled and no longer works. Ask the owner for a new one.',
};

const EMPTY = {
  name: '',
  email: '',
  phone: '',
  address: '',
  emergencyName: '',
  emergencyPhone: '',
  password: '',
  password2: '',
  pin: '',
  pin2: '',
};
type Values = typeof EMPTY;
type Key = keyof Values;
type Problems = Partial<Record<Key, string>>;

const NO_SECRETS = { password: '', password2: '', pin: '', pin2: '' };
const SECRETS = Object.keys(NO_SECRETS);
const EMAIL_REFUSED = 'This email cannot be used here. Use another one or ask the owner.';

function findProblems(v: Values): Problems {
  const found: Problems = {};
  if (!v.name) found.name = 'Enter your name.';
  if (!/^\S+@\S+\.\S+$/.test(v.email)) found.email = 'Enter your email, such as name@example.com.';
  for (const { key, label } of PERSONAL_FIELDS) {
    const problem = v[key] ? personalProblem(key, v[key]) : `Enter this: ${label.toLowerCase()}.`;
    if (problem) found[key] = problem;
  }
  if (v.password.length < MIN_PASSWORD) found.password = `Use at least ${MIN_PASSWORD} characters.`;
  else if (v.password !== v.password2) found.password2 = 'The two passwords are different.';
  if (!/^\d{4,6}$/.test(v.pin)) found.pin = 'Use 4 to 6 digits.';
  else if (v.pin !== v.pin2) found.pin2 = 'The two PINs are different.';
  return found;
}

function JoinForm({ api, token, onEnded }: { api: Api; token: string; onEnded: (problem: LinkProblem) => void }) {
  const [values, setValues] = useState(EMPTY);
  const [problems, setProblems] = useState<Problems>({});
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<'form' | 'sending' | 'sent'>('form');
  const form = useRef<HTMLFormElement>(null);
  const sending = useRef(false);
  /**
   * What was last sent, and its id. Sending the same form again repeats the id, so it is saved once. A changed
   * form gets a new id, or the server would answer "saved" while keeping the earlier version.
   */
  const last = useRef({ content: '', requestId: '' });
  const busy = step === 'sending';

  function refuse(found: Problems, message: string) {
    setProblems(found);
    setError(message);
    // What was typed stays, except the password and PIN.
    setValues((v) => ({ ...v, ...NO_SECRETS }));
    const first = Object.keys(EMPTY).find((key) => key in found);
    if (first) form.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    if (sending.current) return;
    const trimmed = Object.fromEntries(
      Object.entries(values).map(([key, value]) => [key, SECRETS.includes(key) ? value : value.trim()]),
    ) as Values;
    const found = findProblems(trimmed);
    if (Object.keys(found).length > 0) {
      refuse(found, 'Nothing was sent. Correct the marked fields, then type your password and PIN again.');
      return;
    }
    const { password2: _password2, pin2: _pin2, ...details } = trimmed;
    const content = JSON.stringify(details);
    if (last.current.content !== content) last.current = { content, requestId: newPunchId() };
    const body: JoinInput = { token, requestId: last.current.requestId, ...details };

    sending.current = true;
    setProblems({});
    setError(null);
    setStep('sending');
    try {
      await api.join(body);
      last.current = { content: '', requestId: '' };
      setValues(EMPTY);
      setStep('sent');
    } catch (err) {
      setStep('form');
      const ended = linkProblem(err);
      if (ended) onEnded(ended);
      else if (!(err instanceof ApiError) || err.status === 0 || err.status >= 500) {
        // Everything stays as typed: the same form can be sent again safely.
        setError('We do not know yet if your form arrived. Check your connection and tap Send again. It is saved only once.');
      } else if (err.code === 'EMAIL_TAKEN') {
        refuse({ email: EMAIL_REFUSED }, 'Nothing was saved. Change your email, then type your password and PIN again.');
      } else if (err.code === 'TOO_MANY_ATTEMPTS') {
        setError('Too many tries from here. Nothing was saved. Wait 15 minutes, then tap Send again.');
      } else {
        refuse({}, 'Some details were not accepted and nothing was saved. Check them, then type your password and PIN again.');
      }
    } finally {
      sending.current = false;
    }
  }

  if (step === 'sent') {
    return <p role="status">Sent. The owner will check your details. You cannot clock in yet.</p>;
  }

  const field = (key: Key) => ({
    name: key,
    value: values[key],
    error: problems[key],
    disabled: busy,
    onChange: (value: string) => setValues((v) => ({ ...v, [key]: value })),
  });
  const secret = { type: 'password', autoComplete: 'new-password' };
  const pin = { type: 'password', inputMode: 'numeric', maxLength: 6, autoComplete: 'off' } as const;

  return (
    <form ref={form} className="stack" aria-label="Your details" onSubmit={(e) => void send(e)} noValidate>
      <p className="muted">All fields are required.</p>
      <Field label="Name" autoComplete="name" maxLength={MAX_NAME} {...field('name')} />
      <Field label="Email" type="email" autoComplete="email" {...field('email')} />
      {PERSONAL_FIELDS.map(({ key, label, ...input }) => (
        <Field key={key} label={label} {...input} {...field(key)} />
      ))}
      <Field label={`Password (at least ${MIN_PASSWORD} characters)`} {...secret} {...field('password')} />
      <Field label="Password again" {...secret} {...field('password2')} />
      <Field label="PIN for the cafe tablet (4 to 6 digits)" {...pin} {...field('pin')} />
      <Field label="PIN again" {...pin} {...field('pin2')} />
      <p className="hint">
        {cafeName()} uses these details to set up your account, to pay and contact you, and to call someone in an
        emergency. The owners can see them. Ask an owner to see or correct them. Please tell your emergency contact that
        you gave us their number.
      </p>
      <ErrorText>{error}</ErrorText>
      <button type="submit" className="primary" disabled={busy}>
        {busy ? 'Sending…' : 'Send'}
      </button>
    </form>
  );
}

export function JoinPage({ transport }: { transport: Transport }) {
  return (
    <LinkGate transport={transport} title="New employee" messages={MESSAGES}>
      {(link) => <JoinForm {...link} />}
    </LinkGate>
  );
}
