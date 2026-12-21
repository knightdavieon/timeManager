import 'dotenv/config';
import { prisma } from '../src/db';
import { hashPassword } from '../src/auth';

async function main() {
  const name = process.env.SEED_OWNER_NAME ?? 'Cafe Owner';
  const email = process.env.SEED_OWNER_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_OWNER_PASSWORD;
  if (!email || !password) throw new Error('Set SEED_OWNER_EMAIL and SEED_OWNER_PASSWORD in .env');
  if (password.length < 8) throw new Error('SEED_OWNER_PASSWORD must be at least 8 characters');

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`Owner ${email} already exists, skipping.`);
    return;
  }
  await prisma.user.create({
    data: { name, email, role: 'owner', passwordHash: await hashPassword(password) },
  });
  console.log(`Created owner ${email}.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
