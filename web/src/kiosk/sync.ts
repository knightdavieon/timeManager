import { ApiError, type Api } from '../api';
import { punchStore } from './punchStore';

/** Most punches the contract allows in one request. */
export const MAX_BATCH = 100;

/**
 * Sends every saved punch once, oldest first, or an empty request as a check-in.
 * A punch is deleted only when the server lists its id. Anything else keeps it for the next sync.
 * `heldId` names a punch still waiting for its In or Out answer. It is counted as remaining, but not sent.
 * Resolves with how many were sent.
 */
export async function sendSaved(api: Api, heldId: () => string | null = () => null): Promise<number> {
  const all = await punchStore.list();
  const held = heldId();
  const saved = all.filter((p) => p.id !== held);
  let remaining = all.length;
  let start = 0;
  do {
    const punches = saved.slice(start, start + MAX_BATCH);
    const answer = await api.syncPunches({
      sentAt: new Date().toISOString(),
      pendingCount: remaining - punches.length,
      punches,
    });
    // For example a Wi-Fi login page that answers every request.
    if (!Array.isArray(answer?.received)) throw new ApiError(0, 'NETWORK_ERROR', 'Unexpected answer.');
    const received = new Set(answer.received);
    const done = punches.filter((p) => received.has(p.id)).map((p) => p.id);
    if (done.length) await punchStore.remove(done);
    remaining -= done.length;
    start += MAX_BATCH;
  } while (start < saved.length);
  return all.length - remaining;
}
