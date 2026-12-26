import { networkInterfaces } from 'node:os';
import type { AddressInfo } from 'node:net';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { app, createUser, resetDb } from './helpers';
import { prisma } from '../src/db';
import { checkLoginLimits, recordLoginFailure, trackedEmails } from '../src/loginLimits';

const EMAIL = 'owner@test.com';
const MINUTE = 60_000;
const start = new Date('2026-12-26T01:00:00Z').getTime();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: start });
  await resetDb();
  await createUser({ email: EMAIL, role: 'owner' });
});
afterEach(() => vi.useRealTimers());
afterAll(() => prisma.$disconnect());

const login = (password: string, address = '203.0.113.1', email = EMAIL) =>
  request(app).post('/api/auth/login').set('X-Forwarded-For', address).send({ email, password });
const wrong = async (times: number, address?: string, email?: string) => {
  for (let i = 0; i < times; i++) expect((await login('wrong-one', address, email)).status).toBe(401);
};

describe('login limits', () => {
  it('blocks one address after 5 wrong passwords, also with the right one, until 15 minutes have passed', async () => {
    await wrong(5);
    const blocked = await login('password123');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
    expect((await login('password123', '203.0.113.2')).status).toBe(200);

    vi.setSystemTime(start + 15 * MINUTE - 1);
    expect((await login('password123')).status).toBe(429);
    vi.setSystemTime(start + 15 * MINUTE);
    expect((await login('password123')).status).toBe(200);
  });

  it('blocks an email everywhere after 20 wrong passwords in an hour', async () => {
    for (let i = 1; i <= 5; i++) await wrong(4, `203.0.113.${i}`);
    expect((await login('password123', '198.51.100.7')).status).toBe(429);
    vi.setSystemTime(start + 60 * MINUTE - 1);
    expect((await login('password123', '198.51.100.7')).status).toBe(429);
    vi.setSystemTime(start + 60 * MINUTE);
    expect((await login('password123', '198.51.100.7')).status).toBe(200);
  });

  it('does not count refused or successful logins, or reset on success', async () => {
    await wrong(4);
    for (let i = 0; i < 3; i++) expect((await login('password123')).status).toBe(200);
    await wrong(1);
    for (let i = 0; i < 20; i++) expect((await login('wrong-one')).status).toBe(429);
    expect((await login('password123', '203.0.113.2')).status).toBe(200);
  });

  it('answers the same for unknown emails and ignores the case of the email', async () => {
    const answers = async (email: string) => {
      const list = [];
      for (let i = 0; i < 6; i++) {
        const res = await login('wrong-one', undefined, i % 2 ? email.toUpperCase() : email);
        list.push([res.status, res.body]);
      }
      return list;
    };
    const known = await answers(EMAIL);
    expect(known.map(([status]) => status)).toEqual([401, 401, 401, 401, 401, 429]);
    expect(await answers('nobody@test.com')).toEqual(known);
  });

  it('counts attempts made at the same moment', async () => {
    const sent = await Promise.all(Array.from({ length: 12 }, () => login('wrong-one')));
    expect(sent.filter((r) => r.status === 401)).toHaveLength(5);
    expect(sent.filter((r) => r.status === 429)).toHaveLength(7);
  });

  it('lets correct logins made at the same moment through', async () => {
    const sent = await Promise.all(Array.from({ length: 8 }, () => login('password123')));
    expect(sent.map((r) => r.status)).toEqual(Array(8).fill(200));
  });

  it('keeps a limited number of unknown emails, without forgetting real accounts', () => {
    for (let i = 0; i < 5; i++) recordLoginFailure(EMAIL, 'a', true);
    for (let i = 0; i < 10_050; i++) recordLoginFailure(`x${i}@test.com`, 'a', false);
    expect(trackedEmails()).toBe(10_001);
    expect(() => checkLoginLimits(EMAIL, 'a')).toThrow();

    vi.setSystemTime(start + 61 * MINUTE);
    recordLoginFailure('last@test.com', 'a', false);
    expect(trackedEmails()).toBe(1);
  });
});

const lanAddress = Object.values(networkInterfaces())
  .flat()
  .find((i) => i?.family === 'IPv4' && !i.internal)?.address;

// Needs a second address on this machine, to connect from somewhere that is not loopback.
it.skipIf(!lanAddress)('ignores the forwarded address of a direct caller', async () => {
  const server = app.listen(0, '0.0.0.0');
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const url = `http://${lanAddress}:${(server.address() as AddressInfo).port}`;
    const statuses = [];
    for (let i = 1; i <= 6; i++) {
      const res = await request(url)
        .post('/api/auth/login')
        .set('X-Forwarded-For', `203.0.113.${i}`)
        .send({ email: EMAIL, password: 'wrong-one' });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
  } finally {
    server.close();
  }
});
