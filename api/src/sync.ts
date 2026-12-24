import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from './db';
import { planPunch } from './applyPunch';
import { pinSchema, verifyPassword } from './auth';
import { CLOCK_TOLERANCE_MS, flagsFor } from './flags';
import { decryptPin } from './pinKey';
import { runExclusive } from './queue';
import { isoDateTime, punchId } from './validation';

export type HeldReason = 'WRONG_PIN' | 'UNMATCHED' | 'STAFF_INACTIVE' | 'FUTURE_TIME' | 'UNKNOWN_KEY';

export const syncSchema = z.object({
  sentAt: isoDateTime,
  pendingCount: z.number().int().min(0),
  // Checked one by one below, so that a malformed punch does not block the rest.
  punches: z.array(z.unknown()).max(100),
});

const savedPunchSchema = z.object({
  id: punchId,
  staffId: z.string().min(1),
  action: z.enum(['in', 'out']),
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

/** Stores the ids it returns before returning them. The rest must stay on the tablet. */
export function syncPunches(
  deviceId: string,
  { sentAt, pendingCount, punches }: z.infer<typeof syncSchema>,
  receivedAt: Date,
): Promise<{ received: string[] }> {
  return runExclusive(async () => {
    const checkPin = pinChecker();
    const received = new Set<string>();

    /** True once the punch is in the database, applied or held. */
    async function store(punch: SavedPunch): Promise<boolean> {
      const id = punch.id.toLowerCase();
      const known = await prisma.kioskPunch.findUnique({ where: { id } });
      // An id reused for someone else is a different punch: not stored, so not received.
      if (known) return known.staffId === punch.staffId;

      const { staffId, action, punchedAt } = punch;
      const flags = flagsFor(punchedAt, sentAt, receivedAt).join(',');
      const record = { id, staffId, action, punchedAt, receivedAt, deviceId, flags };
      let reason = await reasonToHold(punch, receivedAt, checkPin);
      const write = reason ? null : await planPunch(record);
      if (!reason && !write) reason = 'UNMATCHED';
      const save = prisma.kioskPunch.create({ data: { ...record, reason, status: write ? 'applied' : 'open' } });
      const writes: Prisma.PrismaPromise<unknown>[] = write ? [write(), save] : [save];
      await prisma.$transaction(writes);
      return true;
    }

    const valid = punches
      .map((p) => savedPunchSchema.safeParse(p))
      .flatMap((r) => (r.success ? [r.data] : []))
      .sort((a, b) => a.punchedAt.getTime() - b.punchedAt.getTime());
    let kept = punches.length - valid.length;
    for (const punch of valid) {
      try {
        if (await store(punch)) received.add(punch.id);
        else kept++;
      } catch (err) {
        kept++;
        console.error('Saved punch not stored, left on the tablet:', err instanceof Error ? err.message : 'unknown');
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
