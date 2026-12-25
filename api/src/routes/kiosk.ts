import { Router } from 'express';
import { z } from 'zod';
import { correctionSchema, fileCorrection } from '../corrections';
import { prisma } from '../db';
import { fileLeave, leaveSchema } from '../leave';
import { requireDevice } from '../middleware/device';
import { getPinKey } from '../pinKey';
import { punch } from '../punch';
import { syncPunches, syncSchema } from '../sync';
import { punchId } from '../validation';

const punchSchema = z.object({ staffId: z.string().min(1), pin: z.string(), id: punchId.optional() });

export const kioskRouter = Router();

kioskRouter.use('/kiosk', requireDevice);

kioskRouter.get('/kiosk/staff', async (_req, res, next) => {
  try {
    const staff = await prisma.user.findMany({
      where: { role: 'staff', active: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    res.json(staff);
  } catch (err) {
    next(err);
  }
});

kioskRouter.get('/kiosk/who-is-in', async (_req, res, next) => {
  try {
    const entries = await prisma.timeEntry.findMany({
      // Deactivated staff are hidden from the kiosk, even with an entry left open.
      where: { clockOut: null, user: { active: true } },
      select: { clockIn: true, user: { select: { name: true } } },
      orderBy: { clockIn: 'asc' },
    });
    res.json(entries.map((e) => ({ name: e.user.name, since: e.clockIn })));
  } catch (err) {
    next(err);
  }
});

kioskRouter.post('/kiosk/punch', async (req, res, next) => {
  try {
    const { staffId, pin, id } = punchSchema.parse(req.body);
    res.json(await punch(req.device!.id, staffId, pin, id?.toLowerCase()));
  } catch (err) {
    next(err);
  }
});

kioskRouter.get('/kiosk/config', async (_req, res, next) => {
  try {
    res.json({ pinKey: await getPinKey(), serverTime: new Date() });
  } catch (err) {
    next(err);
  }
});

kioskRouter.post('/kiosk/punches/sync', async (req, res, next) => {
  try {
    const receivedAt = new Date(); // taken here, so waiting in the queue does not count
    res.json(await syncPunches(req.device!.id, syncSchema.parse(req.body), receivedAt));
  } catch (err) {
    next(err);
  }
});

kioskRouter.post('/kiosk/corrections', async (req, res, next) => {
  try {
    res.status(201).json(await fileCorrection(req.device!.id, correctionSchema.parse(req.body)));
  } catch (err) {
    next(err);
  }
});

kioskRouter.post('/kiosk/leave', async (req, res, next) => {
  try {
    res.status(201).json(await fileLeave(req.device!.id, leaveSchema.parse(req.body)));
  } catch (err) {
    next(err);
  }
});
