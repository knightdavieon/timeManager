import { Router } from 'express';
import { hideErrorDetails } from '../errors';
import { requireAuth, requireRole } from '../middleware/auth';
import { getPersonal, personalSchema, setPersonal } from '../personal';
import { assertStaff } from '../staff';

/** The only responses with personal details, apart from the applications (hiring.ts). */
export const personalRouter = Router();

personalRouter.get('/me/personal', requireAuth, async (req, res, next) => {
  try {
    res.json(await getPersonal(req.user!.id));
  } catch (err) {
    next(err);
  }
});

personalRouter.use('/staff/:id/personal', requireAuth, requireRole('owner'));

personalRouter.get('/staff/:id/personal', async (req, res, next) => {
  try {
    await assertStaff(req.params.id);
    res.json(await getPersonal(req.params.id));
  } catch (err) {
    next(err);
  }
});

personalRouter.put('/staff/:id/personal', async (req, res, next) => {
  try {
    const data = personalSchema.parse(req.body);
    await assertStaff(req.params.id);
    res.json(await setPersonal(req.params.id, data));
  } catch (err) {
    next(err);
  }
});

personalRouter.use(hideErrorDetails('A personal details request failed'));
