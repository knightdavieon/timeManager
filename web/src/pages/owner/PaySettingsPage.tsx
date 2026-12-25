import { useState } from 'react';
import type { PaySettings } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ConfirmAction } from '../../components/ConfirmAction';
import { ErrorText } from '../../components/ErrorText';
import { useAction, useLoad } from '../../hooks';
import { parsePesos, pesosInput } from '../../money';
import { DailyRates } from './DailyRates';
import { Holidays } from './Holidays';

type Kind = 'day' | 'minutes' | 'step' | 'time' | 'pesos' | 'percent';

interface Field {
  key: keyof PaySettings;
  label: string;
  kind: Kind;
}

const FIELDS: Field[] = [
  { key: 'cutoffDay', label: 'Last day of the first cutoff (1 to 27)', kind: 'day' },
  { key: 'overtimeMinimum', label: 'Shortest overtime that counts (minutes)', kind: 'minutes' },
  { key: 'roundingStep', label: 'Round short time and overtime down to steps of (minutes)', kind: 'step' },
  { key: 'overtimePay', label: 'Overtime pay, once per day (₱)', kind: 'pesos' },
  { key: 'nightStart', label: 'Night hours start (Manila time)', kind: 'time' },
  { key: 'nightEnd', label: 'Night hours end (Manila time)', kind: 'time' },
  { key: 'nightPayPerHour', label: 'Night pay per hour (₱)', kind: 'pesos' },
  { key: 'restDayPercent', label: 'Work on a rest day, extra (%)', kind: 'percent' },
  { key: 'regularHolidayWorkedPercent', label: 'Work on a regular holiday, extra (%)', kind: 'percent' },
  { key: 'regularHolidayOffPercent', label: 'Regular holiday not worked (%)', kind: 'percent' },
  { key: 'specialHolidayWorkedPercent', label: 'Work on a special holiday, extra (%)', kind: 'percent' },
];

const PROBLEMS: Record<Kind, string> = {
  // Later days would leave some months with only one cutoff.
  day: 'enter a day from 1 to 27',
  minutes: 'enter whole minutes, 0 or more',
  step: 'enter whole minutes, 1 or more',
  time: 'choose a time',
  pesos: 'enter an amount such as 50 or 50.25',
  percent: 'enter a whole number, 0 or more',
};

type Text = Record<keyof PaySettings, string>;

const toText = (settings: PaySettings) =>
  Object.fromEntries(
    FIELDS.map(({ key, kind }) => [key, kind === 'pesos' ? pesosInput(Number(settings[key])) : String(settings[key])]),
  ) as Text;

function parseField(kind: Kind, text: string): string | number | null {
  if (kind === 'time') return text || null;
  if (kind === 'pesos') return parsePesos(text);
  if (!/^\d{1,4}$/.test(text.trim())) return null;
  const n = Number(text);
  if (kind === 'day' && (n < 1 || n > 27)) return null;
  return kind === 'step' && n < 1 ? null : n;
}

/** Only the fields in the contract are sent, whatever else the server returned. */
function parseSettings(text: Text): { settings: PaySettings } | { problem: string } {
  const values: Record<string, string | number> = {};
  for (const { key, label, kind } of FIELDS) {
    const value = parseField(kind, text[key]);
    if (value === null) return { problem: `${label}: ${PROBLEMS[kind]}.` };
    values[key] = value;
  }
  return { settings: values as unknown as PaySettings };
}

function PaySettingsForm({ saved }: { saved: PaySettings }) {
  const { api } = useAuth();
  const [text, setText] = useState(() => toText(saved));
  const [done, setDone] = useState(false);
  const { busy, error, setError, run } = useAction();

  function save() {
    setDone(false);
    const parsed = parseSettings(text);
    if ('problem' in parsed) {
      setError(parsed.problem);
      return;
    }
    void run(async () => {
      setText(toText(await api.savePaySettings(parsed.settings)));
      setDone(true);
    });
  }

  return (
    // Enter must not skip the confirmation, so the form itself never submits.
    <form className="card" aria-label="Pay rules" onSubmit={(e) => e.preventDefault()} noValidate>
      <h2>Pay rules</h2>
      <p className="muted">
        The second cutoff runs from the next day to the end of the month. Extra percents are added on top of the daily
        rate.
      </p>
      <div className="fields">
        {FIELDS.map(({ key, label, kind }) => (
          <label key={key}>
            {label}
            <input
              type={kind === 'time' ? 'time' : 'text'}
              inputMode={kind === 'time' ? undefined : kind === 'pesos' ? 'decimal' : 'numeric'}
              autoComplete="off"
              value={text[key]}
              disabled={busy}
              onChange={(e) => {
                setDone(false);
                setText({ ...text, [key]: e.target.value });
              }}
            />
          </label>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>
      {done && <p role="status">Pay rules saved.</p>}
      <ConfirmAction
        label="Save pay rules"
        tone="normal"
        question="Save these pay rules for everyone? Reports for earlier cutoffs may change too, so download those first if you need them as they are."
        confirmLabel="Yes, save"
        disabled={busy}
        onConfirm={save}
      />
    </form>
  );
}

export function PaySettingsPage() {
  const { api } = useAuth();
  const settings = useLoad(api.getPaySettings);

  return (
    <>
      <h1>Pay settings</h1>
      {settings.error && (
        <section className="card">
          <ErrorText>{settings.error}</ErrorText>
          <button type="button" onClick={() => void settings.reload()}>
            Try again
          </button>
        </section>
      )}
      {settings.loading && !settings.data && <p className="muted">Loading pay rules…</p>}
      {settings.data && <PaySettingsForm saved={settings.data} />}
      <DailyRates />
      <Holidays />
    </>
  );
}
