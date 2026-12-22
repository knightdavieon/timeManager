import type { RequestHandler } from 'express';
import type { Device } from '@prisma/client';
import { prisma } from '../db';
import { ApiError } from '../errors';
import { sha256 } from '../tokens';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      device?: Device;
    }
  }
}

/** Requires the X-Device-Token of a paired, non-revoked device. */
export const requireDevice: RequestHandler = async (req, _res, next) => {
  try {
    const token = req.header('x-device-token');
    const device = token ? await prisma.device.findUnique({ where: { tokenHash: sha256(token) } }) : null;
    if (!device) throw new ApiError(401, 'DEVICE_NOT_PAIRED', 'This device is not paired');
    if (device.revokedAt) throw new ApiError(401, 'DEVICE_REVOKED', 'This device has been revoked');
    req.device = await prisma.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
    next();
  } catch (err) {
    next(err);
  }
};
