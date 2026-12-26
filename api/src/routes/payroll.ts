import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  decideRestDay, decideShortTime, parseCutoff, payrollCsv, payrollReport, restDayDecisionSchema, shortDecisionSchema,
} from '../payroll';

export const payrollRouter = Router();

payrollRouter.use('/payroll', requireAuth, requireRole('owner'));

payrollRouter.get('/payroll', async (req, res, next) => {
  try {
    const { cutoff, rules } = await parseCutoff(req.query);
    res.json(await payrollReport(cutoff, rules));
  } catch (err) {
    next(err);
  }
});

payrollRouter.get('/payroll/export', async (req, res, next) => {
  try {
    const { cutoff, rules } = await parseCutoff(req.query);
    const csv = await payrollCsv(cutoff, rules);
    res.attachment(`hours-${cutoff.from}-to-${cutoff.to}.csv`);
    res.type('text/csv').send(csv);
  } catch (err) {
    next(err);
  }
});

payrollRouter.post('/payroll/short-decisions', async (req, res, next) => {
  try {
    await decideShortTime(shortDecisionSchema.parse(req.body), req.user!.id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

payrollRouter.post('/payroll/rest-day-decisions', async (req, res, next) => {
  try {
    await decideRestDay(restDayDecisionSchema.parse(req.body), req.user!.id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});
