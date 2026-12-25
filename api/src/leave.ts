import { z } from 'zod';
import { prisma } from './db';
import { ApiError } from './errors';
import { checkKioskPin } from './pin';
import { runExclusive } from './queue';
import { calendarDate, requestReason } from './validation';

export const leaveSchema = z
  .object({
    staffId: z.string().min(1),
    pin: z.string(),
    fromDate: calendarDate,
    toDate: calendarDate,
    reason: requestReason,
  })
  .refine((b) => b.fromDate <= b.toDate, { path: ['toDate'], error: 'must not be before fromDate' });

export function fileLeave(deviceId: string, body: z.infer<typeof leaveSchema>): Promise<{ id: string }> {
  return runExclusive(async () => {
    const { staffId, pin, ...request } = body;
    await checkKioskPin(deviceId, staffId, pin);
    return prisma.leaveRequest.create({
      data: { ...request, staffId, deviceId, createdAt: new Date() },
      select: { id: true },
    });
  });
}

export async function decideLeave(id: string, status: 'approved' | 'rejected', decidedById: string): Promise<void> {
  // Still-open check in the update itself, so two decisions at once cannot both count.
  const { count } = await prisma.leaveRequest.updateMany({
    where: { id, status: 'open' },
    data: { status, decidedById, decidedAt: new Date() },
  });
  if (count) return;
  if (await prisma.leaveRequest.count({ where: { id } })) {
    throw new ApiError(409, 'ALREADY_DECIDED', 'This request was already decided');
  }
  throw new ApiError(404, 'NOT_FOUND', 'Leave request not found');
}
