import { useId, type InputHTMLAttributes } from 'react';

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Shown under the field and read out with it. */
  error?: string;
}

/** A labelled text box that can say what is wrong with it. */
export function Field({ label, value, onChange, error, ...input }: Props) {
  const errorId = useId();
  return (
    <div className="field">
      <label>
        {label}
        <input
          {...input}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
      </label>
      {error && (
        <p id={errorId} className="error field-error">
          {error}
        </p>
      )}
    </div>
  );
}
