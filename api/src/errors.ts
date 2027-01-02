import type { ErrorRequestHandler, RequestHandler } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
};

/** What may be logged about an unexpected error. Prisma's validation errors quote the values that were sent. */
export function logText(err: unknown): string {
  if (err instanceof Prisma.PrismaClientValidationError) return err.name;
  return err instanceof Error ? err.message : 'unknown';
}

/**
 * For routers that handle personal data, passwords or link secrets: put it last in them. Database
 * errors can quote what was being saved, so of those only `what` failed and the code get through to the log.
 */
export const hideErrorDetails = (what: string): ErrorRequestHandler => (err, _req, _res, next) => {
  // The body parser's errors have a type; errorHandler answers those, and does not log what was sent.
  if (err instanceof ApiError || err instanceof ZodError || typeof err?.type === 'string') return next(err);
  const code = err instanceof Prisma.PrismaClientKnownRequestError ? err.code : 'unknown';
  next(new Error(`${what} (${code})`));
};

export const isUniqueViolation = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

// Never echo request bodies here: they may contain passwords or PINs.
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ApiError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  if (err instanceof ZodError) {
    const message = err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message } });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Body is not valid JSON' } });
    return;
  }
  console.error('Unhandled error:', logText(err));
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
};
