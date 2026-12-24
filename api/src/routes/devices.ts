import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { ApiError } from '../errors';
import { requireAuth, requireRole } from '../middleware/auth';
import { getPinKey } from '../pinKey';
import { newDeviceToken, newPairingCode, sha256 } from '../tokens';

const PAIRING_CODE_TTL_MS = 10 * 60 * 1000;

const pairSchema = z.object({
  code: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(100),
});

export const devicesRouter = Router();

// Called by the tablet, so it must stay above the owner-only guard.
devicesRouter.post('/devices/pair', async (req, res, next) => {
  try {
    const { code, name } = pairSchema.parse(req.body);
    const pinKey = await getPinKey(); // first, so that a failure here does not use up the code
    const now = new Date();
    // Claim the code in one conditional update so two tablets cannot both use it.
    const { count } = await prisma.pairingCode.updateMany({
      where: { codeHash: sha256(code), usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (count === 0) {
      const known = await prisma.pairingCode.findUnique({ where: { codeHash: sha256(code) } });
      if (!known) throw new ApiError(400, 'PAIRING_CODE_INVALID', 'Pairing code is incorrect');
      if (known.usedAt) throw new ApiError(400, 'PAIRING_CODE_USED', 'Pairing code was already used');
      throw new ApiError(400, 'PAIRING_CODE_EXPIRED', 'Pairing code has expired');
    }
    const deviceToken = newDeviceToken();
    await prisma.device.create({ data: { name, tokenHash: sha256(deviceToken), lastSeenAt: now } });
    res.status(201).json({ deviceToken, pinKey });
  } catch (err) {
    next(err);
  }
});

devicesRouter.use('/devices', requireAuth, requireRole('owner'));

devicesRouter.post('/devices/pairing-code', async (_req, res, next) => {
  try {
    // Old codes are kept so the tablet can be told "expired" or "used" rather than "incorrect".
    const code = newPairingCode();
    const expiresAt = new Date(Date.now() + PAIRING_CODE_TTL_MS);
    await prisma.pairingCode.create({ data: { codeHash: sha256(code), expiresAt } });
    res.status(201).json({ code, expiresAt: expiresAt.toISOString() });
  } catch (err) {
    next(err);
  }
});

devicesRouter.get('/devices', async (_req, res, next) => {
  try {
    const devices = await prisma.device.findMany({ orderBy: { createdAt: 'asc' } });
    res.json(
      devices.map((d) => ({
        id: d.id,
        name: d.name,
        createdAt: d.createdAt,
        lastSeenAt: d.lastSeenAt,
        revoked: d.revokedAt !== null,
        lastSyncAt: d.lastSyncAt,
        pendingCount: d.pendingCount,
      })),
    );
  } catch (err) {
    next(err);
  }
});

devicesRouter.delete('/devices/:id', async (req, res, next) => {
  try {
    const device = await prisma.device.findUnique({ where: { id: req.params.id } });
    if (!device) throw new ApiError(404, 'NOT_FOUND', 'Device not found');
    if (!device.revokedAt) {
      await prisma.device.update({ where: { id: device.id }, data: { revokedAt: new Date() } });
    }
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});
