import { Router } from 'express';
import type { TimeEntry } from '@prisma/client';
import { prisma } from '../db';
import { requireAuth, requireRole } from '../middleware/auth';
import { toTimeEntryDtos } from '../late';
import { overlapsRange, staffRangeSchema } from '../validation';

/**
 * Minutes inside the range, from completed entries only, rounded down once at the end.
 * Clipping to the range is what splits overnight work: each Manila day gets its own part.
 */
export function totalMinutes(
  entries: Pick<TimeEntry, 'clockIn' | 'clockOut'>[],
  { from, to }: { from?: Date; to?: Date },
): number {
  let ms = 0;
  for (const { clockIn, clockOut } of entries) {
    if (!clockOut) continue;
    const start = Math.max(clockIn.getTime(), from?.getTime() ?? -Infinity);
    const end = Math.min(clockOut.getTime(), to?.getTime() ?? Infinity);
    ms += Math.max(0, end - start);
  }
  return Math.floor(ms / 60_000);
}

export const timesheetRouter = Router();

timesheetRouter.get('/timesheet', requireAuth, requireRole('owner'), async (req, res, next) => {
  try {
    const query = staffRangeSchema.parse(req.query);
    const inQueryRange = overlapsRange(query);
    const staff = await prisma.user.findMany({
      where: {
        role: 'staff',
        ...(query.staffId
          ? { id: query.staffId }
          : { OR: [{ active: true }, { timeEntries: { some: inQueryRange } }] }),
      },
      orderBy: { name: 'asc' },
      include: { timeEntries: { where: inQueryRange, orderBy: { clockIn: 'asc' } } },
    });
    const entries = await toTimeEntryDtos(staff.flatMap((s) => s.timeEntries));
    res.json(
      staff.map((s) => ({
        staffId: s.id,
        name: s.name,
        entries: entries.filter((e) => e.userId === s.id),
        totalMinutes: totalMinutes(s.timeEntries, query),
      })),
    );
  } catch (err) {
    next(err);
  }
});
