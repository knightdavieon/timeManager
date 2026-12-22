import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { hashPassword, passwordSchema, pinSchema } from '../auth';
import { ApiError } from '../errors';
import { requireAuth, requireRole } from '../middleware/auth';
import { toUserDto } from '../serialize';

const createStaffSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().toLowerCase().email(),
  password: passwordSchema,
});

const updateStaffSchema = z
  .object({
    name: z.string().trim().min(1),
    email: z.string().trim().toLowerCase().email(),
    active: z.boolean(),
  })
  .partial()
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'give at least one of name, email, active');

const resetPasswordSchema = z.object({ newPassword: passwordSchema });

const setPinSchema = z.object({ pin: pinSchema });

export const staffRouter = Router();

staffRouter.use('/staff', requireAuth, requireRole('owner'));

staffRouter.post('/staff', async (req, res, next) => {
  try {
    const { name, email, password } = createStaffSchema.parse(req.body);
    const user = await prisma.user.create({
      data: { name, email, passwordHash: await hashPassword(password), role: 'staff' },
    });
    res.status(201).json(toUserDto(user));
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      next(new ApiError(409, 'EMAIL_TAKEN', 'A user with this email already exists'));
      return;
    }
    next(err);
  }
});

staffRouter.get('/staff', async (_req, res, next) => {
  try {
    const users = await prisma.user.findMany({ orderBy: { name: 'asc' } });
    res.json(users.map(toUserDto));
  } catch (err) {
    next(err);
  }
});

staffRouter.put('/staff/:id', async (req, res, next) => {
  try {
    const data = updateStaffSchema.parse(req.body);
    if (data.active === false && req.params.id === req.user!.id) {
      throw new ApiError(400, 'CANNOT_DEACTIVATE_SELF', 'You cannot deactivate your own account');
    }
    const user = await prisma.user.update({ where: { id: req.params.id }, data });
    res.json(toUserDto(user));
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      next(new ApiError(409, 'EMAIL_TAKEN', 'A user with this email already exists'));
      return;
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
      next(new ApiError(404, 'NOT_FOUND', 'Staff member not found'));
      return;
    }
    next(err);
  }
});

staffRouter.put('/staff/:id/password', async (req, res, next) => {
  try {
    const { newPassword } = resetPasswordSchema.parse(req.body);
    // Staff accounts only: owners change their own through /me/password, which checks the current one.
    const { count } = await prisma.user.updateMany({
      where: { id: req.params.id, role: 'staff' },
      data: { passwordHash: await hashPassword(newPassword) },
    });
    if (count === 0) throw new ApiError(404, 'NOT_FOUND', 'Staff member not found');
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

staffRouter.put('/staff/:id/pin', async (req, res, next) => {
  try {
    const { pin } = setPinSchema.parse(req.body);
    // Only staff accounts punch, so owner accounts have no PIN.
    const { count } = await prisma.user.updateMany({
      where: { id: req.params.id, role: 'staff' },
      data: { pinHash: await hashPassword(pin) },
    });
    if (count === 0) throw new ApiError(404, 'NOT_FOUND', 'Staff member not found');
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});
