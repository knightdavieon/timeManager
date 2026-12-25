import { Router } from 'express';
import { decideCorrection, findCorrectedEntry } from '../corrections';
import { prisma } from '../db';
import { decideLeave } from '../leave';
import { requireAuth, requireRole } from '../middleware/auth';

const names = { staff: { select: { name: true } }, decidedBy: { select: { name: true } } };

/** Owner review of the correction and leave requests filed on the kiosk. */
export const requestsRouter = Router();

requestsRouter.use(['/corrections', '/leave'], requireAuth, requireRole('owner'));

requestsRouter.get('/corrections', async (_req, res, next) => {
  try {
    const requests = await prisma.correctionRequest.findMany({ orderBy: { createdAt: 'asc' }, include: names });
    const list = [];
    for (const r of requests) {
      // Until it is decided, show the entry that approving it now would change.
      const entry = r.status === 'open' ? await findCorrectedEntry(r) : null;
      list.push({
        id: r.id,
        staffId: r.staffId,
        staffName: r.staff.name,
        date: r.date,
        clockIn: r.clockIn,
        clockOut: r.clockOut,
        originalClockIn: entry ? entry.clockIn : r.originalClockIn,
        originalClockOut: entry ? entry.clockOut : r.originalClockOut,
        reason: r.reason,
        status: r.status,
        createdAt: r.createdAt,
        decidedBy: r.decidedBy?.name ?? null,
        decidedAt: r.decidedAt,
      });
    }
    res.json(list);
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

for (const [path, decide] of [['corrections', decideCorrection], ['leave', decideLeave]] as const) {
  for (const [verb, status] of [['approve', 'approved'], ['reject', 'rejected']] as const) {
    requestsRouter.post(`/${path}/:id/${verb}`, async (req, res, next) => {
      try {
        await decide(req.params.id, status, req.user!.id);
        res.status(204).end();
      } catch (err) {
        next(err);
      }
    });
  }
}
