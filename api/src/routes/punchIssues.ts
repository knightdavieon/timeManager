import { Router } from 'express';
import { prisma } from '../db';
import { planPunch } from '../applyPunch';
import { ApiError } from '../errors';
import { parseFlags } from '../flags';
import { requireAuth, requireRole } from '../middleware/auth';
import { runExclusive } from '../queue';

async function findOpenIssue(id: string) {
  const issue = await prisma.kioskPunch.findUnique({ where: { id } });
  if (!issue || issue.status === 'applied') throw new ApiError(404, 'NOT_FOUND', 'Punch issue not found');
  if (issue.status !== 'open') throw new ApiError(409, 'ALREADY_DECIDED', 'This punch was already decided');
  return issue;
}

const decide = (id: string, status: 'approved' | 'rejected', decidedById: string) =>
  prisma.kioskPunch.update({ where: { id }, data: { status, decidedById, decidedAt: new Date() } });

export const punchIssuesRouter = Router();

punchIssuesRouter.use('/punch-issues', requireAuth, requireRole('owner'));

punchIssuesRouter.get('/punch-issues', async (_req, res, next) => {
  try {
    const issues = await prisma.kioskPunch.findMany({
      where: { status: { not: 'applied' } },
      orderBy: { punchedAt: 'asc' },
      include: { decidedBy: { select: { name: true } } },
    });
    const staff = await prisma.user.findMany({
      where: { id: { in: [...new Set(issues.map((i) => i.staffId))] } },
      select: { id: true, name: true },
    });
    const names = new Map(staff.map((s) => [s.id, s.name]));
    res.json(
      issues.map((i) => ({
        id: i.id,
        staffId: i.staffId,
        staffName: names.get(i.staffId) ?? 'Unknown',
        action: i.action,
        punchedAt: i.punchedAt,
        receivedAt: i.receivedAt,
        deviceId: i.deviceId,
        reason: i.reason,
        flags: parseFlags(i.flags),
        status: i.status,
        decidedBy: i.decidedBy?.name ?? null,
        decidedAt: i.decidedAt,
      })),
    );
  } catch (err) {
    next(err);
  }
});

punchIssuesRouter.post('/punch-issues/:id/approve', async (req, res, next) => {
  try {
    await runExclusive(async () => {
      const issue = await findOpenIssue(req.params.id);
      const staff = await prisma.user.findFirst({ where: { id: issue.staffId, role: 'staff' } });
      // A time still in the future cannot be applied yet either.
      const write = staff && issue.punchedAt <= new Date() ? await planPunch(issue) : null;
      if (!write) {
        throw new ApiError(409, 'PUNCH_CONFLICT', 'This punch does not fit the existing time entries');
      }
      await prisma.$transaction([write(), decide(issue.id, 'approved', req.user!.id)]);
    });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

punchIssuesRouter.post('/punch-issues/:id/reject', async (req, res, next) => {
  try {
    await runExclusive(async () => {
      const issue = await findOpenIssue(req.params.id);
      await decide(issue.id, 'rejected', req.user!.id);
    });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});
