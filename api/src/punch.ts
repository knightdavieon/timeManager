import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from './db';
import { ApiError } from './errors';
import { closeDueEntries } from './autoClose';
import { checkKioskPin } from './pin';
import { runExclusive } from './queue';
import { followsHeldClockIn, hasSignedAt } from './signingRule';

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

const punchHeld = () => new ApiError(409, 'PUNCH_HELD', 'Saved for an owner to review. You are not clocked in.');

/** The result of a punch that was already stored under this id, or null. */
async function earlierResult(id: string, staffId: string): Promise<PunchResult | null> {
  const punch = await prisma.kioskPunch.findUnique({ where: { id } });
  if (!punch) return null;
  if (punch.staffId !== staffId) throw new ApiError(400, 'VALIDATION_ERROR', 'id: already used for someone else');
  if (punch.reason === 'NOT_SIGNED' && punch.status !== 'approved') throw punchHeld();
  if (punch.status !== 'applied' && punch.status !== 'approved') {
    // It arrived by sync and was held, so there is no clock-in or clock-out to report.
    throw new ApiError(400, 'VALIDATION_ERROR', 'id: already received and kept for the owner to review');
  }
  const staff = await prisma.user.findUniqueOrThrow({ where: { id: staffId } });
  return { staffName: staff.name, action: punch.action as 'in' | 'out', at: punch.punchedAt };
}

/** Throws if this punch may not open an entry because of the signing rule. May save it for the owner first. */
async function checkMayClockIn(staffId: string, at: Date, deviceId: string, id: string = randomUUID()): Promise<void> {
  // First, because it also applies to someone who has signed since.
  if (await followsHeldClockIn(staffId, at)) {
    await prisma.kioskPunch.create({
      data: {
        id, staffId, action: 'out', punchedAt: at, receivedAt: at, deviceId, status: 'open', reason: 'NOT_SIGNED',
      },
    });
    throw punchHeld();
  }
  if (!(await hasSignedAt(staffId, at))) {
    throw new ApiError(
      403,
      'SIGNATURE_REQUIRED',
      'You are not clocked in. Log in on your own phone and sign your documents first, then clock in here.',
    );
  }
}

async function doPunch(deviceId: string, staffId: string, pin: string, id?: string): Promise<PunchResult> {
  // Before the lockout and PIN checks: this punch already counted, so a repeat must not fail.
  const earlier = id && (await earlierResult(id, staffId));
  if (earlier) return earlier;

  const staff = await checkKioskPin(deviceId, staffId, pin);

  const at = new Date();
  // An entry that is already due must not be mistaken for the current one.
  await closeDueEntries(at, staff.id);
  const open = await prisma.timeEntry.findFirst({ where: { userId: staff.id, clockOut: null } });
  if (!open) await checkMayClockIn(staff.id, at, deviceId, id);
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
