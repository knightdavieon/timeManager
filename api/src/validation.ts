import { z } from 'zod';

/** ISO 8601 date-time with Z or an offset, parsed to a Date. */
export const isoDateTime = z.iso
  .datetime({ offset: true, error: 'must be an ISO 8601 date-time with Z or an offset' })
  .transform((s) => new Date(s));

/** A punch id made by the tablet. */
export const punchId = z.guid('must be a UUID');

/** An empty note is stored as no note. */
export const shiftNote = z.string().trim().max(500).nullish().transform((n) => (n === '' ? null : n));

export const rangeSchema = z
  .object({ from: isoDateTime.optional(), to: isoDateTime.optional() })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { path: ['to'], error: 'must not be before from' });

export const staffRangeSchema = rangeSchema.safeExtend({ staffId: z.string().min(1).optional() });

/**
 * Prisma filter for time entries with any part in the range. An entry that starts in the range
 * always counts, even with zero length; one that ends exactly at `from` does not.
 */
export const overlapsRange = ({ from, to }: { from?: Date; to?: Date }) => ({
  clockIn: { lt: to },
  ...(from && { OR: [{ clockIn: { gte: from } }, { clockOut: { gt: from } }, { clockOut: null }] }),
});

/** Prisma filter: from is inclusive, to is exclusive. */
export const inRange = (q: { from?: Date; to?: Date }) => ({ gte: q.from, lt: q.to });
