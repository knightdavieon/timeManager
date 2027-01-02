import type { EmployeeApplication, EmployeeLink, OwnerInvitation } from '@prisma/client';
import { z } from 'zod';
import { prisma } from './db';
import { ApiError } from './errors';
import { FailureCounter } from './limits';
import { newLinkToken, sha256 } from './tokens';

const LINK_TTL_MS = 72 * 60 * 60 * 1000;

/** Unknown tokens per address. */
export const linkGuesses = new FailureCounter({ max: 20, windowMs: 15 * 60 * 1000 });

export const linkToken = z.string().trim().min(1).max(200);

/** What to store for a new link, and the token to return once. */
export function newLink() {
  const token = newLinkToken();
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + LINK_TTL_MS);
  return { token, data: { tokenHash: sha256(token), createdAt, expiresAt } };
}

/** Call it when no link has this token. Only such tokens are counted, so a real link always works. */
function unknownToken(address: string): ApiError {
  if (linkGuesses.isBlocked(address)) {
    return new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many links that are not valid. Try again later');
  }
  linkGuesses.record(address);
  return new ApiError(404, 'LINK_INVALID', 'This link is not valid');
}

function checkLink(link: { expiresAt: Date; cancelledAt: Date | null }, used: boolean) {
  if (used) throw new ApiError(410, 'LINK_USED', 'This link has already been used');
  if (link.cancelledAt) throw new ApiError(410, 'LINK_CANCELLED', 'This link was cancelled');
  if (link.expiresAt <= new Date()) throw new ApiError(410, 'LINK_EXPIRED', 'This link has expired');
}

export const checkInvitation = (i: OwnerInvitation) => checkLink(i, i.acceptedAt !== null);

type LinkWithApplication = EmployeeLink & { application: EmployeeApplication | null };
export const checkEmployeeLink = (l: LinkWithApplication) => checkLink(l, l.application !== null);

const byToken = (token: string) => ({ where: { tokenHash: sha256(token) } });

const invitationWith = (token: string) => prisma.ownerInvitation.findUnique(byToken(token));
const employeeLinkWith = (token: string) =>
  prisma.employeeLink.findUnique({ ...byToken(token), include: { application: true } });

/** The invitation with this token, in any state. */
export async function findInvitation(token: string, address: string): Promise<OwnerInvitation> {
  const invitation = await invitationWith(token);
  if (!invitation) throw unknownToken(address);
  return invitation;
}

/** The employee link with this token, in any state. */
export async function findEmployeeLink(token: string, address: string): Promise<LinkWithApplication> {
  const link = await employeeLinkWith(token);
  if (!link) throw unknownToken(address);
  return link;
}

/** Throws unless one of either kind with this token can still be used. */
export async function checkToken(token: string, address: string): Promise<void> {
  const invitation = await invitationWith(token);
  if (invitation) return checkInvitation(invitation);
  checkEmployeeLink(await findEmployeeLink(token, address));
}

/** An invitation that can still be accepted. */
export const openInvitation = () => ({ acceptedAt: null, cancelledAt: null, expiresAt: { gt: new Date() } });

export const emailTaken = () => new ApiError(409, 'EMAIL_TAKEN', 'This email cannot be used. Use another one');

/**
 * Throws if an account, an open invitation or a waiting application has this email. Call it inside
 * runAccountJob, and save in the same job.
 */
export async function checkEmailFree(email: string): Promise<void> {
  const taken = await Promise.all([
    prisma.user.count({ where: { email } }),
    prisma.ownerInvitation.count({ where: { email, ...openInvitation() } }),
    prisma.employeeApplication.count({ where: { email, status: 'waiting' } }),
  ]);
  if (taken.some(Boolean)) throw emailTaken();
}
