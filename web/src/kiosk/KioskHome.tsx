import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type Api, type KioskStaff, type PunchAction, type PunchResult, type SavedAction, type WhoIsIn } from '../api';
import { Brand } from '../branding/Logo';
import { Icon } from '../components/Icon';
import { formatManilaDateTime } from '../time';
import { isDeviceError, kioskErrorMessage, wasRejected } from './errors';
import { KioskClock } from './KioskClock';
import { kioskCache, type CacheItem } from './kioskCache';
import { PIN_IDLE_MS, PinPad } from './PinPad';
import { punchStore } from './punchStore';
import { RequestFlow, type RequestKind, type RequestOutcome } from './RequestFlow';
import { submitPunch } from './submitPunch';
import { SyncStatus } from './SyncStatus';
import { useAppInstall, useStorageRefused } from './useAppInstall';
import { useSync } from './useSync';

/** How long the punch result stays up before the next person's turn. */
export const RESULT_MS = 8_000;
/** How long to wait for "in or out?" before leaving the punch for the owner to check. */
export const ASK_MS = 60_000;
/** Keeps the names and PIN key fresh, so they are ready when the connection drops. */
const REFRESH_MS = 10 * 60_000;

type Step =
  | { view: 'names' }
  /** Without a connection: asked before the PIN. */
  | { view: 'action'; staff: KioskStaff }
  | { view: 'pin'; staff: KioskStaff; action?: PunchAction }
  /** The online try failed: the punch is saved as "unknown", and the answer fills in the action. */
  | { view: 'ask'; staff: KioskStaff }
  | { view: 'result'; result: PunchResult; asked?: PunchAction }
  | { view: 'saved'; staff: KioskStaff; action: SavedAction; punchedAt: string }
  /** The server kept the punch for the owner. The person is not clocked in. */
  | { view: 'held'; staff: KioskStaff }
  /** Has its own steps and timers. */
  | { view: 'request'; kind: RequestKind };

interface Props {
  api: Api;
  /** `note` says what happened to a punch that was being made at that moment. */
  onDeviceRejected: (err: unknown, note?: string) => void;
}

const VERB: Record<PunchAction, string> = { in: 'Clock in', out: 'Clock out' };

const notSaved = (name: string, punchedAt: string) =>
  `The punch for ${name} was NOT saved, and the server did not confirm it. Write down the time, ${formatManilaDateTime(punchedAt)}, and tell the owner.`;

function ActionChoice({ disabled, onChoose }: { disabled?: boolean; onChoose: (action: PunchAction) => void }) {
  return (
    <div className="punch-choice">
      {(['in', 'out'] as const).map((action) => (
        <button key={action} type="button" className="primary" disabled={disabled} onClick={() => onChoose(action)}>
          {VERB[action]}
        </button>
      ))}
    </div>
  );
}

/** Loads a kiosk list, ignoring answers that arrive after a newer request. Starts with the last known one. */
function useKioskList<T>(load: () => Promise<T[]>, cache: CacheItem<T[]>, onDeviceError: (err: unknown) => void) {
  const [items, setItems] = useState<T[] | null>(cache.get);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++latest.current;
    setLoading(true);
    try {
      const next = await load();
      if (id !== latest.current) return;
      // For example a Wi-Fi login page that answers every request.
      if (!Array.isArray(next)) throw new ApiError(0, 'NETWORK_ERROR', 'Unexpected answer.');
      setItems(next);
      cache.set(next);
      setError(null);
    } catch (err) {
      if (id !== latest.current) return;
      if (isDeviceError(err)) onDeviceError(err);
      else setError(kioskErrorMessage(err));
    }
    setLoading(false);
  }, [load, cache, onDeviceError]);

  useEffect(() => {
    void refresh();
    return () => {
      latest.current++;
    };
  }, [refresh]);

  return { items, error, loading, refresh };
}

export function KioskHome({ api, onDeviceRejected }: Props) {
  /** From Enter until the punch is confirmed, saved, refused or reported as not saved. */
  const inFlight = useRef(false);
  /** The punch waiting for "in or out?". Taken once, so a double tap cannot answer twice. */
  const held = useRef<{ id: string; punchedAt: string } | null>(null);
  const mounted = useRef(true);
  /** The device was refused while a punch was being made. Dealt with once that punch is safe. */
  const refused = useRef<unknown>(null);

  /** Only the first refusal counts. Others can still arrive before the pairing screen replaces this one. */
  const rejected = useRef(false);
  const rejectDevice = useCallback(
    (err: unknown, note?: string) => {
      if (rejected.current || !mounted.current) return;
      rejected.current = true;
      onDeviceRejected(err, note);
    },
    [onDeviceRejected],
  );

  const onDeviceError = useCallback(
    (err: unknown) => {
      if (!isDeviceError(err) || !mounted.current) return;
      if (inFlight.current) refused.current = err;
      else rejectDevice(err);
    },
    [rejectDevice],
  );

  const staff = useKioskList(api.kioskStaff, kioskCache.staff, onDeviceError);
  const whoIsIn = useKioskList<WhoIsIn>(api.whoIsIn, kioskCache.whoIsIn, onDeviceError);
  const link = useSync(api, onDeviceError, whoIsIn.refresh);
  const [canSave, setCanSave] = useState(() => kioskCache.pinKey.get() !== null);
  const [step, setStep] = useState<Step>({ view: 'names' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const storageRefused = useStorageRefused();
  // A message on the names screen counts as in use, so an update cannot wipe it.
  useAppInstall(step.view === 'names' && !busy && !error);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refreshPinKey = useCallback(async () => {
    try {
      const pinKey = (await api.kioskConfig())?.pinKey;
      if (!mounted.current || !pinKey?.id || !pinKey.publicKey) return;
      kioskCache.pinKey.set(pinKey);
      setCanSave(true);
    } catch (err) {
      // The last known key stays in use.
      onDeviceError(err);
    }
  }, [api, onDeviceError]);

  useEffect(() => {
    void refreshPinKey();
  }, [refreshPinKey]);

  const { offline } = link;
  const refreshStaff = staff.refresh;
  const refreshWhoIsIn = whoIsIn.refresh;
  const wasOffline = useRef(false);
  useEffect(() => {
    const refreshAll = () => {
      void refreshStaff();
      void refreshWhoIsIn();
      void refreshPinKey();
    };
    if (wasOffline.current && !offline) refreshAll();
    wasOffline.current = offline;
    const timer = setInterval(refreshAll, REFRESH_MS);
    return () => clearInterval(timer);
  }, [offline, refreshStaff, refreshWhoIsIn, refreshPinKey]);

  const showNames = useCallback(() => {
    setError(null);
    setStep({ view: 'names' });
  }, []);

  useEffect(() => {
    if (step.view === 'names' || step.view === 'pin' || step.view === 'request') return;
    const timer =
      step.view === 'ask'
        ? setTimeout(() => void answer(step.staff, null), ASK_MS)
        : setTimeout(showNames, step.view === 'action' ? PIN_IDLE_MS : RESULT_MS);
    return () => clearTimeout(timer);
    // `answer` is left out on purpose: it only uses refs and stable functions, and must not restart the timer.
  }, [step, showNames]);

  // The server is back before the PIN was typed, so there is nothing to ask.
  useEffect(() => {
    if (!offline) setStep((s) => (s.view === 'action' ? { view: 'pin', staff: s.staff } : s));
  }, [offline]);

  /** The punch is dealt with. Only now act on a refused device, so it cannot interrupt one. */
  function release(note?: string) {
    inFlight.current = false;
    setBusy(false);
    if (refused.current) rejectDevice(refused.current, note);
  }

  /** Shows a punch as saved, or says plainly that it was not. Returns the same for the pairing screen. */
  async function showKept(person: KioskStaff, punchedAt: string, savedAs: SavedAction | null): Promise<string> {
    // First, so the result never appears next to an old count.
    await link.recount();
    if (savedAs) {
      setStep({ view: 'saved', staff: person, action: savedAs, punchedAt });
      if (savedAs === 'unknown') {
        return `The punch for ${person.name} is saved without In or Out. The owner can check it after this tablet is paired again.`;
      }
      return `The punch for ${person.name} is saved and will be checked after this tablet is paired again.`;
    }
    const note = notSaved(person.name, punchedAt);
    setStep({ view: 'names' });
    setError(note);
    void whoIsIn.refresh();
    return note;
  }

  async function punch(person: KioskStaff, pin: string, action?: PunchAction) {
    // An online punch toggles in/out, so a double tap must never send two.
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    let note: string | undefined;
    try {
      const outcome = await submitPunch(api, link, person, pin, action);
      if (outcome.kind === 'done') {
        setStep({ view: 'result', result: outcome.result, asked: action });
        void whoIsIn.refresh();
      } else {
        refused.current ??= outcome.deviceError ?? null;
        if (outcome.kind === 'ask') {
          held.current = outcome;
          setStep({ view: 'ask', staff: person });
          void link.recount();
          setBusy(false);
          return; // Still in flight until `answer`.
        }
        note = await showKept(person, outcome.punchedAt, outcome.kind === 'saved' ? action! : null);
      }
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      if (code === 'PUNCH_HELD') {
        // Recorded, so leave the PIN pad: another try would be a new punch.
        setStep({ view: 'held', staff: person });
      } else {
        setError(kioskErrorMessage(err));
        if (code === 'STAFF_INACTIVE' || code === 'SIGNATURE_REQUIRED') setStep({ view: 'names' });
        if (code === 'STAFF_INACTIVE') void staff.refresh();
      }
    }
    release(note);
  }

  /** Fills in the action of the held punch. Null when nobody answered: it stays saved as "unknown". */
  async function answer(person: KioskStaff, action: PunchAction | null) {
    const asked = held.current;
    if (!asked) return;
    held.current = null;
    setBusy(true);
    const known = action !== null && (await punchStore.setAction(asked.id, action).catch(() => false));
    link.hold(null);
    release(await showKept(person, asked.punchedAt, known ? action : 'unknown'));
  }

  /**
   * Sends a correction or leave request once. Never kept on the tablet: it needs the server.
   * Like a punch, it holds back a refused device until the outcome is known.
   */
  async function sendRequest(person: KioskStaff, send: () => Promise<{ id: string }>): Promise<RequestOutcome> {
    if (link.isOffline()) return { kind: 'refused', error: new ApiError(0, 'NETWORK_ERROR', 'Offline.') };
    inFlight.current = true;
    let note = `The request for ${person.name} was NOT sent. Send it again after this tablet is paired.`;
    let outcome: RequestOutcome;
    try {
      const filed = await send();
      if (filed?.id == null) throw new ApiError(0, 'NETWORK_ERROR', 'Unexpected answer.');
      note = `The request for ${person.name} was sent to the owner.`;
      outcome = { kind: 'sent' };
    } catch (err) {
      if (wasRejected(err)) {
        if (isDeviceError(err)) refused.current = err;
        if (err instanceof ApiError && err.code === 'STAFF_INACTIVE') void staff.refresh();
        outcome = { kind: 'refused', error: err };
      } else {
        // An error reported by our own server says nothing about the connection.
        if (err instanceof ApiError && (err.code === 'NETWORK_ERROR' || err.code === 'HTTP_ERROR')) link.onUnclear();
        note = `The request for ${person.name} was not confirmed. Ask the owner if they received it.`;
        outcome = { kind: 'unclear' };
      }
    }
    release(note);
    return outcome;
  }

  /** When the list says this person is in. Unknown if two people share the name, as the list has names only. */
  function inSince(person: KioskStaff): string | undefined {
    if (staff.items?.filter((s) => s.name === person.name).length !== 1) return undefined;
    return whoIsIn.items?.find((w) => w.name === person.name)?.since;
  }

  return (
    <div className="kiosk">
      <div className="board">
        <header className="kiosk-brand">
          <Brand />
          <KioskClock />
        </header>
        <SyncStatus link={link} canSave={canSave} storageRefused={storageRefused} />
      </div>
      <div className="kiosk-step">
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
            {offline && staff.items && <p className="muted">These names may be out of date.</p>}
            {staff.error && !(offline && staff.items) && (
              <p role="alert" className="error">
                {staff.error}
                {staff.items && ' These names may be out of date.'}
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
                    setStep({ view: offline ? 'action' : 'pin', staff: s });
                  }}
                >
                  {s.name}
                </button>
              ))}
            </div>
            <div className="request-links">
              {(
                [
                  ['correction', 'Fix my hours'],
                  ['leave', 'Ask for leave'],
                ] as const
              ).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  disabled={offline || !staff.items?.length}
                  onClick={() => {
                    setError(null);
                    setStep({ view: 'request', kind });
                  }}
                >
                  {label}
                </button>
              ))}
              {offline && <p className="muted">Fixing hours and asking for leave need an internet connection.</p>}
            </div>
          </section>
        )}

        {step.view === 'request' && (
          <RequestFlow
            api={api}
            kind={step.kind}
            staff={staff.items ?? []}
            offline={offline}
            send={sendRequest}
            onClose={showNames}
          />
        )}

        {step.view === 'action' && (
          <section className="card pin-card">
            <h1>Hi, {step.staff.name}</h1>
            <p className="muted">
              {inSince(step.staff)
                ? `The list shows you clocked in since ${formatManilaDateTime(inSince(step.staff)!)}.`
                : 'Are you starting or finishing work?'}
            </p>
            <ActionChoice onChoose={(action) => setStep({ view: 'pin', staff: step.staff, action })} />
            <button type="button" onClick={showNames}>
              Back to names
            </button>
          </section>
        )}

        {step.view === 'pin' && (
          <PinPad
            staffName={step.staff.name}
            prompt={`Enter your PIN to ${step.action ? VERB[step.action].toLowerCase() : 'clock in or out'}.`}
            busy={busy}
            error={error}
            onSubmit={(pin) => void punch(step.staff, pin, step.action)}
            onCancel={showNames}
          />
        )}

        {step.view === 'ask' && (
          <section className="card pin-card">
            <h1>{step.staff.name}, were you clocking in or out?</h1>
            <p className="notice" role="alert">
              The server did not confirm your punch, so it is saved on this tablet. Tap one to finish it. Without an
              answer, the owner will have to check it.
            </p>
            <ActionChoice disabled={busy} onChoose={(action) => void answer(step.staff, action)} />
          </section>
        )}

        {step.view === 'result' && (
          <section className={`card punch-result punch-${step.result.action}`}>
            <span className="mark">
              <Icon name="check" size={48} />
            </span>
            <div role="status">
              <h1>{step.result.staffName}</h1>
              <p className="punch-action">{step.result.action === 'in' ? 'Clocked in' : 'Clocked out'}</p>
              <p>{formatManilaDateTime(step.result.at)} (Manila)</p>
              {step.asked && step.result.action !== step.asked && (
                <p className="notice">
                  You tapped {VERB[step.asked]}, but you were {step.asked === 'in' ? 'already' : 'not'} clocked in, so
                  this was recorded as a clock {step.result.action}. If that is wrong, tell the owner.
                </p>
              )}
            </div>
            <button type="button" className="primary" onClick={showNames}>
              Done
            </button>
          </section>
        )}

        {step.view === 'held' && (
          <section className="card punch-result punch-saved">
            <span className="mark">
              <Icon name="clock" size={48} />
            </span>
            <div role="status">
              <h1>{step.staff.name}</h1>
              <p className="punch-action">Saved for an owner to review. You are not clocked in.</p>
              <p className="notice">
                An earlier punch of yours is also waiting for the owner. Next time you start work, clock in as usual.
              </p>
            </div>
            <button type="button" className="primary" onClick={showNames}>
              Done
            </button>
          </section>
        )}

        {step.view === 'saved' && (
          <section className="card punch-result punch-saved">
            <span className="mark">
              <Icon name="clock" size={48} />
            </span>
            <div role="status">
              <h1>{step.staff.name}</h1>
              <p className="punch-action">
                {step.action === 'unknown'
                  ? 'Punch saved for the owner to check'
                  : `${VERB[step.action]} saved on this tablet`}
              </p>
              <p>{formatManilaDateTime(step.punchedAt)} (Manila, by this tablet’s clock)</p>
              <p className="notice">
                {step.action === 'unknown'
                  ? 'In or Out was not recorded. Tell the owner which one it was. You do not need to punch again.'
                  : 'Not checked yet. Your PIN and this punch will be checked when the tablet reaches the server. You do not need to punch again.'}
              </p>
            </div>
            <button type="button" className="primary" onClick={showNames}>
              Done
            </button>
          </section>
        )}
      </div>

      <section className="board who-board" aria-labelledby="who-is-in">
        <div className="section-head">
          <h2 id="who-is-in">Who is in</h2>
          <button type="button" disabled={whoIsIn.loading} onClick={() => void whoIsIn.refresh()}>
            {whoIsIn.loading ? 'Loading…' : 'Refresh list'}
          </button>
        </div>
        {offline && whoIsIn.items && <p className="muted">This list may be out of date.</p>}
        {whoIsIn.error && !(offline && whoIsIn.items) && (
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
        {!!link.pending && <p className="muted">Punches still waiting to be sent are not in this list.</p>}
        <p className="muted">Times are in Manila time.</p>
      </section>
    </div>
  );
}
