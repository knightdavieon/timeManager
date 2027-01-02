import type { EmployeeApplication, EmployeeLink } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { hashPassword, passwordSchema, pinSchema } from '../auth';
import { prisma } from '../db';
import { ApiError, hideErrorDetails, isUniqueViolation } from '../errors';
import {
  checkEmailFree, checkEmployeeLink, checkToken, emailTaken, findEmployeeLink, linkToken, newLink,
} from '../links';
import { requireAuth, requireRole } from '../middleware/auth';
import { centavos } from '../paySettings';
import { personalFields } from '../personal';
import { runAccountJob } from '../queue';
import { toUserDto } from '../serialize';
import { calendarDate, emailAddress, personName } from '../validation';

const MAX_TAKEN_EMAILS = 10;

const linkSchema = z.object({
  label: z.string().trim().max(100).nullish().transform((l) => l || null),
});
const joinSchema = z.object({
  token: linkToken,
  requestId: z.string().min(1).max(100),
  name: personName,
  email: emailAddress,
  password: passwordSchema,
  pin: pinSchema,
  ...personalFields,
});
const approveSchema = z.object({
  position: z.string().trim().min(1).max(100),
  startDate: calendarDate,
  employmentType: z.enum(['probationary', 'regular', 'part-time']),
  dailyRate: centavos.min(1),
});

/** Everything about the person in an application. Cleared once it is decided. */
const ERASED = {
  name: null, email: null, passwordHash: null, pinHash: null,
  phone: null, address: null, emergencyName: null, emergencyPhone: null,
};

function linkStatus(link: EmployeeLink & { application: Pick<EmployeeApplication, 'status'> | null }) {
  if (link.application) return link.application.status; // waiting, approved or rejected
  if (link.cancelledAt) return 'cancelled';
  return link.expiresAt <= new Date() ? 'expired' : 'open';
}

/** Employee links, the form behind them, and what owners do with the forms sent. */
export const hiringRouter = Router();

// ---- Without a login ----

hiringRouter.post('/links/check', async (req, res, next) => {
  try {
    const { token } = z.object({ token: linkToken }).parse(req.body);
    await checkToken(token, req.ip ?? 'unknown');
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

hiringRouter.post('/join', async (req, res, next) => {
  try {
    const { token, requestId, password, pin, ...person } = joinSchema.parse(req.body);
    const address = req.ip ?? 'unknown';
    /** The link if the form may be sent, or null if this same form was sent before. */
    const findUsable = async () => {
      const link = await findEmployeeLink(token, address);
      if (link.application?.requestId === requestId) return null;
      checkEmployeeLink(link);
      return link;
    };
    if (await findUsable()) { // before the slow hashes, and again below
      const [passwordHash, pinHash] = await Promise.all([hashPassword(password), hashPassword(pin)]);
      await runAccountJob(async () => {
        const link = await findUsable();
        if (!link) return;
        try {
          await checkEmailFree(person.email);
        } catch (err) {
          const takenEmails = link.takenEmails + 1;
          const cancelledAt = takenEmails >= MAX_TAKEN_EMAILS ? new Date() : null;
          if (err instanceof ApiError) {
            await prisma.employeeLink.update({ where: { id: link.id }, data: { takenEmails, cancelledAt } });
          }
          throw err;
        }
        await prisma.employeeApplication.create({
          data: { ...person, linkId: link.id, requestId, passwordHash, pinHash, sentAt: new Date() },
        });
      });
    }
    res.status(201).end();
  } catch (err) {
    next(err);
  }
});

// ---- Owners ----

hiringRouter.use(['/employee-links', '/applications'], requireAuth, requireRole('owner'));

hiringRouter.post('/employee-links', async (req, res, next) => {
  try {
    const { label } = linkSchema.parse(req.body ?? {});
    const { token, data } = newLink();
    const { id, expiresAt } = await prisma.employeeLink.create({ data: { ...data, label, createdById: req.user!.id } });
    res.status(201).json({ id, token, expiresAt });
  } catch (err) {
    next(err);
  }
});

hiringRouter.get('/employee-links', async (_req, res, next) => {
  try {
    const links = await prisma.employeeLink.findMany({
      orderBy: { createdAt: 'desc' },
      include: { createdBy: { select: { name: true } }, application: { select: { status: true } } },
    });
    res.json(
      links.map((l) => ({
        id: l.id,
        label: l.label,
        createdBy: l.createdBy.name,
        createdAt: l.createdAt,
        expiresAt: l.expiresAt,
        status: linkStatus(l),
      })),
    );
  } catch (err) {
    next(err);
  }
});

hiringRouter.delete('/employee-links/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    await runAccountJob(async () => {
      const link = await prisma.employeeLink.findUnique({ where: { id }, include: { application: true } });
      if (!link) throw new ApiError(404, 'NOT_FOUND', 'Link not found');
      if (link.application) throw new ApiError(409, 'ALREADY_DECIDED', 'The form was already filled in');
      if (!link.cancelledAt) await prisma.employeeLink.update({ where: { id }, data: { cancelledAt: new Date() } });
    });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

hiringRouter.get('/applications', async (_req, res, next) => {
  try {
    const waiting = await prisma.employeeApplication.findMany({
      where: { status: 'waiting' },
      orderBy: { sentAt: 'asc' },
      include: { link: { select: { label: true } } },
    });
    res.json(
      waiting.map((a) => ({
        id: a.id,
        label: a.link.label,
        name: a.name,
        email: a.email,
        phone: a.phone,
        address: a.address,
        emergencyName: a.emergencyName,
        emergencyPhone: a.emergencyPhone,
        sentAt: a.sentAt,
      })),
    );
  } catch (err) {
    next(err);
  }
});

async function findWaiting(id: string): Promise<EmployeeApplication> {
  const application = await prisma.employeeApplication.findUnique({ where: { id } });
  if (!application) throw new ApiError(404, 'NOT_FOUND', 'Application not found');
  if (application.status !== 'waiting') throw new ApiError(409, 'ALREADY_DECIDED', 'This was already decided');
  return application;
}

hiringRouter.post('/applications/:id/approve', async (req, res, next) => {
  try {
    const { dailyRate, ...job } = approveSchema.parse(req.body);
    const user = await runAccountJob(async () => {
      const { id, name, email, passwordHash, pinHash, ...a } = await findWaiting(req.params.id);
      const { phone, address, emergencyName, emergencyPhone } = a;
      return prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          // A waiting application always has these.
          data: { name: name!, email: email!, passwordHash: passwordHash!, pinHash, role: 'staff' },
        });
        const staffId = created.id;
        await tx.personalDetails.create({ data: { staffId, phone, address, emergencyName, emergencyPhone } });
        await tx.employmentDetails.create({ data: { staffId, ...job } });
        await tx.dailyRate.create({ data: { staffId, dailyRate, effectiveFrom: job.startDate } });
        await tx.employeeApplication.update({
          where: { id },
          data: { ...ERASED, status: 'approved', decidedById: req.user!.id, decidedAt: new Date(), userId: staffId },
        });
        return created;
      });
    });
    res.json(toUserDto(user));
  } catch (err) {
    next(isUniqueViolation(err) ? emailTaken() : err);
  }
});

hiringRouter.post('/applications/:id/reject', async (req, res, next) => {
  try {
    await runAccountJob(async () => {
      const { id } = await findWaiting(req.params.id);
      await prisma.employeeApplication.update({
        where: { id },
        data: { ...ERASED, status: 'rejected', decidedById: req.user!.id, decidedAt: new Date() },
      });
    });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

hiringRouter.use(hideErrorDetails('An employee link or application request failed'));
