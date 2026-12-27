import { useState } from 'react';

interface Props {
  label: string;
  question: string;
  confirmLabel: string;
  disabled?: boolean;
  tone?: 'danger' | 'normal';
  /** Runs when the button is tapped. Return false to not ask, for example when something is missing. */
  onAsk?: () => boolean;
  onConfirm: () => void;
}

/** A button that asks before it acts. */
export function ConfirmAction({ label, question, confirmLabel, disabled, tone = 'danger', onAsk, onConfirm }: Props) {
  const className = tone === 'danger' ? 'danger' : undefined;
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <button type="button" className={className} disabled={disabled} onClick={() => setAsking(onAsk?.() ?? true)}>
        {label}
      </button>
    );
  }
  return (
    <div className="confirm" role="group" aria-label={label}>
      <p>{question}</p>
      <button
        type="button"
        className={className}
        disabled={disabled}
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </button>
      <button type="button" autoFocus disabled={disabled} onClick={() => setAsking(false)}>
        Cancel
      </button>
    </div>
  );
}
