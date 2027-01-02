import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, createUser, loginToken, resetDb } from './helpers';
import { oneConnection, overwriteErasedData, prisma } from '../src/db';

const file = path.join(__dirname, '..', 'prisma', 'test.db');
const PEOPLE = 12;
const person = (i: number) => ({
  name: `Zqname${i}x`, email: `zqmail${i}x@test.com`, phone: `0999 777 ${1000 + i}`, address: `${'Zqstreet '.repeat(i * 2 + 1)}${i}x`,
  emergencyName: `Zqkin${i}x`, emergencyPhone: `+63 888 666 ${1000 + i}`,
});

beforeAll(async () => {
  await overwriteErasedData();
  await resetDb();
});
afterAll(() => prisma.$disconnect());

describe('erased details (HIRE-3, DATA-1)', () => {
  it('are nowhere in the raw database file, which a backup copies page by page', async () => {
    await createUser({ email: 'liza@test.com', role: 'owner' });
    const owner = await loginToken('liza@test.com');
    const secrets: string[] = [];
    for (let i = 0; i < PEOPLE; i++) {
      const link = (await call('post', '/employee-links', owner, { label: `l${i}` })).body;
      const body = { token: link.token, requestId: `r${i}`, password: 'password123', pin: '739164', ...person(i) };
      expect((await call('post', '/join', null, body)).status).toBe(201);
      const row = await prisma.employeeApplication.findUniqueOrThrow({ where: { linkId: link.id } });
      secrets.push(...Object.values(person(i)), row.passwordHash!, row.pinHash!);
    }
    const found = () => {
      const raw = readFileSync(file);
      return secrets.filter((s) => raw.includes(s));
    };
    expect(found()).toHaveLength(secrets.length); // the search does find them

    for (const { id } of (await call('get', '/applications', owner)).body) {
      expect((await call('post', `/applications/${id}/reject`, owner)).status).toBe(204);
    }
    expect(found()).toEqual([]);
  });

  it('stay overwritten after failed and parallel queries', async () => {
    await expect(prisma.$queryRawUnsafe('SELECT * FROM no_such_table')).rejects.toThrow();
    await expect(prisma.$transaction(async (tx) => {
      await tx.user.count();
      throw new Error('stop');
    })).rejects.toThrow('stop');
    const all = await Promise.all(Array.from({ length: 20 }, () => prisma.$queryRaw<{ secure_delete: bigint }[]>`PRAGMA secure_delete`));
    expect(new Set(all.map(([r]) => Number(r.secure_delete)))).toEqual(new Set([1]));
  });

  it('keep other settings of the database address', () => {
    const fixed = 'connection_limit=1&max_idle_connection_lifetime=0&max_connection_lifetime=0';
    expect(oneConnection('file:./a.db')).toBe(`file:./a.db?${fixed}`);
    expect(oneConnection('file:./a.db?connection_limit=5&socket_timeout=9')).toBe(
      'file:./a.db?connection_limit=1&socket_timeout=9&max_idle_connection_lifetime=0&max_connection_lifetime=0',
    );
  });
});
