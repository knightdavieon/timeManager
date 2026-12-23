import express, { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { ApiError } from '../errors';
import { requireAuth, requireRole } from '../middleware/auth';

const LOGO_ID = 'logo'; // there is only ever one row
const MAX_LOGO_BYTES = 1024 * 1024;

const logoSchema = z.object({ contentType: z.enum(['image/png', 'image/jpeg']), data: z.string().min(1) });

const invalid = (message: string) => new ApiError(400, 'LOGO_INVALID', message);
const tooLarge = () => new ApiError(400, 'LOGO_TOO_LARGE', 'The logo must be at most 1 MB');

// Room for a 1 MB image as base64 (a third larger) plus the JSON around it.
const parseJson = express.json({ limit: '1500kb' });
const parseLogoBody: RequestHandler = (req, res, next) => {
  parseJson(req, res, (err?: any) => next(err?.type === 'entity.too.large' ? tooLarge() : err));
};

/** The type the bytes really are: the format's opening bytes and its end marker, or null. */
function detectType(image: Buffer): 'image/png' | 'image/jpeg' | null {
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  if (image.subarray(0, 8).equals(png) && image.toString('latin1', 12, 16) === 'IHDR' && image.includes('IEND')) {
    return 'image/png';
  }
  if (image.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) && image.includes(Buffer.from('ffd9', 'hex'))) {
    return 'image/jpeg';
  }
  return null;
}

/** Mount before the app-wide JSON parser, whose 100kb limit would refuse the upload. */
export const logoRouter = Router();

logoRouter.get('/branding/logo', async (_req, res, next) => {
  try {
    const logo = await prisma.logo.findUnique({ where: { id: LOGO_ID } });
    if (!logo) throw new ApiError(404, 'NOT_FOUND', 'No logo has been set');
    // no-cache: browsers may keep it, but must check for a replaced logo each time (ETag).
    res.set({ 'Content-Type': logo.contentType, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.send(Buffer.from(logo.data));
  } catch (err) {
    next(err);
  }
});

// The role is checked before the larger body is read.
logoRouter.put('/settings/logo', requireAuth, requireRole('owner'), parseLogoBody, async (req, res, next) => {
  try {
    const body = logoSchema.safeParse(req.body);
    if (!body.success) throw invalid('Send contentType image/png or image/jpeg, and data as base64');
    const { contentType } = body.data;
    const data = Buffer.from(body.data.data, 'base64');
    // Node ignores bad characters, so compare with a re-encoding to catch them.
    if (data.toString('base64') !== body.data.data) throw invalid('data is not valid base64');
    if (data.length > MAX_LOGO_BYTES) throw tooLarge();
    if (detectType(data) !== contentType) throw invalid('The file is not a valid image of the stated type');
    await prisma.logo.upsert({
      where: { id: LOGO_ID },
      create: { id: LOGO_ID, contentType, data },
      update: { contentType, data },
    });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

logoRouter.delete('/settings/logo', requireAuth, requireRole('owner'), async (_req, res, next) => {
  try {
    await prisma.logo.deleteMany();
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});
