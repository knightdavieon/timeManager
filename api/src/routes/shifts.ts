import { Router } from 'express';
import { z } from 'zod';
import {
  bulkCreate,
  bulkCreateSchema,
  bulkDelete,
  bulkDeleteSchema,
  bulkUpdate,
  bulkUpdateSchema,
  copyWeek,
  copyWeekSchema,
} from '../bulkShifts';
import { prisma } from '../db';
import { ApiError } from '../errors';
import { requireAuth, requireRole } from '../middleware/auth';
import { toShiftDto } from '../serialize';
import { inRange, isoDateTime, shiftNote, staffRangeSchema } from '../validation';

const createShiftSchema = z.object({
  staffId: z.string().min(1),
  start: isoDateTime,
  end: isoDateTime,
  note: shiftNote,
});
const updateShiftSchema = createShiftSchema
  .partial()
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'give at least one of staffId, start, end, note');

function assertEndAfterStart(start: Date, end: Date) {
  if (end <= start) throw new ApiError(400, 'VALIDATION_ERROR', 'end: must be after start');
}

async function assertCanBeScheduled(staffId: string) {
  const staff = await prisma.user.findFirst({ where: { id: staffId, role: 'staff', active: true } });
  if (!staff) throw new ApiError(400, 'VALIDATION_ERROR', 'staffId: must be an active staff member');
}

async function findShift(id: string) {
  const shift = await prisma.shift.findUnique({ where: { id } });
  if (!shift) throw new ApiError(404, 'NOT_FOUND', 'Shift not found');
  return shift;
}

export const shiftsRouter = Router();

shiftsRouter.use('/shifts', requireAuth);

shiftsRouter.get('/shifts', async (req, res, next) => {
  try {
    const query = staffRangeSchema.parse(req.query);
    // Anyone who is not an owner sees only their own shifts, whatever staffId they send.
    const staffId = req.user!.role === 'owner' ? query.staffId : req.user!.id;
    const shifts = await prisma.shift.findMany({
      where: { staffId, start: inRange(query) },
      orderBy: { start: 'asc' },
    });
    res.json(shifts.map(toShiftDto));
  } catch (err) {
    next(err);
  }
});

shiftsRouter.post('/shifts', requireRole('owner'), async (req, res, next) => {
  try {
    const data = createShiftSchema.parse(req.body);
    assertEndAfterStart(data.start, data.end);
    await assertCanBeScheduled(data.staffId);
    res.status(201).json(toShiftDto(await prisma.shift.create({ data })));
  } catch (err) {
    next(err);
  }
});

shiftsRouter.put('/shifts/:id', requireRole('owner'), async (req, res, next) => {
  try {
    const data = updateShiftSchema.parse(req.body);
    const shift = await findShift(String(req.params.id));
    assertEndAfterStart(data.start ?? shift.start, data.end ?? shift.end);
    // Shifts of since-deactivated staff stay editable; only a reassignment is checked.
    if (data.staffId && data.staffId !== shift.staffId) await assertCanBeScheduled(data.staffId);
    res.json(toShiftDto(await prisma.shift.update({ where: { id: shift.id }, data })));
  } catch (err) {
    next(err);
  }
});

shiftsRouter.delete('/shifts/:id', requireRole('owner'), async (req, res, next) => {
  try {
    const shift = await findShift(String(req.params.id));
    await prisma.shift.delete({ where: { id: shift.id } });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

shiftsRouter.post('/shifts/bulk', requireRole('owner'), async (req, res, next) => {
  try {
    res.json(await bulkCreate(bulkCreateSchema.parse(req.body)));
  } catch (err) {
    next(err);
  }
});

shiftsRouter.post('/shifts/copy-week', requireRole('owner'), async (req, res, next) => {
  try {
    res.json(await copyWeek(copyWeekSchema.parse(req.body)));
  } catch (err) {
    next(err);
  }
});

shiftsRouter.post('/shifts/bulk-update', requireRole('owner'), async (req, res, next) => {
  try {
    res.json(await bulkUpdate(bulkUpdateSchema.parse(req.body)));
  } catch (err) {
    next(err);
  }
});

shiftsRouter.post('/shifts/bulk-delete', requireRole('owner'), async (req, res, next) => {
  try {
    res.json(await bulkDelete(bulkDeleteSchema.parse(req.body)));
  } catch (err) {
    next(err);
  }
});
