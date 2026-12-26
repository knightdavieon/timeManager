import { useState } from 'react';
import type { PayrollDay } from '../../api';
import { ConfirmAction } from '../../components/ConfirmAction';
import { ErrorText } from '../../components/ErrorText';
import { formatPesos, parsePesos } from '../../money';
import { formatDay, formatMinutes } from '../../time';

interface Props {
  name: string;
  day: PayrollDay;
  /** An amount was already chosen. A new one replaces it. */
  decided: boolean;
  disabled: boolean;
  /** Centavos. 0 pays nothing. */
  onDecide: (pay: number) => void;
}

/** For a few hours of work on a day without a shift: the owner types what to pay. */
export function RestDayDecision({ name, day, decided, disabled, onDecide }: Props) {
  const [amount, setAmount] = useState('');
  const pay = parsePesos(amount);
  const action = decided ? 'Change pay' : 'Set pay';

  const form = (
    <>
      <span className="muted">
        Worked {formatMinutes(day.workedMinutes)} on a rest day. Enter from ₱0 up to the full daily rate, plus any rest
        day or holiday extra. Night pay is added on top.
      </span>
      <div className="toolbar">
        <label>
          Amount to pay (₱)
          <input
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            disabled={disabled}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <ConfirmAction
          label={action}
          tone="normal"
          question={`Pay ${name} ${formatPesos(pay ?? 0)} for work on ${formatDay(day.date)}, a rest day? You can change this later.`}
          confirmLabel={`Yes, ${action.toLowerCase()}`}
          disabled={disabled || pay === null}
          onConfirm={() => pay !== null && onDecide(pay)}
        />
      </div>
      {amount && pay === null && <ErrorText>Enter an amount, such as 0, 250 or 250.50.</ErrorText>}
    </>
  );

  return (
    <div className="pay-decision" role="group" aria-label={`Rest day pay for ${name} on ${formatDay(day.date)}`}>
      {decided ? (
        <details>
          <summary>Change the rest day amount</summary>
          {form}
        </details>
      ) : (
        form
      )}
    </div>
  );
}
