import { ApiError } from './transport';
import type { PinKey, PunchAction, PunchIssue, PunchIssueReason, SavedPunch, SyncFlag, SyncInput, TimeEntry } from './types';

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

type Punch = Pick<PunchIssue, 'id' | 'staffId' | 'action' | 'punchedAt' | 'receivedAt' | 'flags'>;

const conflict = () => new ApiError(409, 'PUNCH_CONFLICT', 'Punch does not fit the existing entries.');

/** The signing rule, as far as saved punches need it. */
interface Signing {
  mustSign: (staffId: string, at: string) => boolean;
  holdsNext: (staffId: string, at: string) => boolean;
}

/** The saved-punch side of the mock. It leaves out replacing automatic clock-outs and working out lateness. */
export function createMockOffline(
  people: Person[],
  entries: TimeEntry[],
  issues: PunchIssue[],
  signing: Signing = { mustSign: () => false, holdsNext: () => false },
) {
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

  /** The first of this person's entries starting at or after an "in". Such an "in" needs its "out" as well. */
  const entryAfter = (p: Punch) =>
    entries
      .filter((e) => e.userId === p.staffId && e.clockIn >= p.punchedAt)
      .sort((a, b) => a.clockIn.localeCompare(b.clockIn))[0];

  /** Applies a punch, and `out` with it when given. Returns why it does not fit, having changed nothing, or null. */
  function apply(p: Punch, out?: Punch): 'UNMATCHED' | 'OVERLAP' | null {
    const own = entries.filter((e) => e.userId === p.staffId);
    const open = own.find((e) => !e.clockOut);
    if (p.action === 'in') {
      if (own.some((e) => e.clockOut && e.clockIn <= p.punchedAt && p.punchedAt < e.clockOut)) return 'OVERLAP';
      const next = entryAfter(p);
      if (next && (!out || out.punchedAt > next.clockIn)) return 'OVERLAP';
      if (!next && open) return 'UNMATCHED';
      entries.push({
        ...newEntry(`e-${p.id}`, p.staffId, p.punchedAt, out?.punchedAt),
        clockInReceivedAt: p.receivedAt,
        clockOutReceivedAt: out?.receivedAt ?? null,
        flags: [...new Set([...p.flags, ...(out?.flags ?? [])])],
      });
      return null;
    }
    if (!open || p.punchedAt <= open.clockIn) return 'UNMATCHED';
    if (own.some((e) => e !== open && e.clockIn >= open.clockIn && e.clockIn < p.punchedAt)) return 'OVERLAP';
    open.clockOut = p.punchedAt;
    open.clockOutReceivedAt = p.receivedAt;
    open.flags = [...new Set([...open.flags, ...p.flags])];
    return null;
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
      const checked: { punch: Punch; person?: Person; reason: PunchIssueReason | null }[] = [];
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
        if (action === 'unknown' && reason !== 'WRONG_PIN') reason = 'NO_ACTION';
        checked.push({ punch, person, reason });
      }
      const applied = new Set<Punch>();
      for (const [i, { punch, person, reason: problem }] of checked.entries()) {
        if (applied.has(punch)) continue;
        let reason = problem;
        const follows = () => signing.holdsNext(punch.staffId, punch.punchedAt);
        if (!reason && punch.action === 'in' && (signing.mustSign(punch.staffId, punch.punchedAt) || follows())) {
          reason = 'NOT_SIGNED';
        }
        if (!reason) {
          // The person's next good punch in this request, if it is a clock out.
          const next = checked.slice(i + 1).find((c) => !c.reason && c.punch.staffId === punch.staffId)?.punch;
          const out = punch.action === 'in' && entryAfter(punch) && next?.action === 'out' ? next : undefined;
          reason = apply(punch, out);
          if (!reason && out) applied.add(out);
          // A clock out that closes a real entry is never held by the signing rule.
          if (reason && punch.action === 'out' && follows()) reason = 'NOT_SIGNED';
        }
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

    decide(id: string, decision: 'approve' | 'reject', ownerName: string, picked?: PunchAction): void {
      const issue = issues.find((x) => x.id === id);
      if (!issue) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
      if (issue.status !== 'open') throw new ApiError(409, 'ALREADY_DECIDED', 'Already decided.');
      const decided = [issue];
      if (decision === 'approve') {
        // An unanswered punch takes the action sent, or else the one saved before.
        const answerable = issue.reason === 'NO_ACTION' || issue.action === 'unknown';
        const action = (answerable && picked) || issue.action;
        if (action !== 'in' && action !== 'out') throw new ApiError(400, 'VALIDATION_ERROR', 'Choose in or out.');
        // Saved first, so it stays even when the punch does not fit.
        if (issue.reason === 'NO_ACTION') issue.action = action;
        const punch = { ...issue, action };
        // A clock in before other hours brings the held clock out that follows it.
        const out =
          action === 'in' && entryAfter(punch)
            ? issues
                .filter(
                  (x) =>
                    x.status === 'open' &&
                    x.action === 'out' &&
                    x.staffId === issue.staffId &&
                    x.punchedAt > issue.punchedAt,
                )
                .sort((a, b) => a.punchedAt.localeCompare(b.punchedAt))[0]
            : undefined;
        if (apply(punch, out)) throw conflict();
        if (out) decided.push(out);
      }
      for (const x of decided) {
        x.status = decision === 'approve' ? 'approved' : 'rejected';
        x.decidedBy = ownerName;
        x.decidedAt = new Date().toISOString();
      }
    },
  };
}
