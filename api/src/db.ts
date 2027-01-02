import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

/**
 * One connection that is never replaced. SQLite forgets `secure_delete` when a connection closes, and
 * Prisma would otherwise open several and drop the idle ones.
 */
export function oneConnection(url: string): string {
  const [file, query] = url.split('?');
  const params = new URLSearchParams(query);
  params.set('connection_limit', '1');
  params.set('max_idle_connection_lifetime', '0');
  params.set('max_connection_lifetime', '0');
  return `${file}?${params}`;
}

// Without a DATABASE_URL, Prisma itself says what is missing. Changed in the environment, and not passed
// to the client, so that a relative path still starts at the prisma folder.
if (process.env.DATABASE_URL) process.env.DATABASE_URL = oneConnection(process.env.DATABASE_URL);

export const prisma = new PrismaClient();

/**
 * Makes SQLite overwrite what is erased, so that it is not left in unused space of the database file or
 * of new backups. Run it before anything is saved.
 */
export async function overwriteErasedData(): Promise<void> {
  const [row] = await prisma.$queryRaw<{ secure_delete: bigint }[]>`PRAGMA secure_delete = ON`;
  if (Number(row?.secure_delete) !== 1) throw new Error('SQLite cannot overwrite erased data');
}
