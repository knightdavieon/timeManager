import { closingRule } from './autoClose';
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
 * Whether a punch at `at` is the first one after a clock-in still held as NOT_SIGNED, and early
 * enough to be its clock-out. Such a punch is held too. An unanswered punch (NO_ACTION) of someone
 * unsigned at that time counts as such a clock-in, unless the owner has answered "out".
 * Call it inside runExclusive.
 */
export async function followsHeldClockIn(staffId: string, at: Date): Promise<boolean> {
  const held = await prisma.kioskPunch.findFirst({
    where: {
      staffId,
      status: 'open',
      punchedAt: { lt: at },
      OR: [
        { reason: 'NOT_SIGNED', action: 'in' },
        { reason: 'NO_ACTION', action: { not: 'out' } },
      ],
    },
    orderBy: { punchedAt: 'desc' },
  });
  if (!held) return false;
  // Signed by then: a normal punch, which is also the one punch after any earlier held clock-in.
  if (held.reason === 'NO_ACTION' && (await hasSignedAt(staffId, held.punchedAt))) return false;
  const { dueAt } = await closingRule({ userId: staffId, clockIn: held.punchedAt });
  if (at >= dueAt) return false;

  const between = { gt: held.punchedAt, lte: at };
  const recorded = await prisma.kioskPunch.count({
    // For these two reasons the PIN was wrong or could not be checked, so it may have been anyone.
    where: { staffId, punchedAt: between, OR: [{ reason: null }, { reason: { notIn: ['WRONG_PIN', 'UNKNOWN_KEY'] } }] },
  });
  if (recorded) return false;
  // Punches sent without an id are only in the entries. Those of corrections have no received time.
  const inEntries = await prisma.timeEntry.count({
    where: {
      userId: staffId,
      OR: [
        { clockIn: between, clockInReceivedAt: { not: null } },
        { clockOut: between, clockOutReceivedAt: { not: null } },
      ],
    },
  });
  return inEntries === 0;
}
