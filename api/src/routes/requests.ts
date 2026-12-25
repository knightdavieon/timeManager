import { Router } from 'express';
import { approveCorrection, findDayEntries, rejectCorrection, replacedTimes } from '../corrections';
import { prisma } from '../db';
import { toTimeEntryDtos } from '../late';
import { decideLeave } from '../leave';
import { requireAuth, requireRole } from '../middleware/auth';

const names = { staff: { select: { name: true } }, decidedBy: { select: { name: true } } };

/** Owner review of the correction and leave requests filed on the kiosk. */
export const requestsRouter = Router();

requestsRouter.use(['/corrections', '/leave'], requireAuth, requireRole('owner'));

requestsRouter.get('/corrections', async (_req, res, next) => {
  try {
    const requests = await prisma.correctionRequest.findMany({
      orderBy: { createdAt: 'asc' },
      include: { ...names, replacedEntries: { orderBy: { clockIn: 'asc' } } },
    });
    const dayEntries = await Promise.all(requests.map(findDayEntries));
    // Requests can share entries, so each one is worked out once.
    const unique = new Map(dayEntries.flat().map((e) => [e.id, e]));
    const dtos = new Map((await toTimeEntryDtos([...unique.values()])).map((e) => [e.id, e]));
    res.json(
      requests.map((r, i) => {
        const replacedEntries = replacedTimes(r);
        return {
          id: r.id,
          staffId: r.staffId,
          staffName: r.staff.name,
          date: r.date,
          clockIn: r.clockIn,
          clockOut: r.clockOut,
          originalClockIn: replacedEntries[0]?.clockIn ?? null,
          originalClockOut: replacedEntries[0]?.clockOut ?? null,
          dayEntries: dayEntries[i].map((e) => dtos.get(e.id)),
          replacedEntries,
          reason: r.reason,
          status: r.status,
          createdAt: r.createdAt,
          decidedBy: r.decidedBy?.name ?? null,
          decidedAt: r.decidedAt,
        };
      }),
    );
  } catch (err) {
    next(err);
  }
});

requestsRouter.get('/leave', async (_req, res, next) => {
  try {
    const requests = await prisma.leaveRequest.findMany({ orderBy: { createdAt: 'asc' }, include: names });
    res.json(
      requests.map((r) => ({
        id: r.id,
        staffId: r.staffId,
        staffName: r.staff.name,
        fromDate: r.fromDate,
        toDate: r.toDate,
        reason: r.reason,
        status: r.status,
        createdAt: r.createdAt,
        decidedBy: r.decidedBy?.name ?? null,
        decidedAt: r.decidedAt,
      })),
    );
  } catch (err) {
    next(err);
  }
});

const decisions: Record<string, (id: string, ownerId: string, body: unknown) => Promise<void>> = {
  'corrections/:id/approve': approveCorrection,
  'corrections/:id/reject': rejectCorrection,
  'leave/:id/approve': (id, ownerId) => decideLeave(id, 'approved', ownerId),
  'leave/:id/reject': (id, ownerId) => decideLeave(id, 'rejected', ownerId),
};

for (const [path, decide] of Object.entries(decisions)) {
  requestsRouter.post<{ id: string }>(`/${path}`, async (req, res, next) => {
    try {
      await decide(req.params.id, req.user!.id, req.body ?? {});
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });
}
