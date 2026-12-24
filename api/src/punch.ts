import type { Prisma } from '@prisma/client';
import { prisma } from './db';
import { pinSchema, verifyPassword } from './auth';
import { ApiError } from './errors';
import { closeDueEntries } from './autoClose';
import { runExclusive } from './queue';

const MAX_PIN_FAILURES = 5;
const PIN_FAILURE_WINDOW_MS = 5 * 60 * 1000;

export interface PunchResult {
  staffName: string;
  action: 'in' | 'out';
  at: Date;
}

/**
 * Punches run one at a time. Otherwise parallel requests could all pass the
 * lockout check before any failure is recorded, or toggle the same entry twice.
 * `id` (lower case) makes the punch safe to repeat.
 */
export function punch(deviceId: string, staffId: string, pin: string, id?: string): Promise<PunchResult> {
  return runExclusive(() => doPunch(deviceId, staffId, pin, id));
}

/** The result of a punch that was already stored under this id, or null. */
async function earlierResult(id: string, staffId: string): Promise<PunchResult | null> {
  const punch = await prisma.kioskPunch.findUnique({ where: { id } });
  if (!punch) return null;
  if (punch.staffId !== staffId) throw new ApiError(400, 'VALIDATION_ERROR', 'id: already used for someone else');
  if (punch.status !== 'applied' && punch.status !== 'approved') {
    // It arrived by sync and was held, so there is no clock-in or clock-out to report.
    throw new ApiError(400, 'VALIDATION_ERROR', 'id: already received and kept for the owner to review');
  }
  const staff = await prisma.user.findUniqueOrThrow({ where: { id: staffId } });
  return { staffName: staff.name, action: punch.action as 'in' | 'out', at: punch.punchedAt };
}

async function doPunch(deviceId: string, staffId: string, pin: string, id?: string): Promise<PunchResult> {
  // Before the lockout and PIN checks: this punch already counted, so a repeat must not fail.
  const earlier = id && (await earlierResult(id, staffId));
  if (earlier) return earlier;

  const windowStart = new Date(Date.now() - PIN_FAILURE_WINDOW_MS);
  await prisma.pinFailure.deleteMany({ where: { deviceId, at: { lte: windowStart } } });
  if ((await prisma.pinFailure.count({ where: { deviceId } })) >= MAX_PIN_FAILURES) {
    throw new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many wrong PINs. Try again in a few minutes');
  }

  const staff = await prisma.user.findFirst({ where: { id: staffId, role: 'staff' } });
  if (staff && !staff.active) throw new ApiError(403, 'STAFF_INACTIVE', 'This staff member is inactive');

  // Unknown staff, no PIN set and a badly formatted PIN all count as a wrong PIN.
  const pinOk =
    !!staff?.pinHash && pinSchema.safeParse(pin).success && (await verifyPassword(pin, staff.pinHash));
  if (!staff || !pinOk) {
    await prisma.pinFailure.create({ data: { deviceId, at: new Date() } });
    throw new ApiError(401, 'INVALID_PIN', 'PIN is incorrect');
  }

  const at = new Date();
  // An entry that is already due must not be mistaken for the current one.
  await closeDueEntries(at, staff.id);
  const open = await prisma.timeEntry.findFirst({ where: { userId: staff.id, clockOut: null } });
  const action = open ? 'out' : 'in';
  // A tablet with a slightly fast clock can have synced an entry that ends just ahead of the
  // server's time. The new one then starts where that one ends, so they do not overlap.
  const ahead = await prisma.timeEntry.findFirst({
    where: { userId: staff.id, clockOut: { gt: at } },
    orderBy: { clockOut: 'desc' },
  });
  const clockIn = ahead?.clockOut ?? at;
  const writes: Prisma.PrismaPromise<unknown>[] = [
    open
      ? prisma.timeEntry.update({
          where: { id: open.id },
          // A synced clock-in from a slightly fast tablet can be just ahead of the server's time.
          data: { clockOut: at < open.clockIn ? open.clockIn : at, clockOutReceivedAt: at },
        })
      : prisma.timeEntry.create({ data: { userId: staff.id, clockIn, clockInReceivedAt: at, deviceId } }),
  ];
  if (id) {
    const record = { id, staffId, action, punchedAt: at, receivedAt: at, deviceId, status: 'applied' };
    writes.push(prisma.kioskPunch.create({ data: record }));
  }
  await prisma.$transaction(writes);
  return { staffName: staff.name, action, at };
}
