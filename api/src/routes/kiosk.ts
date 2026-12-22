import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { requireDevice } from '../middleware/device';
import { punch } from '../punch';

const punchSchema = z.object({ staffId: z.string().min(1), pin: z.string() });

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
    const { staffId, pin } = punchSchema.parse(req.body);
    res.json(await punch(req.device!.id, staffId, pin));
  } catch (err) {
    next(err);
  }
});
