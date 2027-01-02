import type { Prisma, User } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { hashPassword, passwordSchema, verifyPassword } from '../auth';
import { prisma } from '../db';
import { ApiError, hideErrorDetails, isUniqueViolation } from '../errors';
import {
  checkEmailFree, checkInvitation, emailTaken, findInvitation, linkToken, newLink, openInvitation,
} from '../links';
import { cannotChangeOwner, getMainOwnerId, ownersOldestFirst, requireMainOwner } from '../mainOwner';
import { requireAuth, requireRole } from '../middleware/auth';
import { checkOwnPassword } from '../ownPassword';
import { runAccountJob } from '../queue';
import { newInvitationCode } from '../tokens';
import { emailAddress, personName } from '../validation';

const MAX_WRONG_TRIES = 5;

const inviteSchema = z.object({ name: personName, email: emailAddress, password: z.string().min(1) });
const acceptSchema = z.object({
  token: linkToken,
  email: emailAddress,
  code: z.string().trim().regex(/^\d{6}$/, 'must be 6 digits'),
  password: passwordSchema,
});
const confirmSchema = z.object({ password: z.string().min(1), email: emailAddress });

type Action = 'invited' | 'cancelled' | 'accepted' | 'removed' | 'restored';
type Person = { name: string; email: string };

/** One line of GET /owners/history. `by` is null when the app itself did it. */
const event = (action: Action, by: Pick<User, 'id' | 'name'> | null, { name, email }: Person): Prisma.OwnerEventCreateInput => ({
  at: new Date(), action, byId: by?.id, by: by?.name, name, email,
});

export const ownersRouter = Router();

ownersRouter.post('/owner-invitations/accept', async (req, res, next) => {
  try {
    const { token, email, code, password } = acceptSchema.parse(req.body);
    const address = req.ip ?? 'unknown';
    checkInvitation(await findInvitation(token, address)); // before the slow hash, and again below
    const passwordHash = await hashPassword(password);
    await runAccountJob(async () => {
      const invitation = await findInvitation(token, address);
      checkInvitation(invitation);
      const { id, name } = invitation;
      const codeOk = await verifyPassword(code, invitation.codeHash);
      if (!codeOk || email !== invitation.email) {
        const wrongTries = invitation.wrongTries + 1;
        const last = wrongTries >= MAX_WRONG_TRIES;
        await prisma.$transaction([
          prisma.ownerInvitation.update({
            where: { id },
            data: { wrongTries, cancelledAt: last ? new Date() : null },
          }),
          ...(last ? [prisma.ownerEvent.create({ data: event('cancelled', null, invitation) })] : []),
        ]);
        // Does not say which of the two is wrong.
        throw new ApiError(400, 'INVITATION_MISMATCH', 'The email or the code is not right');
      }
      await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({ data: { name, email, passwordHash, role: 'owner' } });
        await tx.ownerInvitation.update({ where: { id }, data: { acceptedAt: new Date() } });
        await tx.ownerEvent.create({ data: event('accepted', user, invitation) });
      });
    });
    res.status(204).end();
  } catch (err) {
    next(isUniqueViolation(err) ? emailTaken() : err);
  }
});

ownersRouter.use('/owners', requireAuth);

ownersRouter.get('/owners', requireRole('owner'), async (_req, res, next) => {
  try {
    const mainId = await getMainOwnerId();
    const owners = (await ownersOldestFirst()).map(({ id, name, email, active }) => ({
      id, name, email,
      status: id === mainId ? 'main' : active ? 'co_owner' : 'removed',
      invitationId: null,
      expiresAt: null,
    }));
    const invitations = await prisma.ownerInvitation.findMany({ where: openInvitation(), orderBy: { createdAt: 'asc' } });
    res.json([
      ...owners.filter((o) => o.status === 'main'),
      ...owners.filter((o) => o.status !== 'main'),
      ...invitations.map(({ id, name, email, expiresAt }) => ({
        id, name, email, status: 'invited', invitationId: id, expiresAt,
      })),
    ]);
  } catch (err) {
    next(err);
  }
});

ownersRouter.get('/owners/history', requireRole('owner'), async (_req, res, next) => {
  try {
    const events = await prisma.ownerEvent.findMany({ orderBy: { id: 'desc' } });
    res.json(events.map(({ at, action, by, name, email }) => ({ at, action, by, name, email })));
  } catch (err) {
    next(err);
  }
});

// Not requireRole first: the contract gives staff NOT_MAIN_OWNER here too.
ownersRouter.use('/owner-invitations', requireAuth, requireMainOwner);

ownersRouter.post('/owner-invitations', async (req, res, next) => {
  try {
    const { name, email, password } = inviteSchema.parse(req.body);
    const created = await runAccountJob(async () => {
      const by = await checkOwnPassword(req.user!.id, password);
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing?.role === 'owner' && !existing.active) {
        throw new ApiError(409, 'OWNER_REMOVED', 'This is a removed co-owner. Restore them instead');
      }
      await checkEmailFree(email);
      const { token, data } = newLink();
      const code = newInvitationCode();
      const codeHash = await hashPassword(code);
      const [{ id, expiresAt }] = await prisma.$transaction([
        prisma.ownerInvitation.create({ data: { ...data, name, email, codeHash, createdById: by.id } }),
        prisma.ownerEvent.create({ data: event('invited', by, { name, email }) }),
      ]);
      return { id, token, code, expiresAt };
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

ownersRouter.delete('/owner-invitations/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    await runAccountJob(async () => {
      const invitation = await prisma.ownerInvitation.findUnique({ where: { id } });
      if (!invitation) throw new ApiError(404, 'NOT_FOUND', 'Invitation not found');
      if (invitation.acceptedAt) throw new ApiError(409, 'ALREADY_DECIDED', 'This person is already a co-owner');
      if (invitation.cancelledAt) return;
      await prisma.$transaction([
        prisma.ownerInvitation.update({ where: { id }, data: { cancelledAt: new Date() } }),
        prisma.ownerEvent.create({ data: event('cancelled', req.user!, invitation) }),
      ]);
    });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

/** Switches a co-owner off or on. Nothing happens if they already are. */
async function setActive(mainOwnerId: string, id: string, active: boolean, body: unknown): Promise<void> {
  const { password, email } = confirmSchema.parse(body);
  await runAccountJob(async () => {
    const by = await checkOwnPassword(mainOwnerId, password);
    const owner = await prisma.user.findFirst({ where: { id, role: 'owner' } });
    if (!owner) throw new ApiError(404, 'NOT_FOUND', 'Co-owner not found');
    if (id === (await getMainOwnerId())) throw cannotChangeOwner();
    if (email !== owner.email) throw new ApiError(400, 'EMAIL_MISMATCH', "This is not the co-owner's email");
    if (owner.active === active) return;

    // Only someone who was the main owner before can have any.
    const invitations = active
      ? []
      : await prisma.ownerInvitation.findMany({ where: { createdById: id, ...openInvitation() } });
    await prisma.$transaction([
      // Raised both times: an earlier build can have switched them off without ending their sessions.
      prisma.user.update({ where: { id }, data: { active, tokenVersion: { increment: 1 } } }),
      prisma.ownerEvent.create({ data: event(active ? 'restored' : 'removed', by, owner) }),
      ...invitations.flatMap((i) => [
        prisma.ownerInvitation.update({ where: { id: i.id }, data: { cancelledAt: new Date() } }),
        prisma.ownerEvent.create({ data: event('cancelled', by, i) }),
      ]),
    ]);
  });
}

for (const [action, active] of [['remove', false], ['restore', true]] as const) {
  ownersRouter.post<{ id: string }>(`/owners/:id/${action}`, requireMainOwner, async (req, res, next) => {
    try {
      await setActive(req.user!.id, req.params.id, active, req.body);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });
}

ownersRouter.use(hideErrorDetails('An owner or invitation request failed'));
