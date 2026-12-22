import { useState, type FormEvent } from 'react';
import type { User } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks';
import { MIN_PASSWORD } from '../../limits';

export function AddStaffForm({ onAdded, onClose }: { onAdded: (user: User) => void; onClose: () => void }) {
  const { api } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, setError, run } = useAction();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !email.trim()) {
      setError('Enter a name and an email.');
      return;
    }
    if (password.length < MIN_PASSWORD) {
      setError(`The password needs at least ${MIN_PASSWORD} characters.`);
      return;
    }
    setPassword('');
    void run(async () => onAdded(await api.createStaff({ name: name.trim(), email: email.trim(), password })));
  }

  return (
    <form className="card" aria-label="Add staff" onSubmit={onSubmit} noValidate>
      <h2>Add staff</h2>
      <div className="fields">
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" disabled={busy} />
        </label>
        <label>
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="off"
            disabled={busy}
          />
        </label>
        <label>
          First password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            disabled={busy}
          />
        </label>
      </div>
      <p className="muted">At least {MIN_PASSWORD} characters. Tell it to them in person; it is not shown again.</p>
      <ErrorText>{error}</ErrorText>
      <div className="toolbar">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Adding…' : 'Add'}
        </button>
        <button type="button" onClick={onClose} disabled={busy}>
          Close
        </button>
      </div>
    </form>
  );
}
