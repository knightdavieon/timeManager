import type { KioskPunch, Prisma } from '@prisma/client';
import { scheduledClosing } from './autoClose';
import { prisma } from './db';
import { DOCUMENT_TYPES, requiredVersion } from './documents';

/**
 * Whether the signing rule let this person clock in at `at`: they had signed both documents by
 * then, or not both were published yet. Only what was published and signed up to `at` counts.
 */
export async function hasSignedAt(staffId: string, at: Date): Promise<boolean> {
  const versions = await prisma.documentVersion.findMany({
    where: { publishedAt: { lte: at } },
    select: { type: true, version: true, requireResign: true },
  });
  const required = DOCUMENT_TYPES.map((type) => ({ type, version: requiredVersion(versions, type) }));
  if (required.some((r) => r.version === null)) return true;
  const signatures = await prisma.documentSignature.findMany({
    where: { staffId, signedAt: { lte: at } },
    select: { type: true, version: true },
  });
  return required.every((r) => signatures.some((s) => s.type === r.type && s.version >= r.version!));
}

/**
 * The person's last punch before `at` if it can count as a held clock-in: held as NOT_SIGNED with
 * "in", or unanswered without the owner's answer "out". Null if another punch came after it.
 * `statuses` says which decisions on it are allowed.
 */
async function lastIfHeldIn(
  staffId: string,
  at: Date,
  until: Prisma.DateTimeFilter,
  statuses: Prisma.KioskPunchWhereInput[],
): Promise<KioskPunch | null> {
  const held = await prisma.kioskPunch.findFirst({
    where: {
      staffId,
      punchedAt: { lt: at },
      AND: [
        { OR: statuses },
        {
          OR: [
            { reason: 'NOT_SIGNED', action: 'in' },
            { reason: 'NO_ACTION', action: { not: 'out' } },
          ],
        },
      ],
    },
    orderBy: { punchedAt: 'desc' },
  });
  if (!held) return null;

  const between = { gt: held.punchedAt, ...until };
  const recorded = await prisma.kioskPunch.count({
    // For these two reasons the PIN was wrong or could not be checked, so it may have been anyone.
    where: { staffId, punchedAt: between, OR: [{ reason: null }, { reason: { notIn: ['WRONG_PIN', 'UNKNOWN_KEY'] } }] },
  });
  if (recorded) return null;
  // Punches sent without an id are only in the entries. Those of corrections have no received time.
  const punched = {
    OR: [
      { clockIn: between, clockInReceivedAt: { not: null } },
      { clockOut: between, clockOutReceivedAt: { not: null } },
    ],
  };
  if (await prisma.timeEntry.count({ where: { userId: staffId, ...punched } })) return null;
  // They were still punches if a correction has replaced their entry since.
  const replaced = await prisma.replacedEntry.count({ where: { request: { staffId }, ...punched } });
  return replaced === 0 ? held : null;
}

/**
 * Until when a punch found by `lastIfHeldIn` holds the next one, or null if it does not.
 * An unanswered punch counts if it follows a punch that counts, whose time limit it keeps, or if
 * the person was unsigned at that time.
 */
async function holdsUntil(punch: KioskPunch): Promise<Date | null> {
  const { staffId, punchedAt } = punch;
  if (punch.reason === 'NO_ACTION') {
    // The one before it only had to be open at that time: the owner may have rejected it since.
    const before = await lastIfHeldIn(staffId, punchedAt, { lt: punchedAt }, [
      { status: 'open' },
      { status: 'rejected', decidedAt: { gt: punchedAt } },
    ]);
    const limit = before && (await holdsUntil(before));
    if (limit && punchedAt < limit) return limit;
    if (await hasSignedAt(staffId, punchedAt)) return null;
  }
  // Not cut short by a later entry: only a correction can have made one, as `lastIfHeldIn` has
  // already ruled out real punches, and corrections do not count here.
  return (await scheduledClosing({ userId: staffId, clockIn: punchedAt })).dueAt;
}

/**
 * Whether a punch at `at` is the first one after a clock-in still held as NOT_SIGNED, or after an
 * unanswered punch that counts like one, and early enough to be its clock-out. Such a punch is
 * held too. Call it inside runExclusive.
 */
export async function followsHeldClockIn(staffId: string, at: Date): Promise<boolean> {
  const held = await lastIfHeldIn(staffId, at, { lte: at }, [{ status: 'open' }]);
  const limit = held && (await holdsUntil(held));
  return limit !== null && at < limit;
}
