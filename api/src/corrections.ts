import type { CorrectionRequest, TimeEntry } from '@prisma/client';
import { z } from 'zod';
import { closeDueEntries } from './autoClose';
import { prisma } from './db';
import { ApiError } from './errors';
import { inCurrentCutoff, manilaDate, nextManilaMidnight, toManilaDate } from './manila';
import { checkKioskPin } from './pin';
import { runExclusive } from './queue';
import { calendarDate, isoDateTime, requestReason } from './validation';

const MAX_LENGTH_MS = 24 * 60 * 60 * 1000;

export const correctionSchema = z
  .object({
    staffId: z.string().min(1),
    pin: z.string(),
    date: calendarDate,
    clockIn: isoDateTime,
    clockOut: isoDateTime,
    reason: requestReason,
  })
  .superRefine((b, ctx) => {
    const problem = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (toManilaDate(b.clockIn) !== b.date) problem('clockIn', 'must be on the given date in Manila');
    if (b.clockOut <= b.clockIn) problem('clockOut', 'must be after clockIn');
    else if (b.clockOut.getTime() - b.clockIn.getTime() > MAX_LENGTH_MS) {
      problem('clockOut', 'must be at most 24 hours after clockIn');
    }
  });

export function fileCorrection(deviceId: string, body: z.infer<typeof correctionSchema>): Promise<{ id: string }> {
  return runExclusive(async () => {
    const { staffId, pin, ...request } = body;
    await checkKioskPin(deviceId, staffId, pin);
    const now = new Date();
    if (!inCurrentCutoff(request.date, now)) {
      throw new ApiError(400, 'OUTSIDE_CUTOFF', 'Only days in the current cutoff can be corrected');
    }
    if (request.clockOut > now) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'clockOut: must not be in the future');
    }
    return prisma.correctionRequest.create({
      data: { ...request, staffId, deviceId, createdAt: now },
      select: { id: true },
    });
  });
}

type Requested = Pick<CorrectionRequest, 'staffId' | 'date' | 'clockIn' | 'clockOut'>;

const overlapping = ({ staffId, clockIn, clockOut }: Requested) => ({
  userId: staffId,
  clockIn: { lt: clockOut },
  OR: [{ clockOut: null }, { clockOut: { gt: clockIn } }],
});

/**
 * The entry a correction changes, or null if it adds one. The request does not name an entry, so it
 * is the first one begun on that date that overlaps the requested times. Entries that do not overlap
 * are left alone, as people can work twice in a day.
 */
export function findCorrectedEntry(request: Requested): Promise<TimeEntry | null> {
  const from = manilaDate(request.date);
  return prisma.timeEntry.findFirst({
    where: { AND: [overlapping(request), { clockIn: { gte: from, lt: nextManilaMidnight(from) } }] },
    orderBy: { clockIn: 'asc' },
  });
}

/** Applies or refuses an open correction, and copies the original values to its record. */
export function decideCorrection(id: string, status: 'approved' | 'rejected', decidedById: string): Promise<void> {
  return runExclusive(async () => {
    const request = await prisma.correctionRequest.findUnique({ where: { id } });
    if (!request) throw new ApiError(404, 'NOT_FOUND', 'Correction request not found');
    if (request.status !== 'open') throw new ApiError(409, 'ALREADY_DECIDED', 'This request was already decided');

    const { staffId, clockIn, clockOut } = request;
    const now = new Date();
    await closeDueEntries(now, staffId);
    const entry = await findCorrectedEntry(request);
    const decision = {
      status,
      decidedById,
      decidedAt: now,
      originalClockIn: entry?.clockIn,
      originalClockOut: entry?.clockOut,
      originalAutoClosed: entry?.autoClosed,
    };
    if (status === 'rejected') {
      await prisma.correctionRequest.update({ where: { id }, data: decision });
      return;
    }

    const others = await prisma.timeEntry.count({
      where: { ...overlapping(request), id: { not: entry?.id } },
    });
    if (others) throw new ApiError(409, 'PUNCH_CONFLICT', 'These times overlap other time entries');

    await prisma.$transaction(async (tx) => {
      // Received times and flags describe the real punches, so a changed entry keeps them.
      const saved = entry
        ? await tx.timeEntry.update({ where: { id: entry.id }, data: { clockIn, clockOut, autoClosed: false } })
        : await tx.timeEntry.create({ data: { userId: staffId, clockIn, clockOut } });
      await tx.correctionRequest.update({ where: { id }, data: { ...decision, entryId: saved.id } });
    });
  });
}
