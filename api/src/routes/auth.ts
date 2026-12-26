import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { hashPassword, signToken, verifyPassword } from '../auth';
import { ApiError } from '../errors';
import { checkLoginLimits, oneLoginAtATime, recordLoginFailure } from '../loginLimits';
import { requireAuth } from '../middleware/auth';
import { toUserDto, type Role } from '../serialize';

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

// Checked for unknown emails, so that their answer takes as long as a wrong password.
const noAccountHash = hashPassword('no account has this password');

export const authRouter = Router();

authRouter.post('/auth/login', async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const address = req.ip ?? 'unknown';
    const user = await oneLoginAtATime(email, async () => {
      checkLoginLimits(email, address);
      const found = await prisma.user.findUnique({ where: { email } });
      const passwordOk = await verifyPassword(password, found?.passwordHash ?? (await noAccountHash));
      // Same error for unknown email and wrong password.
      if (!found || !passwordOk) {
        recordLoginFailure(email, address, found !== null);
        throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
      }
      return found;
    });
    if (!user.active) throw new ApiError(401, 'ACCOUNT_DISABLED', 'This account is disabled');
    res.json({ token: signToken(user), user: { id: user.id, name: user.name, role: user.role as Role } });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json(toUserDto(req.user!));
});
