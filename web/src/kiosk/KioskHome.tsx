import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type Api, type KioskStaff, type PunchResult, type WhoIsIn } from '../api';
import { Brand } from '../branding/Logo';
import { formatManilaDateTime } from '../time';
import { isDeviceError, kioskErrorMessage, wasRejected } from './errors';
import { PinPad } from './PinPad';

/** How long the punch result stays up before the next person's turn. */
export const RESULT_MS = 8_000;

type Step = { view: 'names' } | { view: 'pin'; staff: KioskStaff } | { view: 'result'; result: PunchResult };

interface Props {
  api: Api;
  onDeviceRejected: (err: unknown) => void;
}

/** Loads a kiosk list, ignoring answers that arrive after a newer request. */
function useKioskList<T>(load: () => Promise<T[]>, onDeviceRejected: (err: unknown) => void) {
  const [items, setItems] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++latest.current;
    setLoading(true);
    try {
      const next = await load();
      if (id !== latest.current) return;
      setItems(next);
      setError(null);
    } catch (err) {
      if (id !== latest.current) return;
      if (isDeviceError(err)) onDeviceRejected(err);
      else setError(kioskErrorMessage(err));
    }
    setLoading(false);
  }, [load, onDeviceRejected]);

  useEffect(() => {
    void refresh();
    return () => {
      latest.current++;
    };
  }, [refresh]);

  return { items, error, loading, refresh };
}

export function KioskHome({ api, onDeviceRejected }: Props) {
  const staff = useKioskList(api.kioskStaff, onDeviceRejected);
  const whoIsIn = useKioskList<WhoIsIn>(api.whoIsIn, onDeviceRejected);
  const [step, setStep] = useState<Step>({ view: 'names' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const showNames = useCallback(() => {
    setError(null);
    setStep({ view: 'names' });
  }, []);

  useEffect(() => {
    if (step.view !== 'result') return;
    const timer = setTimeout(showNames, RESULT_MS);
    return () => clearTimeout(timer);
  }, [step, showNames]);

  async function punch(person: KioskStaff, pin: string) {
    // A punch toggles in/out, so a double tap must never send two.
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await api.punch(person.id, pin);
      setStep({ view: 'result', result });
      void whoIsIn.refresh();
    } catch (err) {
      if (isDeviceError(err)) {
        onDeviceRejected(err);
      } else if (!wasRejected(err)) {
        // No clear answer: the punch may have been saved, and repeating it would undo it.
        setStep({ view: 'names' });
        setError(
          `We could not confirm the punch for ${person.name}. Refresh the “Who is in” list and check it before trying again.`,
        );
        void whoIsIn.refresh();
      } else {
        setError(kioskErrorMessage(err));
        if (err instanceof ApiError && err.code === 'STAFF_INACTIVE') {
          setStep({ view: 'names' });
          void staff.refresh();
        }
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="kiosk">
      <header className="kiosk-brand">
        <Brand />
      </header>
      <div>
        {step.view === 'names' && (
          <section className="card">
            <div className="section-head">
              <h1>Who are you?</h1>
              <button type="button" disabled={staff.loading} onClick={() => void staff.refresh()}>
                {staff.loading ? 'Loading…' : 'Refresh names'}
              </button>
            </div>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            {staff.error && (
              <p role="alert" className="error">
                {staff.error}
              </p>
            )}
            {!staff.items && staff.loading && <p className="muted">Loading names…</p>}
            {staff.items?.length === 0 && <p className="muted">No active staff yet. Ask the owner to add staff.</p>}
            <div className="name-grid">
              {staff.items?.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep({ view: 'pin', staff: s });
                  }}
                >
                  {s.name}
                </button>
              ))}
            </div>
          </section>
        )}

        {step.view === 'pin' && (
          <PinPad
            staffName={step.staff.name}
            busy={busy}
            error={error}
            onSubmit={(pin) => void punch(step.staff, pin)}
            onCancel={showNames}
          />
        )}

        {step.view === 'result' && (
          <section className={`card punch-result punch-${step.result.action}`}>
            <div role="status">
              <h1>{step.result.staffName}</h1>
              <p className="punch-action">{step.result.action === 'in' ? 'Clocked in' : 'Clocked out'}</p>
              <p>{formatManilaDateTime(step.result.at)} (Manila)</p>
            </div>
            <button type="button" className="primary" onClick={showNames}>
              Done
            </button>
          </section>
        )}
      </div>

      <section className="card" aria-labelledby="who-is-in">
        <div className="section-head">
          <h2 id="who-is-in">Who is in</h2>
          <button type="button" disabled={whoIsIn.loading} onClick={() => void whoIsIn.refresh()}>
            {whoIsIn.loading ? 'Loading…' : 'Refresh list'}
          </button>
        </div>
        {whoIsIn.error && (
          <p role="alert" className="error">
            {whoIsIn.error}
            {whoIsIn.items && ' This list may be out of date.'}
          </p>
        )}
        {whoIsIn.items?.length === 0 && <p className="muted">Nobody is clocked in.</p>}
        <ul className="who-list">
          {whoIsIn.items?.map((w) => (
            <li key={`${w.name}|${w.since}`}>
              <strong>{w.name}</strong>
              <span className="muted">since {formatManilaDateTime(w.since)}</span>
            </li>
          ))}
        </ul>
        <p className="muted">Times are in Manila time.</p>
      </section>
    </div>
  );
}
