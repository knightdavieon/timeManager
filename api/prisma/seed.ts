import 'dotenv/config';
import { prisma } from '../src/db';
import { createFirstOwner } from '../src/firstOwner';

createFirstOwner({
  name: process.env.SEED_OWNER_NAME,
  email: process.env.SEED_OWNER_EMAIL,
  password: process.env.SEED_OWNER_PASSWORD,
})
  .then((message) => console.log(message))
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
