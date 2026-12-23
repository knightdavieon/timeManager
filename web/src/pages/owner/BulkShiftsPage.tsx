import { useState, type FormEvent } from 'react';
import type { BulkResult } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ErrorText } from '../../components/ErrorText';
import { errorMessage } from '../../errorMessage';
import { useAction, useLoad } from '../../hooks';
import { wasRejected } from '../../kiosk/errors';
import { addDays, formatDay, weekStart } from '../../time';
import { BulkResultView, countShifts } from './BulkResultView';
import {
  buildRequest,
  EVERYONE,
  initialValues,
  staffChoices,
  type BulkFormValues,
  type BulkMode,
  type BulkSend,
} from './bulkRequest';

const MODES: { mode: BulkMode; label: string; verb: string }[] = [
  { mode: 'add', label: 'Add shifts', verb: 'add' },
  { mode: 'copy', label: 'Copy a week', verb: 'add' },
  { mode: 'change', label: 'Change times', verb: 'change' },
  { mode: 'delete', label: 'Delete shifts', verb: 'delete' },
];

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function saveErrorMessage(err: unknown): string {
  if (wasRejected(err)) return `Nothing was saved. ${errorMessage(err)}`;
  // No clear answer: the change may have gone through.
  return 'We could not confirm whether this was saved. Check the Shifts page, then preview again before retrying.';
}

function WeekInput({ label, value, onChange }: { label: string; value: string; onChange: (day: string) => void }) {
  const monday = value && weekStart(value);
  return (
    <div className="week-input">
      <label>
        {label}
        <input type="date" value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
      <span className="muted">
        {monday ? `Week of ${formatDay(monday)} – ${formatDay(addDays(monday, 6))}` : 'Pick any day in the week'}
      </span>
    </div>
  );
}

export function BulkShiftsPage() {
  const { api } = useAuth();
  const staff = useLoad(api.listStaff);
  const [values, setValues] = useState<BulkFormValues>(initialValues);
  const [outcome, setOutcome] = useState<{ result: BulkResult; send: BulkSend } | null>(null);
  const previewing = useAction();
  const saving = useAction(saveErrorMessage);

  const { mode } = values;
  const current = MODES.find((m) => m.mode === mode)!;
  const busy = previewing.busy || saving.busy;
  const nameOf = (id: string) => staff.data?.find((s) => s.id === id)?.name ?? 'Unknown staff member';

  /** Every change to the form goes through here, so a preview never outlives the form it came from. */
  function update(patch: Partial<BulkFormValues>) {
    setValues((v) => ({ ...v, ...patch }));
    setOutcome(null);
    previewing.setError(null);
    saving.setError(null);
  }

  function preview(e: FormEvent) {
    e.preventDefault();
    setOutcome(null);
    saving.setError(null);
    const request = buildRequest(values);
    if ('problem' in request) {
      previewing.setError(request.problem);
      return;
    }
    const { send } = request;
    void previewing.run(async () => setOutcome({ result: await send(api, true), send }));
  }

  async function confirm(send: BulkSend) {
    const saved = await saving.run(async () => setOutcome({ result: await send(api, false), send }));
    // The preview may be out of date, so a new one is needed before trying again.
    if (!saved) setOutcome(null);
  }

  const dateFields = (
    <>
      <label>
        First date (Manila)
        <input type="date" value={values.fromDate} onChange={(e) => update({ fromDate: e.target.value })} />
      </label>
      <label>
        Last date (Manila, included)
        <input type="date" value={values.toDate} onChange={(e) => update({ toDate: e.target.value })} />
      </label>
    </>
  );
  const overnight = values.startTime && values.endTime && values.endTime < values.startTime;

  return (
    <>
      <h1>Bulk shifts</h1>
      <div className="toolbar" role="group" aria-label="What to do">
        {MODES.map((m) => (
          <button
            key={m.mode}
            type="button"
            className={m.mode === mode ? 'primary' : undefined}
            aria-pressed={m.mode === mode}
            disabled={busy}
            // The staff choices differ per action, so choose again.
            onClick={() => m.mode !== mode && update({ mode: m.mode, staffId: '' })}
          >
            {m.label}
          </button>
        ))}
      </div>

      <ErrorText>{staff.error}</ErrorText>
      {staff.error && (
        <button type="button" onClick={() => void staff.reload()}>
          Try again
        </button>
      )}
      {staff.loading && !staff.data && <p className="muted">Loading staff…</p>}

      {staff.data && (
        <form className="card" aria-label={current.label} onSubmit={preview} noValidate>
          <h2>{current.label}</h2>
          <p className="notice">
            Only shifts that start today or later (Manila date) are affected. Earlier shifts are left alone.
            {(mode === 'change' || mode === 'delete') && (
              <strong> This includes today’s shifts that have already started.</strong>
            )}
          </p>
          <fieldset className="plain" disabled={busy}>
            <div className="fields">
              <label>
                Staff member
                <select value={values.staffId} onChange={(e) => update({ staffId: e.target.value })}>
                  <option value="">Choose…</option>
                  {mode === 'copy' && <option value={EVERYONE}>Everyone</option>}
                  {staffChoices(mode, staff.data).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.active ? '' : ' (inactive)'}
                    </option>
                  ))}
                </select>
              </label>
              {mode === 'copy' ? (
                <>
                  <WeekInput label="Week to copy" value={values.sourceDay} onChange={(sourceDay) => update({ sourceDay })} />
                  <WeekInput
                    label="First week to fill"
                    value={values.firstTargetDay}
                    onChange={(firstTargetDay) => update({ firstTargetDay })}
                  />
                  <WeekInput
                    label="Last week to fill"
                    value={values.lastTargetDay}
                    onChange={(lastTargetDay) => update({ lastTargetDay })}
                  />
                </>
              ) : (
                dateFields
              )}
              {(mode === 'add' || mode === 'change') && (
                <>
                  <label>
                    {mode === 'change' ? 'New start time' : 'Start time'}
                    <input type="time" value={values.startTime} onChange={(e) => update({ startTime: e.target.value })} />
                  </label>
                  <label>
                    {mode === 'change' ? 'New end time' : 'End time'}
                    <input type="time" value={values.endTime} onChange={(e) => update({ endTime: e.target.value })} />
                  </label>
                </>
              )}
              {mode === 'add' && (
                <label>
                  Note (optional)
                  <input value={values.note} onChange={(e) => update({ note: e.target.value })} />
                </label>
              )}
            </div>
            {mode === 'add' && (
              <fieldset className="weekdays">
                <legend>Weekdays</legend>
                {WEEKDAYS.map((name, i) => (
                  <label key={name}>
                    <input
                      type="checkbox"
                      checked={values.weekdays.includes(i + 1)}
                      onChange={(e) =>
                        update({
                          weekdays: e.target.checked
                            ? [...values.weekdays, i + 1].sort()
                            : values.weekdays.filter((d) => d !== i + 1),
                        })
                      }
                    />
                    {name}
                  </label>
                ))}
              </fieldset>
            )}
            {(mode === 'add' || mode === 'change') && overnight && (
              <p className="muted">
                {values.endTime === '00:00' ? 'Each shift ends at midnight.' : 'Each shift continues into the next day.'}
              </p>
            )}
            {mode === 'copy' && (
              <p className="muted">Times and notes are copied to the same weekdays. Shifts already there are kept.</p>
            )}
          </fieldset>
          <ErrorText>{previewing.error ?? saving.error}</ErrorText>
          <button type="submit" className="primary" disabled={busy}>
            {previewing.busy ? 'Loading preview…' : 'Preview'}
          </button>
        </form>
      )}

      {outcome && (
        <BulkResultView mode={mode} result={outcome.result} nameOf={nameOf}>
          {outcome.result.preview && outcome.result.shifts.length > 0 && (
            <div className="toolbar">
              <button
                type="button"
                className={mode === 'delete' ? 'danger' : 'primary'}
                disabled={busy}
                onClick={() => void confirm(outcome.send)}
              >
                {saving.busy ? 'Saving…' : `Yes, ${current.verb} ${countShifts(outcome.result.shifts.length)}`}
              </button>
              <button type="button" disabled={busy} onClick={() => setOutcome(null)}>
                Cancel
              </button>
            </div>
          )}
        </BulkResultView>
      )}
    </>
  );
}
