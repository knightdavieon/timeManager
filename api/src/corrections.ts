import type { CorrectionRequest, TimeEntry } from '@prisma/client';
import { z } from 'zod';
import { closeDueEntries } from './autoClose';
import { prisma } from './db';
import { ApiError } from './errors';
import { inCurrentCutoff, manilaDate, nextManilaMidnight, toManilaDate } from './manila';
import { getPaySettings } from './paySettings';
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
    const { cutoffDay } = await getPaySettings();
    if (!inCurrentCutoff(request.date, now, cutoffDay)) {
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

const overlapping = ({ clockIn, clockOut }: Requested) => ({
  clockIn: { lt: clockOut },
  OR: [{ clockOut: null }, { clockOut: { gt: clockIn } }],
});

/** The entries the owner may replace: the person's that began on that date or overlap the requested times. */
export function findDayEntries(request: Requested): Promise<TimeEntry[]> {
  const from = manilaDate(request.date);
  return prisma.timeEntry.findMany({
    where: {
      userId: request.staffId,
      OR: [{ clockIn: { gte: from, lt: nextManilaMidnight(from) } }, overlapping(request)],
    },
    orderBy: { clockIn: 'asc' },
  });
}

type Times = Pick<TimeEntry, 'clockIn' | 'clockOut'>;

/** The old values of what an approved request replaced, earliest first. */
export function replacedTimes(request: CorrectionRequest & { replacedEntries: Times[] }): Times[] {
  if (request.status !== 'approved') return [];
  if (request.replacedEntries.length) {
    return request.replacedEntries.map(({ clockIn, clockOut }) => ({ clockIn, clockOut }));
  }
  // Approved by a build that replaced at most one entry and kept its values on the request.
  const { originalClockIn, originalClockOut } = request;
  return originalClockIn ? [{ clockIn: originalClockIn, clockOut: originalClockOut }] : [];
}

const approvalSchema = z.object({ replaceEntryIds: z.array(z.string()) });

async function findOpenRequest(id: string): Promise<CorrectionRequest> {
  const request = await prisma.correctionRequest.findUnique({ where: { id } });
  if (!request) throw new ApiError(404, 'NOT_FOUND', 'Correction request not found');
  if (request.status !== 'open') throw new ApiError(409, 'ALREADY_DECIDED', 'This request was already decided');
  return request;
}

export function rejectCorrection(id: string, decidedById: string): Promise<void> {
  return runExclusive(async () => {
    await findOpenRequest(id);
    await prisma.correctionRequest.update({
      where: { id },
      data: { status: 'rejected', decidedById, decidedAt: new Date() },
    });
  });
}

/** Replaces the entries the owner chose by one with the requested times, or changes nothing. */
export function approveCorrection(id: string, decidedById: string, body: unknown): Promise<void> {
  return runExclusive(async () => {
    const request = await findOpenRequest(id);
    const chosen = new Set(approvalSchema.parse(body).replaceEntryIds);
    const now = new Date();
    await closeDueEntries(now, request.staffId);

    const replaced = (await findDayEntries(request)).filter((e) => chosen.has(e.id));
    if (replaced.length !== chosen.size) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'replaceEntryIds: must be records listed in dayEntries');
    }
    const ids = [...chosen];
    const { staffId, clockIn, clockOut } = request;
    const others = await prisma.timeEntry.count({
      where: { ...overlapping(request), userId: staffId, id: { notIn: ids } },
    });
    if (others) throw new ApiError(409, 'PUNCH_CONFLICT', 'These times overlap a record that was not chosen');

    const earliest = replaced.at(0);
    await prisma.$transaction(async (tx) => {
      await tx.replacedEntry.createMany({
        data: replaced.map(({ userId: _sameAsRequest, ...values }) => ({ ...values, requestId: id })),
      });
      await tx.timeEntry.deleteMany({ where: { id: { in: ids } } });
      const saved = await tx.timeEntry.create({ data: { userId: staffId, clockIn, clockOut } });
      await tx.correctionRequest.update({
        where: { id },
        data: {
          status: 'approved',
          decidedById,
          decidedAt: now,
          entryId: saved.id,
          originalClockIn: earliest?.clockIn,
          originalClockOut: earliest?.clockOut,
          originalAutoClosed: earliest?.autoClosed,
        },
      });
    });
  });
}
