import type { Ask } from './command';
import { prisma } from './db';
import { getMainOwnerId, ownersOldestFirst, saveMainOwner, type OwnerAccount } from './mainOwner';
import { findOwner, ResetError } from './ownerPassword';

const shown = ({ name, email, active }: OwnerAccount) => `${name} <${email}>${active ? '' : ' (switched off)'}`;

/** Whether the database has the v1.5 tables. */
async function isUpdated(): Promise<boolean> {
  const tables = await prisma.$queryRaw<unknown[]>`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'main_owner'`;
  return tables.length > 0;
}

/** What show-main-owner prints. Only reads, and also works before the database is updated. */
export async function describeMainOwner(): Promise<string> {
  const owners = await ownersOldestFirst();
  if (!owners.length) return 'There is no owner account yet.';
  const updated = await isUpdated();
  const mainId = updated ? await getMainOwnerId() : owners[0].id;
  const main = owners.find((o) => o.id === mainId)!;
  const others = owners.filter((o) => o !== main);
  return [
    `${updated ? 'The main owner is' : 'After the update, the main owner will be'}: ${shown(main)}`,
    ...(others.length ? ['Other owners:', ...others.map((o) => `- ${shown(o)}`)] : ['There are no other owners.']),
    ...(main.active ? [] : [`This account is switched off. ${updated ? 'Name' : 'After npm run db:deploy, name'} another owner with: npm run set-main-owner`]),
  ].join('\n');
}

/** What set-main-owner does. Returns what to print. */
export async function changeMainOwner(ask: Ask): Promise<string> {
  if (!(await isUpdated())) throw new ResetError('Run npm run db:deploy first. Nothing was changed.');
  const owner = await findOwner(await ask('Email of the new main owner: '));
  if (!owner.active) throw new ResetError('This account is switched off. Nothing was changed.');
  if (owner.id === (await getMainOwnerId())) {
    await saveMainOwner(owner.id);
    return `${shown(owner)} is already the main owner.`;
  }
  const answer = await ask(`Make ${shown(owner)} the main owner? Type yes: `);
  if (answer.trim().toLowerCase() !== 'yes') throw new ResetError('Cancelled. Nothing was changed.');
  await saveMainOwner(owner.id);
  return `${shown(owner)} is now the main owner. The previous one is a co-owner.`;
}
