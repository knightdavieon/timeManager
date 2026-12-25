import { useState } from 'react';
import type { PayrollDay } from '../../api';
import { ConfirmAction } from '../../components/ConfirmAction';
import { ErrorText } from '../../components/ErrorText';
import { formatPesos, parsePesos } from '../../money';
import { formatDay, formatMinutes } from '../../time';

interface Props {
  name: string;
  day: PayrollDay;
  disabled: boolean;
  /** Centavos. 0 pays the full day. */
  onDecide: (deduct: number) => void;
}

/** For a day still short after offset: pay it in full, or take off an amount. */
export function ShortDecision({ name, day, disabled, onDecide }: Props) {
  const [amount, setAmount] = useState('');
  const deduct = parsePesos(amount);
  const final = 'You may not be able to change this later.';

  return (
    <div className="short-decision" role="group" aria-label={`Short time for ${name} on ${formatDay(day.date)}`}>
      <span className="muted">
        Short {formatMinutes(day.shortMinutes)}, offset {formatMinutes(day.offsetMinutes)}. Choose:
      </span>
      <div className="toolbar">
        <ConfirmAction
          label="Pay full day"
          tone="normal"
          question={`Pay ${name} the full day for ${formatDay(day.date)}? ${final}`}
          confirmLabel="Yes, pay full day"
          disabled={disabled}
          onConfirm={() => onDecide(0)}
        />
      </div>
      <div className="toolbar">
        <label>
          Amount to deduct (₱)
          <input
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            disabled={disabled}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <ConfirmAction
          label="Deduct"
          question={`Deduct ${formatPesos(deduct ?? 0)} from the pay of ${name} for ${formatDay(day.date)}? ${final}`}
          confirmLabel="Yes, deduct"
          disabled={disabled || !deduct}
          onConfirm={() => deduct && onDecide(deduct)}
        />
      </div>
      {amount && !deduct && <ErrorText>Enter an amount above zero, such as 50 or 50.25.</ErrorText>}
    </div>
  );
}
