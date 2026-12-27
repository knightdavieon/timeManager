import { createHash } from 'node:crypto';
import type { DocumentSignature, DocumentVersion, User } from '@prisma/client';
import { z } from 'zod';
import { prisma } from './db';
import { ApiError } from './errors';
import { toManilaDate } from './manila';
import { isPng } from './png';
import { runExclusive } from './queue';
import { STARTING_TEXTS } from './startingTexts';
import { calendarDate } from './validation';

export const DOCUMENT_TYPES = ['contract', 'nda'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export function parseDocumentType(type: string): DocumentType {
  const known = DOCUMENT_TYPES.find((t) => t === type);
  if (!known) throw new ApiError(404, 'NOT_FOUND', 'Document not found');
  return known;
}

/**
 * The oldest version a signature must be on to count: the last one published with "sign again", or
 * else the first. Null if the document is not published.
 */
export function requiredVersion(
  versions: Pick<DocumentVersion, 'type' | 'version' | 'requireResign'>[],
  type: DocumentType,
): number | null {
  const own = versions.filter((v) => v.type === type);
  if (!own.length) return null;
  return Math.max(1, ...own.filter((v) => v.requireResign).map((v) => v.version));
}

const currentVersion = (type: DocumentType) =>
  prisma.documentVersion.findFirst({ where: { type }, orderBy: { version: 'desc' } });

// ---- Fill-ins ----

const FILL_INS = ['name', 'position', 'startDate', 'employmentType', 'dailyRate'] as const;
type FillIn = (typeof FILL_INS)[number];
type Details = Record<FillIn, string | null>;

const FILL_IN = /\{\{([\s\S]*?)\}\}/g;
const BRACKETS = /\[[^[\]]*\]/g;
const isFillIn = (key: string): key is FillIn => (FILL_INS as readonly string[]).includes(key);

const longDate = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', dateStyle: 'long' });
const pesos = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 });

/** What a person's documents are filled in with if they sign at `now`. Null is not set. */
async function detailsOf(staff: User, now: Date): Promise<Details> {
  const job = await prisma.employmentDetails.findUnique({ where: { staffId: staff.id } });
  const today = toManilaDate(now);
  const rateDate = job?.startDate && job.startDate > today ? job.startDate : today;
  const rate = await prisma.dailyRate.findFirst({
    where: { staffId: staff.id, effectiveFrom: { lte: rateDate } },
    orderBy: [{ effectiveFrom: 'desc' }, { id: 'desc' }],
  });
  return {
    name: staff.name,
    position: job?.position ?? null,
    startDate: job?.startDate ? longDate.format(new Date(job.startDate)) : null,
    employmentType: job?.employmentType ?? null,
    dailyRate: rate ? pesos.format(rate.dailyRate / 100) : null,
  };
}

/** The text as this person reads it. `revision` changes whenever anything in it does. */
function fillIn(document: DocumentVersion, details: Details) {
  const missing = new Set<FillIn>();
  // One pass with a function, so that nothing inside a filled-in value is itself replaced.
  const text = document.text.replace(FILL_IN, (whole, key: string) => {
    if (!isFillIn(key)) return whole;
    const value = details[key];
    if (value === null) missing.add(key);
    return value ?? 'not set yet';
  });
  const { type, version, title } = document;
  const revision = createHash('sha256').update(JSON.stringify([type, version, title, text, [...missing]])).digest('hex');
  return { text, revision, missing: [...missing] };
}

// ---- Owner: prepare and publish ----

/** For an error message: each different match once, on one line and not endlessly long. */
const listed = (matches: string[]) =>
  [...new Set(matches.map((m) => m.replace(/\s+/g, ' ')))].map((m) => (m.length > 100 ? `${m.slice(0, 100)}…` : m)).join(', ');

export const publishSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    // Kept exactly as typed. The limit keeps any text within the app's 100kb limit on requests.
    text: z.string().max(20_000).refine((t) => t.trim() !== '', 'must not be empty'),
    requireResign: z.boolean(),
  })
  .superRefine(({ title, text }, ctx) => {
    const problem = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    for (const [path, value] of [['title', title], ['text', text]] as const) {
      const blanks = value.match(BRACKETS);
      if (blanks) problem(path, `still has parts to fill in: ${listed(blanks)}`);
    }
    if (title.match(FILL_IN)) problem('title', 'cannot use fill-ins like {{name}}');
    const unknown = [...text.matchAll(FILL_IN)].filter((m) => !isFillIn(m[1])).map((m) => m[0]);
    if (unknown.length) problem('text', `has fill-ins the app does not know: ${listed(unknown)}`);
  });

const toDocumentDto = ({ type, title, text, version, publishedAt }: DocumentVersion) => ({
  type, title, text, version, publishedAt,
});

export async function listDocuments() {
  return Promise.all(
    DOCUMENT_TYPES.map(async (type) => {
      const published = await currentVersion(type);
      return published ? toDocumentDto(published) : { type, ...STARTING_TEXTS[type], version: 0, publishedAt: null };
    }),
  );
}

export function publishDocument(type: DocumentType, body: z.infer<typeof publishSchema>) {
  // In the queue, so that no punch or signature is judged halfway through.
  return runExclusive(async () => {
    const version = ((await currentVersion(type))?.version ?? 0) + 1;
    return toDocumentDto(
      await prisma.documentVersion.create({ data: { ...body, type, version, publishedAt: new Date() } }),
    );
  });
}

// ---- Owner: job details ----

/** All three are required, so that leaving one out cannot clear it by accident. Null clears it. */
export const employmentSchema = z.object({
  position: z.string().trim().min(1).max(100).nullable(),
  startDate: calendarDate.nullable(),
  employmentType: z.enum(['probationary', 'regular', 'part-time']).nullable(),
});

export async function getEmployment(staffId: string): Promise<z.infer<typeof employmentSchema>> {
  const saved = await prisma.employmentDetails.findUnique({ where: { staffId } });
  return employmentSchema.parse({
    position: saved?.position ?? null,
    startDate: saved?.startDate ?? null,
    employmentType: saved?.employmentType ?? null,
  });
}

export async function setEmployment(staffId: string, data: z.infer<typeof employmentSchema>) {
  await prisma.employmentDetails.upsert({ where: { staffId }, create: { ...data, staffId }, update: data });
  return data;
}

// ---- Staff: read and sign ----

/** The person's latest signature on a document if it still counts, or null. */
async function countingSignature(staffId: string, type: DocumentType) {
  const required = requiredVersion(await prisma.documentVersion.findMany({ where: { type } }), type);
  if (required === null) return null;
  return prisma.documentSignature.findFirst({
    where: { staffId, type, version: { gte: required } },
    orderBy: { version: 'desc' },
    select: { signedAt: true },
  });
}

export async function documentsFor(staff: User) {
  const details = await detailsOf(staff, new Date());
  return Promise.all(
    DOCUMENT_TYPES.map(async (type) => {
      const published = await currentVersion(type);
      if (!published) {
        // The owner's unfinished text is not shown to staff.
        const { title } = STARTING_TEXTS[type];
        return { type, title, text: '', version: 0, status: 'unpublished', signedAt: null, revision: '', missing: [] };
      }
      const signature = await countingSignature(staff.id, type);
      return {
        type,
        title: published.title,
        version: published.version,
        status: signature ? 'signed' : 'to_sign',
        signedAt: signature?.signedAt ?? null,
        ...fillIn(published, details),
      };
    }),
  );
}

export const MAX_SIGNATURE_BYTES = 200 * 1024;
export const SIGNATURE_TOO_LARGE = 'must be at most 200 KB';

export const signSchema = z.object({
  version: z.number().int(),
  revision: z.string(),
  fullName: z.string().trim().min(1).max(200),
  address: z.string().trim().min(1).max(500),
  signature: z.string().transform((text, ctx) => {
    const image = Buffer.from(text, 'base64');
    const problem = (message: string) => {
      ctx.addIssue({ code: 'custom', message });
      return z.NEVER;
    };
    if (image.length > MAX_SIGNATURE_BYTES) return problem(SIGNATURE_TOO_LARGE);
    // Node ignores bad characters, so compare with a re-encoding to catch them.
    if (image.toString('base64') !== text || !isPng(image)) return problem('must be a PNG image, as base64');
    return image;
  }),
});

export function signDocument(staffId: string, type: DocumentType, body: z.infer<typeof signSchema>): Promise<void> {
  return runExclusive(async () => {
    const { fullName, address, signature } = body;
    const published = await currentVersion(type);
    if (!published) throw new ApiError(404, 'NOT_FOUND', 'This document is not published yet');
    // Before the version check, so that trying again after a lost answer says that it worked.
    if (await countingSignature(staffId, type)) {
      throw new ApiError(409, 'ALREADY_SIGNED', 'You have already signed this document');
    }
    const now = new Date();
    // Read again here: the name may have changed since the request was let in.
    const staff = await prisma.user.findUniqueOrThrow({ where: { id: staffId } });
    const { text, revision, missing } = fillIn(published, await detailsOf(staff, now));
    if (body.version !== published.version || body.revision !== revision) {
      throw new ApiError(409, 'VERSION_CHANGED', 'The text has changed. Read the new text, then sign it');
    }
    if (missing.length) {
      throw new ApiError(409, 'DETAILS_MISSING', 'Some of your details are not set yet. Ask the owner to complete them');
    }
    const { version, title } = published;
    await prisma.documentSignature.create({
      data: { staffId, type, version, title, text, fullName, address, signature: new Uint8Array(signature), signedAt: now },
    });
  });
}

// ---- Signed records ----

const toSignatureDto = (s: DocumentSignature & { staff: { name: string } }) => ({
  id: s.id,
  staffId: s.staffId,
  staffName: s.staff.name,
  type: s.type,
  version: s.version,
  title: s.title,
  text: s.text,
  fullName: s.fullName,
  address: s.address,
  signature: Buffer.from(s.signature).toString('base64'),
  signedAt: s.signedAt,
});

/** Newest first. Everyone's if no staffId is given. */
export async function listSignatures(staffId?: string) {
  const signatures = await prisma.documentSignature.findMany({
    where: { staffId },
    orderBy: [{ signedAt: 'desc' }, { id: 'asc' }],
    include: { staff: { select: { name: true } } },
  });
  return signatures.map(toSignatureDto);
}

/** Who has signed what: active staff, for each published document. */
export async function signatureStatus() {
  const versions = await prisma.documentVersion.findMany({ select: { type: true, version: true, requireResign: true } });
  const staff = await prisma.user.findMany({
    where: { role: 'staff', active: true },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      name: true,
      signatures: { orderBy: { version: 'desc' }, select: { type: true, version: true, signedAt: true } },
    },
  });
  return staff.flatMap((s) =>
    DOCUMENT_TYPES.flatMap((type) => {
      const required = requiredVersion(versions, type);
      if (required === null) return [];
      const latest = s.signatures.find((x) => x.type === type);
      return {
        staffId: s.id,
        staffName: s.name,
        type,
        status: latest && latest.version >= required ? 'signed' : 'needs_to_sign',
        version: latest?.version ?? null,
        signedAt: latest?.signedAt ?? null,
      };
    }),
  );
}
