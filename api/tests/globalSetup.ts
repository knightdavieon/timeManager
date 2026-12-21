import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';

// The test suite owns prisma/test.db: recreate it from the committed migrations on every run.
export default function setup() {
  const dbFile = path.join(__dirname, '..', 'prisma', 'test.db');
  rmSync(dbFile, { force: true });
  rmSync(`${dbFile}-journal`, { force: true });
  execSync('npx prisma migrate deploy', {
    stdio: 'ignore',
    env: { ...process.env, DATABASE_URL: 'file:./test.db' },
  });
}
