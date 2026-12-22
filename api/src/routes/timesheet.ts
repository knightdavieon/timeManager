import { Router } from 'express';
import type { TimeEntry } from '@prisma/client';
import { prisma } from '../db';
import { requireAuth, requireRole } from '../middleware/auth';
import { toTimeEntryDto } from '../serialize';
import { inRange, staffRangeSchema } from '../validation';

/** Completed entries only, rounded down once at the end. Open entries add nothing. */
export function totalMinutes(entries: Pick<TimeEntry, 'clockIn' | 'clockOut'>[]): number {
  const ms = entries.reduce((sum, e) => sum + (e.clockOut ? e.clockOut.getTime() - e.clockIn.getTime() : 0), 0);
  return Math.floor(ms / 60_000);
}

export const timesheetRouter = Router();

timesheetRouter.get('/timesheet', requireAuth, requireRole('owner'), async (req, res, next) => {
  try {
    const query = staffRangeSchema.parse(req.query);
    const clockIn = inRange(query);
    const staff = await prisma.user.findMany({
      where: {
        role: 'staff',
        ...(query.staffId
          ? { id: query.staffId }
          : { OR: [{ active: true }, { timeEntries: { some: { clockIn } } }] }),
      },
      orderBy: { name: 'asc' },
      include: { timeEntries: { where: { clockIn }, orderBy: { clockIn: 'asc' } } },
    });
    res.json(
      staff.map((s) => ({
        staffId: s.id,
        name: s.name,
        entries: s.timeEntries.map(toTimeEntryDto),
        totalMinutes: totalMinutes(s.timeEntries),
      })),
    );
  } catch (err) {
    next(err);
  }
});
