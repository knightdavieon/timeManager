import { ApiError } from './transport';
import type { PinKey, PunchIssue, PunchIssueReason, SavedPunch, SyncFlag, SyncInput, TimeEntry } from './types';

const HOUR_MS = 3_600_000;
const CLOCK_LIMIT_MS = 5 * 60_000;
const DEVICE_ID = 'd-counter';

interface Person {
  id: string;
  name: string;
  active: boolean;
  pin?: string;
}

/** An entry as the server creates it: not late, no flags. */
export function newEntry(id: string, userId: string, clockIn: string, clockOut: string | null = null): TimeEntry {
  return {
    id,
    userId,
    clockIn,
    clockOut,
    deviceId: DEVICE_ID,
    autoClosed: false,
    clockInReceivedAt: clockIn,
    clockOutReceivedAt: clockOut,
    flags: [],
    lateMinutes: null,
  };
}

const conflict = () => new ApiError(409, 'PUNCH_CONFLICT', 'Punch does not fit the existing entries.');

/** The saved-punch side of the mock. It leaves out replacing automatic clock-outs and working out lateness. */
export function createMockOffline(people: Person[], entries: TimeEntry[], issues: PunchIssue[]) {
  let keys: Promise<{ pinKey: PinKey; privateKey: CryptoKey }> | undefined;
  const received = new Set<string>();

  // Made on first use, so there is no private key in the source. A reload makes a new pair.
  const loadKeys = () =>
    (keys ??= (async () => {
      const pair = await crypto.subtle.generateKey(
        { name: 'RSA-OAEP', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
        false,
        ['encrypt', 'decrypt'],
      );
      const spki = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
      const publicKey = btoa(String.fromCharCode(...spki));
      return { pinKey: { id: `mock-key-${publicKey.slice(60, 68)}`, publicKey }, privateKey: pair.privateKey };
    })());

  async function pinProblem(p: SavedPunch, person: Person | undefined): Promise<PunchIssueReason | null> {
    const { pinKey, privateKey } = await loadKeys();
    if (p.pinKeyId !== pinKey.id) return 'UNKNOWN_KEY';
    try {
      const sealed = Uint8Array.from(atob(p.encryptedPin), (c) => c.charCodeAt(0));
      const pin = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, privateKey, sealed));
      if (pin !== person?.pin) return 'WRONG_PIN';
    } catch {
      return 'WRONG_PIN';
    }
    return null;
  }

  /** False when the punch does not fit. */
  function apply(p: Pick<PunchIssue, 'id' | 'staffId' | 'action' | 'punchedAt' | 'receivedAt' | 'flags'>): boolean {
    const own = entries.filter((e) => e.userId === p.staffId);
    const open = own.find((e) => !e.clockOut);
    if (p.action === 'in') {
      if (open || own.some((e) => e.clockOut && e.clockIn <= p.punchedAt && p.punchedAt < e.clockOut)) return false;
      entries.push({ ...newEntry(`e-${p.id}`, p.staffId, p.punchedAt), clockInReceivedAt: p.receivedAt, flags: p.flags });
      return true;
    }
    if (!open || p.punchedAt <= open.clockIn) return false;
    open.clockOut = p.punchedAt;
    open.clockOutReceivedAt = p.receivedAt;
    open.flags = [...new Set([...open.flags, ...p.flags])];
    return true;
  }

  return {
    pinKey: async () => (await loadKeys()).pinKey,
    /** An online punch was recorded under this id, so a later sync must not repeat it. */
    remember: (id: string) => received.add(id),

    async sync(body: SyncInput): Promise<{ received: string[] }> {
      if (!Array.isArray(body?.punches) || body.punches.length > 100) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Send 0 to 100 punches.');
      }
      const now = Date.now();
      const receivedAt = new Date(now).toISOString();
      const clockWrong = Math.abs(Date.parse(body.sentAt) - now) > CLOCK_LIMIT_MS;
      for (const p of body.punches) {
        if (received.has(p.id)) continue;
        received.add(p.id);
        const person = people.find((x) => x.id === p.staffId);
        const flags: SyncFlag[] = [];
        if (now - Date.parse(p.punchedAt) > HOUR_MS) flags.push('SYNC_GAP');
        if (clockWrong) flags.push('CLOCK_WRONG');
        const { id, staffId, action, punchedAt } = p;
        const punch = { id, staffId, action, punchedAt, receivedAt, flags };
        let reason = await pinProblem(p, person);
        if (!reason && !person?.active) reason = 'STAFF_INACTIVE';
        if (!reason && Date.parse(punchedAt) > now + CLOCK_LIMIT_MS) reason = 'FUTURE_TIME';
        if (!reason && !apply(punch)) reason = 'UNMATCHED';
        if (reason) {
          issues.push({
            ...punch,
            staffName: person?.name ?? 'Unknown',
            deviceId: DEVICE_ID,
            reason,
            status: 'open',
            decidedBy: null,
            decidedAt: null,
          });
        }
      }
      return { received: body.punches.map((p) => p.id) };
    },

    decide(id: string, decision: 'approve' | 'reject', ownerName: string): void {
      const issue = issues.find((x) => x.id === id);
      if (!issue) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
      if (issue.status !== 'open') throw new ApiError(409, 'ALREADY_DECIDED', 'Already decided.');
      if (decision === 'approve' && !apply(issue)) throw conflict();
      issue.status = decision === 'approve' ? 'approved' : 'rejected';
      issue.decidedBy = ownerName;
      issue.decidedAt = new Date().toISOString();
    },
  };
}
