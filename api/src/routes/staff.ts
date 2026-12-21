import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { hashPassword } from '../auth';
import { ApiError } from '../errors';
import { requireAuth, requireRole } from '../middleware/auth';
import { toUserDto } from '../serialize';

const createStaffSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, 'must be at least 8 characters'),
});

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
