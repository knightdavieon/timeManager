import { z } from 'zod';
import { prisma } from './db';
import { planPunch, type PunchPlan } from './applyPunch';
import { pinSchema, verifyPassword } from './auth';
import { CLOCK_TOLERANCE_MS, flagsFor } from './flags';
import { logText } from './errors';
import { decryptPin } from './pinKey';
import { runExclusive } from './queue';
import { followsHeldClockIn, hasSignedAt } from './signingRule';
import { isoDateTime, punchId } from './validation';

export type HeldReason =
  | 'WRONG_PIN'
  | 'NO_ACTION'
  | 'NOT_SIGNED'
  | 'UNMATCHED'
  | 'OVERLAP'
  | 'STAFF_INACTIVE'
  | 'FUTURE_TIME'
  | 'UNKNOWN_KEY';

export const syncSchema = z.object({
  sentAt: isoDateTime,
  pendingCount: z.number().int().min(0),
  // Checked one by one below, so that a malformed punch does not block the rest.
  punches: z.array(z.unknown()).max(100),
});

const savedPunchSchema = z.object({
  id: punchId,
  staffId: z.string().min(1),
  action: z.enum(['in', 'out', 'unknown']),
  punchedAt: isoDateTime,
  // Any string will do: a bad one is held for the owner instead of staying on the tablet.
  pinKeyId: z.string(),
  encryptedPin: z.string(),
});
type SavedPunch = z.infer<typeof savedPunchSchema>;

/** Checks a PIN. Remembers results for one request, as bcrypt is slow and staff repeat. */
function pinChecker() {
  const results = new Map<string, Promise<boolean>>();
  return (hash: string, pin: string) => {
    const key = `${hash}:${pin}`;
    const result = results.get(key) ?? verifyPassword(pin, hash);
    results.set(key, result);
    return result;
  };
}

/** Why the punch must be held whatever the entries look like, or null. */
async function reasonToHold(
  punch: SavedPunch,
  receivedAt: Date,
  checkPin: ReturnType<typeof pinChecker>,
): Promise<HeldReason | null> {
  const reason = await failedCheck(punch, receivedAt, checkPin);
  // The contract gives an unanswered punch only these two reasons.
  return punch.action === 'unknown' && reason !== 'WRONG_PIN' ? 'NO_ACTION' : reason;
}

async function failedCheck(
  punch: SavedPunch,
  receivedAt: Date,
  checkPin: ReturnType<typeof pinChecker>,
): Promise<HeldReason | null> {
  const key = await prisma.pinKey.findUnique({ where: { id: punch.pinKeyId } });
  if (!key) return 'UNKNOWN_KEY';
  const pin = decryptPin(key.privateKey, punch.encryptedPin);
  const staff = await prisma.user.findFirst({ where: { id: punch.staffId, role: 'staff' } });
  // As when online, unknown staff and staff without a PIN count as a wrong PIN.
  if (!staff?.pinHash || !pinSchema.safeParse(pin).success || !(await checkPin(staff.pinHash, pin!))) {
    return 'WRONG_PIN';
  }
  if (!staff.active) return 'STAFF_INACTIVE';
  if (punch.punchedAt.getTime() - receivedAt.getTime() > CLOCK_TOLERANCE_MS) return 'FUTURE_TIME';
  return null;
}

/**
 * Whether the signing rule holds a punch that passed the other checks. `fits` is whether it can be
 * applied to the entries: a clock-out that closes a real entry is never held.
 */
async function heldBySigning({ staffId, action, punchedAt }: SavedPunch, fits: boolean): Promise<boolean> {
  if (action === 'in' && !(await hasSignedAt(staffId, punchedAt))) return true;
  if (action === 'out' && fits) return false;
  return followsHeldClockIn(staffId, punchedAt);
}

/** Stores the ids it returns before returning them. The rest must stay on the tablet. */
export function syncPunches(
  deviceId: string,
  { sentAt, pendingCount, punches }: z.infer<typeof syncSchema>,
  receivedAt: Date,
): Promise<{ received: string[] }> {
  return runExclusive(async () => {
    const checkPin = pinChecker();
    const received = new Set<string>();
    const valid = punches
      .map((p) => savedPunchSchema.safeParse(p))
      .flatMap((r) => (r.success ? [{ ...r.data, sentId: r.data.id, id: r.data.id.toLowerCase() }] : []))
      .sort((a, b) => a.punchedAt.getTime() - b.punchedAt.getTime());
    let kept = punches.length - valid.length;
    // Clock-outs whose clock-in needed them but could not be saved: both stay on the tablet.
    const stuck = new Set<string>();

    const toRecord = ({ id, staffId, action, punchedAt }: SavedPunch) => ({
      id, staffId, action, punchedAt, receivedAt, deviceId,
      flags: flagsFor(punchedAt, sentAt, receivedAt).join(','),
    });
    const isKnown = async (id: string) => (await prisma.kioskPunch.count({ where: { id } })) > 0;

    /** The first clock-out in this request that could close an entry of that person. */
    async function findOut(staffId: string, after: Date, until: Date) {
      for (const p of valid) {
        if (p.staffId !== staffId || p.action !== 'out' || p.punchedAt <= after || p.punchedAt > until) continue;
        if (!(await isKnown(p.id)) && !(await reasonToHold(p, receivedAt, checkPin))) return toRecord(p);
      }
      return null;
    }

    /** True once the punch is in the database, applied or held. */
    async function store(punch: SavedPunch): Promise<boolean> {
      const known = await prisma.kioskPunch.findUnique({ where: { id: punch.id } });
      // An id reused for someone else is a different punch: not stored, so not received.
      if (known) return known.staffId === punch.staffId;

      const record = toRecord(punch);
      const reason = await reasonToHold(punch, receivedAt, checkPin);
      let plan: PunchPlan<ReturnType<typeof toRecord>> | { held: HeldReason };
      if (reason) plan = { held: reason };
      else {
        plan = await planPunch(record, (after, until) => findOut(punch.staffId, after, until));
        if (await heldBySigning(punch, !('held' in plan))) plan = { held: 'NOT_SIGNED' };
      }
      if ('held' in plan) {
        await prisma.kioskPunch.create({ data: { ...record, reason: plan.held, status: 'open' } });
        return true;
      }
      const out = plan.pairedOut;
      if (out) stuck.add(out.id);
      await prisma.$transaction([
        plan.write(),
        ...[record, ...(out ? [out] : [])].map((r) => prisma.kioskPunch.create({ data: { ...r, status: 'applied' } })),
      ]);
      if (out) stuck.delete(out.id); // saved: its own turn finds it known
      return true;
    }

    for (const punch of valid) {
      try {
        if (!stuck.has(punch.id) && (await store(punch))) received.add(punch.sentId);
        else kept++;
      } catch (err) {
        kept++;
        console.error('Saved punch not stored, left on the tablet:', logText(err));
      }
    }

    // The tablet counts what it sent as gone, so add back whatever it has to keep.
    await prisma.device.update({
      where: { id: deviceId },
      data: { lastSyncAt: receivedAt, pendingCount: pendingCount + kept },
    });
    return { received: [...received] };
  });
}
