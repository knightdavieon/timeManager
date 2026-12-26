import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';

const MIN_PIN = 4;
const MAX_PIN = 6;
/** Go back to the names if someone walks away mid-entry. */
export const PIN_IDLE_MS = 30_000;

interface Props {
  staffName: string;
  prompt: string;
  busy: boolean;
  error: string | null;
  onSubmit: (pin: string) => void;
  onCancel: () => void;
  cancelLabel?: string;
}

export function PinPad({ staffName, prompt, busy, error, onSubmit, onCancel, cancelLabel = 'Back to names' }: Props) {
  const [pin, setPin] = useState('');

  useEffect(() => {
    if (busy) return;
    const timer = setTimeout(onCancel, PIN_IDLE_MS);
    return () => clearTimeout(timer);
  }, [pin, busy, error, onCancel]);

  function submit() {
    // Forget the PIN as soon as it is handed over.
    setPin('');
    onSubmit(pin);
  }

  const digitKey = (digit: string) => (
    <button
      key={digit}
      type="button"
      disabled={busy}
      onClick={() => setPin((p) => (p.length < MAX_PIN ? p + digit : p))}
    >
      {digit}
    </button>
  );

  return (
    <section className="card pin-card">
      <h1>Hi, {staffName}</h1>
      <p className="muted">{prompt}</p>
      <p className="pin-dots" role="img" aria-label={`${pin.length} digits entered`}>
        {'●'.repeat(pin.length) || '\u00a0'}
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="pin-grid">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(digitKey)}
        <button type="button" disabled={busy || !pin} onClick={() => setPin('')}>
          Clear
        </button>
        {digitKey('0')}
        <button
          type="button"
          aria-label="Delete last digit"
          disabled={busy || !pin}
          onClick={() => setPin((p) => p.slice(0, -1))}
        >
          <Icon name="back" size={28} />
        </button>
      </div>
      <div className="pin-actions">
        <button type="button" disabled={busy} onClick={onCancel}>
          {cancelLabel}
        </button>
        <button type="button" className="primary" disabled={busy || pin.length < MIN_PIN} onClick={submit}>
          {busy ? 'Checking…' : 'Enter'}
        </button>
      </div>
    </section>
  );
}
