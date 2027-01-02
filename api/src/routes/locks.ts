import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { ApiError } from '../errors';
import { clearLoginFailures, loginLock } from '../loginLimits';
import { requireAuth, requireRole } from '../middleware/auth';
import { lockedTablets } from '../pin';
import { runExclusive } from '../queue';

const id = z.string().min(1);
const unlockSchema = z.union([z.strictObject({ deviceId: id }), z.strictObject({ userId: id })], {
  error: 'give either deviceId or userId',
});

export const locksRouter = Router();

locksRouter.use(['/locks', '/unlocks'], requireAuth, requireRole('owner'));

locksRouter.get('/locks', async (_req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      where: { active: true },
      select: { id: true, name: true, email: true },
      orderBy: { name: 'asc' },
    });
    const logins = users.flatMap(({ id: userId, name, email }) => {
      const lock = loginLock(email);
      return lock ? [{ userId, name, email, ...lock }] : [];
    });
    res.json({ tablets: await lockedTablets(), logins });
  } catch (err) {
    next(err);
  }
});

locksRouter.post('/locks/unlock', async (req, res, next) => {
  try {
    const target = unlockSchema.parse(req.body);
    const by = { byId: req.user!.id, by: req.user!.name };
    // In the queue of the PIN checks, so that two owners at once unlock, and record, only once.
    const unlocked = await runExclusive(async () => {
      if ('deviceId' in target) {
        const { deviceId } = target;
        const device = await prisma.device.findFirst({ where: { id: deviceId, revokedAt: null } });
        if (!device) throw new ApiError(404, 'NOT_FOUND', 'Tablet not found');
        if (!(await lockedTablets()).some((t) => t.deviceId === deviceId)) return false;
        await prisma.$transaction([
          prisma.pinFailure.deleteMany({ where: { deviceId } }),
          prisma.unlock.create({
            data: { ...by, at: new Date(), kind: 'tablet', targetId: deviceId, name: device.name },
          }),
        ]);
        return true;
      }
      const user = await prisma.user.findFirst({ where: { id: target.userId, active: true } });
      if (!user) throw new ApiError(404, 'NOT_FOUND', 'Account not found');
      if (!loginLock(user.email)) return false;
      await prisma.unlock.create({
        data: { ...by, at: new Date(), kind: 'login', targetId: user.id, name: user.name },
      });
      clearLoginFailures(user.email);
      return true;
    });
    res.json({ unlocked });
  } catch (err) {
    next(err);
  }
});

locksRouter.get('/unlocks', async (_req, res, next) => {
  try {
    const unlocks = await prisma.unlock.findMany({ orderBy: { id: 'desc' } });
    res.json(unlocks.map(({ at, by, kind, name }) => ({ at, by, kind, name })));
  } catch (err) {
    next(err);
  }
});
