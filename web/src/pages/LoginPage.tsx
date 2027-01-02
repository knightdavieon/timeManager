import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ApiError, apiMode } from '../api';
import { MOCK_CREDENTIALS } from '../api/mock';
import { homePathFor, useAuth } from '../auth/AuthContext';
import { Brand } from '../branding/Logo';

const ERROR_MESSAGES: Record<string, string> = {
  ACCOUNT_DISABLED: 'This account has been disabled. Ask the owner for help.',
  APPROVAL_PENDING: 'An owner has not approved your account yet. Wait for the owner, then log in again.',
  TOO_MANY_ATTEMPTS: 'Too many attempts. Try again later.',
  NETWORK_ERROR: 'Cannot reach the server. Check your connection.',
};

export function LoginPage({ showMockHint = apiMode === 'mock' }: { showMockHint?: boolean }) {
  const { status, user, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === 'authenticated' && user) return <Navigate to={homePathFor(user.role)} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    setSubmitting(true);
    try {
      const u = await login(email.trim(), password);
      navigate(homePathFor(u.role), { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(ERROR_MESSAGES[err.code] ?? (err.status === 401 ? 'Wrong email or password.' : err.message));
      } else {
        setError('Something went wrong. Try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-wrap">
      <form className="card login" onSubmit={onSubmit} noValidate>
        <Brand as="h1" />
        <p className="muted">Log in to see your shifts and hours.</p>

        <label>
          Email
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={submitting}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={submitting}
          />
        </label>

        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}

        <button type="submit" className="primary" disabled={submitting}>
          {submitting ? 'Logging in…' : 'Log in'}
        </button>

        {showMockHint && (
          <div className="hint">
            <strong>Mock mode</strong> (no backend). Demo accounts:
            <ul>
              <li>
                Owner: {MOCK_CREDENTIALS.owner.email} / {MOCK_CREDENTIALS.owner.password}
              </li>
              <li>
                Staff: {MOCK_CREDENTIALS.staff.email} / {MOCK_CREDENTIALS.staff.password}
              </li>
              <li>
                Disabled: {MOCK_CREDENTIALS.inactive.email} / {MOCK_CREDENTIALS.inactive.password}
              </li>
            </ul>
          </div>
        )}
      </form>
    </div>
  );
}
