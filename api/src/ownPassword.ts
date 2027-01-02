import type { User } from '@prisma/client';
import { verifyPassword } from './auth';
import { prisma } from './db';
import { ApiError } from './errors';
import { FailureCounter } from './limits';

export const ownPasswordFailures = new FailureCounter({ max: 5, windowMs: 15 * 60 * 1000 });

// 400, not 401: the token is fine, so clients should not treat this as a lost session.
export const wrongOwnPassword = () =>
  new ApiError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect');

/**
 * Checks the password someone logged in enters again, and returns their account as it is now. Call
 * it inside runAccountJob: otherwise parallel tries could all pass before any of them is counted.
 */
export async function checkOwnPassword(userId: string, password: string): Promise<User> {
  if (ownPasswordFailures.isBlocked(userId)) {
    throw new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many wrong passwords. Try again later');
  }
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(password, user.passwordHash))) {
    ownPasswordFailures.record(userId);
    throw wrongOwnPassword();
  }
  return user;
}
