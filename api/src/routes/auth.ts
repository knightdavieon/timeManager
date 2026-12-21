import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { signToken, verifyPassword } from '../auth';
import { ApiError } from '../errors';
import { requireAuth } from '../middleware/auth';
import { toUserDto, type Role } from '../serialize';

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

export const authRouter = Router();

authRouter.post('/auth/login', async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    // Same error for unknown email and wrong password.
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
    }
    if (!user.active) throw new ApiError(401, 'ACCOUNT_DISABLED', 'This account is disabled');
    res.json({ token: signToken(user.id), user: { id: user.id, name: user.name, role: user.role as Role } });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json(toUserDto(req.user!));
});
