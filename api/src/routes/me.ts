import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { hashPassword, passwordSchema, verifyPassword } from '../auth';
import { ApiError } from '../errors';
import { requireAuth } from '../middleware/auth';
import { toTimeEntryDto } from '../serialize';
import { overlapsRange, rangeSchema } from '../validation';

const changePasswordSchema = z.object({ currentPassword: z.string().min(1), newPassword: passwordSchema });

export const meRouter = Router();

meRouter.use('/me', requireAuth);

meRouter.put('/me/password', async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    // 400, not 401: the token is fine, so clients should not treat this as a lost session.
    const wrongPassword = new ApiError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
    const { id, passwordHash } = req.user!;
    if (!(await verifyPassword(currentPassword, passwordHash))) throw wrongPassword;
    // Matching the old hash stops this from undoing an owner reset made in the meantime.
    const { count } = await prisma.user.updateMany({
      where: { id, passwordHash },
      data: { passwordHash: await hashPassword(newPassword) },
    });
    if (count === 0) throw wrongPassword;
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

meRouter.get('/me/clock-status', async (req, res, next) => {
  try {
    const open = await prisma.timeEntry.findFirst({ where: { userId: req.user!.id, clockOut: null } });
    res.json({ clockedIn: open !== null, since: open?.clockIn ?? null });
  } catch (err) {
    next(err);
  }
});

meRouter.get('/me/entries', async (req, res, next) => {
  try {
    const range = rangeSchema.parse(req.query);
    const entries = await prisma.timeEntry.findMany({
      where: { userId: req.user!.id, ...overlapsRange(range) },
      orderBy: { clockIn: 'asc' },
    });
    res.json(entries.map(toTimeEntryDto));
  } catch (err) {
    next(err);
  }
});
