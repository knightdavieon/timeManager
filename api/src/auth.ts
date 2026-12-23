import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from './env';

const BCRYPT_ROUNDS = process.env.NODE_ENV === 'test' ? 4 : 10;

export const hashPassword = (plain: string) => bcrypt.hash(plain, BCRYPT_ROUNDS);
export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

export const passwordSchema = z.string().min(8, 'must be at least 8 characters');

/** Contract PIN format. The message must not echo the value. */
export const pinSchema = z.string().regex(/^[0-9]{4,6}$/, 'must be 4 to 6 digits');

export function signToken(user: { id: string; tokenVersion: number }): string {
  return jwt.sign({ v: user.tokenVersion }, env.jwtSecret, {
    subject: user.id,
    expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export function verifyToken(token: string): { userId: string; version: number } | null {
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    if (typeof payload !== 'object' || typeof payload.sub !== 'string') return null;
    // Tokens issued before versions existed count as version 0.
    return { userId: payload.sub, version: payload.v ?? 0 };
  } catch {
    return null;
  }
}
