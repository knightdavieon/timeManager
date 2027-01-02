import type { User } from '@prisma/client';
import { prisma } from './db';
import { pinSchema, verifyPassword } from './auth';
import { ApiError } from './errors';
import { lockedUntil } from './limits';

const PIN_LIMIT = { max: 5, windowMs: 5 * 60 * 1000 };

/** Every tablet that is not revoked and refuses PINs now, by name. */
export async function lockedTablets(): Promise<{ deviceId: string; name: string; lockedUntil: Date }[]> {
  const devices = await prisma.device.findMany({
    where: { revokedAt: null, pinFailures: { some: {} } },
    include: { pinFailures: { orderBy: { at: 'asc' } } },
    orderBy: { name: 'asc' },
  });
  return devices.flatMap(({ id, name, pinFailures }) => {
    const until = lockedUntil(pinFailures.map((f) => f.at.getTime()), PIN_LIMIT);
    return until ? [{ deviceId: id, name, lockedUntil: until }] : [];
  });
}

/**
 * The active staff member this PIN belongs to. Everything on the kiosk that takes a PIN online goes
 * through here, so it all shares one lockout per device. Call it inside runExclusive: otherwise
 * parallel requests could all pass the lockout check before any failure is recorded.
 */
export async function checkKioskPin(deviceId: string, staffId: string, pin: string): Promise<User> {
  const windowStart = new Date(Date.now() - PIN_LIMIT.windowMs);
  await prisma.pinFailure.deleteMany({ where: { deviceId, at: { lte: windowStart } } });
  if ((await prisma.pinFailure.count({ where: { deviceId } })) >= PIN_LIMIT.max) {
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
