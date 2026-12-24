import type { Api, KioskStaff, PunchAction, PunchResult } from '../api';
import { isDeviceError, wasRejected } from './errors';
import { kioskCache } from './kioskCache';
import { encryptPin, newPunchId } from './pinCrypto';
import { punchStore } from './punchStore';

export type PunchOutcome =
  /** The server checked the PIN and answered. */
  | { kind: 'done'; result: PunchResult }
  /** On this tablet, not checked by anyone yet. */
  | { kind: 'saved'; punchedAt: string; deviceError?: unknown }
  /** Neither confirmed nor saved. */
  | { kind: 'lost'; punchedAt: string; deviceError?: unknown };

interface Link {
  /** The last contact with the server failed. */
  isOffline: () => boolean;
  /** Sends saved punches. Resolves with the error, if any. */
  sync: () => Promise<unknown>;
  /** The online try got no clear answer. */
  onUnclear: () => void;
}

const isResult = (r: PunchResult | undefined): r is PunchResult =>
  typeof r?.staffName === 'string' && (r.action === 'in' || r.action === 'out') && !Number.isNaN(Date.parse(r.at));

/** Storage that cannot be read holds nothing we could send, so it must not stop online punches. */
const savedCount = () => punchStore.count().catch(() => 0);

/**
 * Records one punch: online when possible, otherwise encrypted and saved on this tablet.
 * Throws only when the server clearly refused it, for example for a wrong PIN.
 */
export async function submitPunch(
  api: Api,
  link: Link,
  staff: KioskStaff,
  action: PunchAction,
  pin: string,
): Promise<PunchOutcome> {
  // The same id goes to the online try and any later sync, so the server can never count it twice.
  const id = newPunchId();
  const punchedAt = new Date().toISOString();

  async function save(): Promise<boolean> {
    try {
      const pinKey = kioskCache.pinKey.get();
      if (!pinKey) return false;
      const encryptedPin = await encryptPin(pinKey, pin);
      await punchStore.add({ id, staffId: staff.id, action, punchedAt, pinKeyId: pinKey.id, encryptedPin });
      return true;
    } catch {
      return false;
    }
  }

  // Do not make people wait for a timeout each time. The regular sync notices when the server is back.
  if (link.isOffline() && (await save())) return { kind: 'saved', punchedAt };

  let deviceError: unknown;
  // Saved punches go first, so a new one must wait behind any that could not be sent.
  if ((await savedCount()) > 0) {
    const err = await link.sync();
    if (isDeviceError(err)) deviceError = err;
  }
  if (!deviceError && (await savedCount()) === 0) {
    try {
      const result = await api.punch(staff.id, pin, id);
      if (isResult(result)) return { kind: 'done', result };
      link.onUnclear();
    } catch (err) {
      if (isDeviceError(err)) deviceError = err;
      else if (wasRejected(err)) throw err;
      else link.onUnclear();
    }
  }
  return { kind: (await save()) ? 'saved' : 'lost', punchedAt, deviceError };
}
