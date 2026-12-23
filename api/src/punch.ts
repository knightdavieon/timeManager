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
 */
export function punch(deviceId: string, staffId: string, pin: string): Promise<PunchResult> {
  return runExclusive(() => doPunch(deviceId, staffId, pin));
}

async function doPunch(deviceId: string, staffId: string, pin: string): Promise<PunchResult> {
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
  if (open) {
    await prisma.timeEntry.update({ where: { id: open.id }, data: { clockOut: at } });
  } else {
    await prisma.timeEntry.create({ data: { userId: staff.id, clockIn: at, deviceId } });
  }
  return { staffName: staff.name, action: open ? 'out' : 'in', at };
}
