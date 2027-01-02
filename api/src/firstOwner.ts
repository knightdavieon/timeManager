import { hashPassword } from './auth';
import { prisma } from './db';
import { emailAddress } from './validation';

/** Makes the first owner, who is also the main owner. Returns what to tell the person running it. */
export async function createFirstOwner(settings: { name?: string; email?: string; password?: string }): Promise<string> {
  if (await prisma.user.count({ where: { role: 'owner' } })) {
    return 'There is already an owner, so nothing was changed. Co-owners are invited in the app by the main owner.';
  }
  if (!settings.email || !settings.password) throw new Error('Set SEED_OWNER_EMAIL and SEED_OWNER_PASSWORD in .env');
  const email = emailAddress.safeParse(settings.email);
  if (!email.success) throw new Error('SEED_OWNER_EMAIL is not a valid email address');
  if (settings.password.length < 8) throw new Error('SEED_OWNER_PASSWORD must be at least 8 characters');
  if (await prisma.user.count({ where: { email: email.data } })) {
    throw new Error('A staff account already uses SEED_OWNER_EMAIL. Use another email');
  }
  const passwordHash = await hashPassword(settings.password);
  await prisma.user.create({
    data: {
      name: settings.name ?? 'Cafe Owner', email: email.data, role: 'owner', passwordHash,
      mainOwner: { create: { id: 'main' } },
    },
  });
  return `Created owner ${email.data}.`;
}
