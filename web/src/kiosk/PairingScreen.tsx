import { useState, type FormEvent } from 'react';
import { apiMode } from '../api';
import { MOCK_KIOSK } from '../api/mock';
import { Brand } from '../branding/Logo';
import { pairingErrorMessage } from './errors';
import { usePendingCount } from './useSync';

interface Props {
  notice: string | null;
  onPair: (code: string, name: string) => Promise<void>;
}

export function PairingScreen({ notice, onPair }: Props) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { pending } = usePendingCount();

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (!code.trim() || !name.trim()) {
      setError('Enter the pairing code and a name for this tablet.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onPair(code.trim(), name.trim());
    } catch (err) {
      setError(pairingErrorMessage(err));
      setSubmitting(false);
    }
  }

  const message = error ?? notice;

  return (
    <div className="login-wrap">
      <form className="card login" onSubmit={onSubmit} noValidate>
        <Brand />
        <h1>Pair this tablet</h1>
        <p className="muted">Ask the owner for a pairing code. Each code works once and expires after 10 minutes.</p>
        {!!pending && (
          <p className="notice">
            {pending} saved {pending === 1 ? 'punch is' : 'punches are'} still on this tablet. They will be sent after
            you pair it. Do not clear this browser’s data.
          </p>
        )}
        <label>
          Pairing code
          <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" disabled={submitting} />
        </label>
        <label>
          Tablet name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Counter tablet"
            autoComplete="off"
            disabled={submitting}
          />
        </label>
        {message && (
          <p role="alert" className="error">
            {message}
          </p>
        )}
        <button type="submit" className="primary" disabled={submitting}>
          {submitting ? 'Pairing…' : 'Pair tablet'}
        </button>
        {apiMode === 'mock' && (
          <div className="hint">
            <strong>Mock mode</strong> (no backend). Pairing code: {MOCK_KIOSK.pairingCode} (expired:{' '}
            {MOCK_KIOSK.expiredCode}, already used: {MOCK_KIOSK.usedCode}). Demo PINs: Sam Staff{' '}
            {MOCK_KIOSK.pins['u-staff']}, Bea Barista {MOCK_KIOSK.pins['u-staff2']}.
          </div>
        )}
      </form>
    </div>
  );
}
