import type { KioskPunch } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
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

/** `action` is the owner's answer for an unanswered punch; it replaces the one on the record. */
const decide = (id: string, status: 'approved' | 'rejected', decidedById: string, action?: string) =>
  prisma.kioskPunch.update({ where: { id }, data: { status, decidedById, decidedAt: new Date(), action } });

const answer = z.enum(['in', 'out']);
const answerSchema = z.object({ action: answer });
const optionalAnswerSchema = z.object({ action: answer.nullish() });

/** The action to approve a punch with: the owner's answer if it needs one, else its own. */
function actionFor(issue: KioskPunch, body: unknown): string {
  if (issue.action === 'unknown') return answerSchema.parse(body).action;
  // Answered in an earlier try that did not fit: the owner may still change that answer.
  if (issue.reason === 'NO_ACTION') return optionalAnswerSchema.parse(body).action ?? issue.action;
  return issue.action;
}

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
      const action = actionFor(issue, req.body ?? {});
      // Saved on its own, so that the answer is kept even if the punch turns out not to fit.
      if (issue.reason === 'NO_ACTION' && action !== issue.action) {
        await prisma.kioskPunch.update({ where: { id: issue.id }, data: { action } });
      }
      const staff = await prisma.user.findFirst({ where: { id: issue.staffId, role: 'staff' } });
      const now = new Date();
      const findOut = (after: Date, until: Date) =>
        prisma.kioskPunch.findFirst({
          where: {
            staffId: issue.staffId,
            action: 'out',
            status: 'open',
            punchedAt: { gt: after, lte: until < now ? until : now },
          },
          orderBy: { punchedAt: 'asc' },
        });
      // A time still in the future cannot be applied yet either.
      const plan = staff && issue.punchedAt <= now ? await planPunch({ ...issue, action }, findOut) : null;
      if (!plan || 'held' in plan) {
        throw new ApiError(409, 'PUNCH_CONFLICT', 'This punch does not fit the existing time entries');
      }
      const by = req.user!.id;
      await prisma.$transaction([
        plan.write(),
        decide(issue.id, 'approved', by, action),
        ...(plan.pairedOut ? [decide(plan.pairedOut.id, 'approved', by)] : []),
      ]);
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
