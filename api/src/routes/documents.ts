import { Prisma } from '@prisma/client';
import express, { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  documentsFor,
  employmentSchema,
  getEmployment,
  listDocuments,
  listSignatures,
  parseDocumentType,
  publishDocument,
  publishSchema,
  setEmployment,
  signatureStatus,
  signDocument,
  signSchema,
  SIGNATURE_TOO_LARGE,
} from '../documents';
import { ApiError } from '../errors';
import { requireAuth, requireRole } from '../middleware/auth';
import { assertStaff } from '../staff';

// Room for a 200 KB image as base64 (a third larger) plus the name, address and JSON around it.
const parseJson = express.json({ limit: '300kb' });
const parseSignBody: RequestHandler = (req, res, next) => {
  parseJson(req, res, (err?: any) =>
    next(
      err?.type === 'entity.too.large'
        ? new ApiError(400, 'VALIDATION_ERROR', `signature: ${SIGNATURE_TOO_LARGE}`)
        : err,
    ),
  );
};

/** Mount before the app-wide JSON parser, whose 100kb limit would refuse the signature. */
export const signRouter = Router();

// The role is checked before the larger body is read.
signRouter.post('/me/documents/:type/sign', requireAuth, requireRole('staff'), parseSignBody, async (req, res, next) => {
  try {
    const type = parseDocumentType(req.params.type);
    await signDocument(req.user!.id, type, signSchema.parse(req.body));
    res.status(204).end();
  } catch (err) {
    if (err instanceof ApiError || err instanceof z.ZodError) return next(err);
    // Database errors can quote what was being saved, and this is someone's address and signature.
    const code = err instanceof Prisma.PrismaClientKnownRequestError ? err.code : 'unknown';
    next(new Error(`A signature could not be saved (${code})`));
  }
});

export const documentsRouter = Router();

const ownerOnly = [requireAuth, requireRole('owner')];
documentsRouter.use(['/documents', '/signatures', '/staff/:id/employment'], ownerOnly);
documentsRouter.use(['/me/documents', '/me/signatures'], requireAuth, requireRole('staff'));

documentsRouter.get('/documents', async (_req, res, next) => {
  try {
    res.json(await listDocuments());
  } catch (err) {
    next(err);
  }
});

documentsRouter.put('/documents/:type', async (req, res, next) => {
  try {
    const type = parseDocumentType(req.params.type);
    res.json(await publishDocument(type, publishSchema.parse(req.body)));
  } catch (err) {
    next(err);
  }
});

documentsRouter.get('/staff/:id/employment', async (req, res, next) => {
  try {
    await assertStaff(req.params.id);
    res.json(await getEmployment(req.params.id));
  } catch (err) {
    next(err);
  }
});

documentsRouter.put('/staff/:id/employment', async (req, res, next) => {
  try {
    const data = employmentSchema.parse(req.body);
    await assertStaff(req.params.id);
    res.json(await setEmployment(req.params.id, data));
  } catch (err) {
    next(err);
  }
});

documentsRouter.get('/signatures', async (req, res, next) => {
  try {
    const { staffId } = z.object({ staffId: z.string().min(1).optional() }).parse(req.query);
    res.json(await listSignatures(staffId));
  } catch (err) {
    next(err);
  }
});

documentsRouter.get('/signatures/status', async (_req, res, next) => {
  try {
    res.json(await signatureStatus());
  } catch (err) {
    next(err);
  }
});

documentsRouter.get('/me/documents', async (req, res, next) => {
  try {
    res.json(await documentsFor(req.user!));
  } catch (err) {
    next(err);
  }
});

documentsRouter.get('/me/signatures', async (req, res, next) => {
  try {
    res.json(await listSignatures(req.user!.id));
  } catch (err) {
    next(err);
  }
});
