import { Prisma, type DailyRate } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { ApiError } from '../errors';
import { requireAuth, requireRole } from '../middleware/auth';
import { centavos, getPaySettings, paySettingsSchema } from '../paySettings';
import { calendarDate } from '../validation';

const holidaySchema = z.object({
  date: calendarDate,
  name: z.string().trim().min(1).max(100),
  type: z.enum(['regular', 'special']),
});
const yearSchema = z.object({ year: z.string().regex(/^\d{4}$/, 'must be a year like 2026').optional() });
const rateSchema = z.object({ dailyRate: centavos.min(1), effectiveFrom: calendarDate });

const toRateDto = ({ id, staffId, dailyRate, effectiveFrom }: DailyRate) => ({ id, staffId, dailyRate, effectiveFrom });

async function assertStaff(id: string) {
  if (!(await prisma.user.count({ where: { id, role: 'staff' } }))) {
    throw new ApiError(404, 'NOT_FOUND', 'Staff member not found');
  }
}

/** Pay settings, holidays and daily rates. */
export const paySettingsRouter = Router();

paySettingsRouter.use(
  ['/pay-settings', '/holidays', '/staff/:id/rate', '/staff/:id/rates'],
  requireAuth,
  requireRole('owner'),
);

paySettingsRouter.get('/pay-settings', async (_req, res, next) => {
  try {
    res.json(await getPaySettings());
  } catch (err) {
    next(err);
  }
});

paySettingsRouter.put('/pay-settings', async (req, res, next) => {
  try {
    const data = paySettingsSchema.parse(req.body);
    await prisma.paySettings.create({ data });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

paySettingsRouter.get('/holidays', async (req, res, next) => {
  try {
    const { year } = yearSchema.parse(req.query);
    res.json(
      await prisma.holiday.findMany({ where: year ? { date: { startsWith: `${year}-` } } : {}, orderBy: { date: 'asc' } }),
    );
  } catch (err) {
    next(err);
  }
});

paySettingsRouter.post('/holidays', async (req, res, next) => {
  try {
    res.status(201).json(await prisma.holiday.create({ data: holidaySchema.parse(req.body) }));
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      next(new ApiError(400, 'VALIDATION_ERROR', 'date: already has a holiday'));
      return;
    }
    next(err);
  }
});

paySettingsRouter.delete('/holidays/:id', async (req, res, next) => {
  try {
    const { count } = await prisma.holiday.deleteMany({ where: { id: req.params.id } });
    if (!count) throw new ApiError(404, 'NOT_FOUND', 'Holiday not found');
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

paySettingsRouter.put('/staff/:id/rate', async (req, res, next) => {
  try {
    const data = rateSchema.parse(req.body);
    const staffId = req.params.id;
    await assertStaff(staffId);
    res.json(toRateDto(await prisma.dailyRate.create({ data: { ...data, staffId } })));
  } catch (err) {
    next(err);
  }
});

paySettingsRouter.get('/staff/:id/rates', async (req, res, next) => {
  try {
    const staffId = req.params.id;
    await assertStaff(staffId);
    const rates = await prisma.dailyRate.findMany({
      where: { staffId },
      orderBy: [{ effectiveFrom: 'asc' }, { id: 'asc' }],
    });
    res.json(rates.map(toRateDto));
  } catch (err) {
    next(err);
  }
});
