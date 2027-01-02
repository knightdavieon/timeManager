import type { RequestHandler } from 'express';
import { prisma } from './db';
import { ApiError } from './errors';

const ROW = 'main';

export type OwnerAccount = { id: string; name: string; email: string; active: boolean };

/**
 * All owner accounts, the one made first at the top. Raw SQL with only old columns, so that it also
 * works before the database is updated. The migration picks the main owner in the same order.
 */
export async function ownersOldestFirst(): Promise<OwnerAccount[]> {
  const rows = await prisma.$queryRaw<(Omit<OwnerAccount, 'active'> & { active: unknown })[]>`
    SELECT "id", "name", "email", "active" FROM "users" WHERE "role" = 'owner'
    ORDER BY CASE typeof("createdAt") WHEN 'text' THEN CAST(strftime('%s', "createdAt") AS INTEGER) * 1000 ELSE "createdAt" END, rowid`;
  return rows.map((r) => ({ ...r, active: Boolean(Number(r.active)) }));
}

/**
 * The id of the main owner. Without a stored one it is the oldest owner, as in the migration: that
 * happens if the first owner was made by an earlier build on a database that was already updated.
 */
export async function getMainOwnerId(): Promise<string | null> {
  const stored = await prisma.mainOwner.findUnique({ where: { id: ROW } });
  return stored?.userId ?? (await ownersOldestFirst()).at(0)?.id ?? null;
}

/** Only for the server commands. */
export const saveMainOwner = (userId: string) =>
  prisma.mainOwner.upsert({ where: { id: ROW }, create: { id: ROW, userId }, update: { userId } });

/** Must run after requireAuth. */
export const requireMainOwner: RequestHandler = async (req, _res, next) => {
  try {
    if (req.user!.role !== 'owner' || req.user!.id !== (await getMainOwnerId())) {
      throw new ApiError(403, 'NOT_MAIN_OWNER', 'Only the main owner can do this');
    }
    next();
  } catch (err) {
    next(err);
  }
};

export const cannotChangeOwner = () =>
  new ApiError(403, 'CANNOT_CHANGE_OWNER', "This owner's account cannot be changed here");
