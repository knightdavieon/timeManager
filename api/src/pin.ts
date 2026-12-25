import type { User } from '@prisma/client';
import { prisma } from './db';
import { pinSchema, verifyPassword } from './auth';
import { ApiError } from './errors';

const MAX_PIN_FAILURES = 5;
const PIN_FAILURE_WINDOW_MS = 5 * 60 * 1000;

/**
 * The active staff member this PIN belongs to. Everything on the kiosk that takes a PIN online goes
 * through here, so it all shares one lockout per device. Call it inside runExclusive: otherwise
 * parallel requests could all pass the lockout check before any failure is recorded.
 */
export async function checkKioskPin(deviceId: string, staffId: string, pin: string): Promise<User> {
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
  return staff;
}
