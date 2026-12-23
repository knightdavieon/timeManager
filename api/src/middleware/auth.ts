import type { RequestHandler } from 'express';
import type { User } from '@prisma/client';
import { prisma } from '../db';
import { verifyToken } from '../auth';
import { ApiError } from '../errors';
import type { Role } from '../serialize';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

/** Requires a valid Bearer token for an existing, active user. */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const header = req.header('authorization') ?? '';
    const match = /^Bearer (.+)$/.exec(header);
    if (!match) throw new ApiError(401, 'UNAUTHORIZED', 'Missing bearer token');
    const token = verifyToken(match[1]);
    if (!token) throw new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired token');
    const user = await prisma.user.findUnique({ where: { id: token.userId } });
    if (!user) throw new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired token');
    if (!user.active) throw new ApiError(401, 'ACCOUNT_DISABLED', 'This account is disabled');
    if (user.tokenVersion !== token.version) throw new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired token');
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
};

/** Must run after requireAuth. */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role as Role)) {
      next(new ApiError(403, 'FORBIDDEN', 'You do not have access to this resource'));
      return;
    }
    next();
  };
}
