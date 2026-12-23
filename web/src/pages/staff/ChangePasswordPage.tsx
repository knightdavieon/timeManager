import { useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks';
import { MIN_PASSWORD } from '../../limits';

export function ChangePasswordPage() {
  const { api } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, run } = useAction();

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    if (!current) return setError('Enter your current password.');
    if (next.length < MIN_PASSWORD) return setError(`The new password needs at least ${MIN_PASSWORD} characters.`);
    if (next !== repeat) return setError('The two new passwords do not match.');
    setCurrent('');
    setNext('');
    setRepeat('');
    setSaved(await run(() => api.changePassword(current, next)));
  }

  const field = (label: string, value: string, onChange: (v: string) => void, autoComplete: string) => (
    <label>
      {label}
      <input
        type="password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        disabled={busy}
      />
    </label>
  );

  return (
    <>
      <h1>Change my password</h1>
      <form className="card login" onSubmit={onSubmit} noValidate>
        {field('Current password', current, setCurrent, 'current-password')}
        {field('New password', next, setNext, 'new-password')}
        {field('Repeat new password', repeat, setRepeat, 'new-password')}
        <p className="muted">Use at least {MIN_PASSWORD} characters.</p>
        <ErrorText>{error}</ErrorText>
        {saved && <p role="status">Your password was changed.</p>}
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Change password'}
        </button>
      </form>
    </>
  );
}
