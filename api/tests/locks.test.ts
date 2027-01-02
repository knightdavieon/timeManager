import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import type { User } from '@prisma/client';
import { app, call, createUser, loginToken, outcome, resetDb } from './helpers';
import { prisma } from '../src/db';
import { hashPassword } from '../src/auth';
import { sha256 } from '../src/tokens';

const MINUTE = 60_000;
const start = Date.parse('2027-01-04T01:00:00Z');
const time = (minutes: number) => new Date(start + minutes * MINUTE).toISOString();

let ana: User, counter: string, liza: string, marco: string, anaToken: string;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: start });
  await resetDb();
  await createUser({ email: 'liza@test.com', role: 'owner' });
  await createUser({ email: 'marco@test.com', role: 'owner' });
  ana = await createUser({ email: 'ana@test.com', role: 'staff' });
  await prisma.user.update({ where: { id: ana.id }, data: { pinHash: await hashPassword('4829') } });
  counter = (await prisma.device.create({ data: { name: 'Counter', tokenHash: sha256('dev') } })).id;
  [liza, marco, anaToken] = [await loginToken('liza@test.com'), await loginToken('marco@test.com'), await loginToken('ana@test.com')];
});
afterEach(() => vi.useRealTimers());
afterAll(() => prisma.$disconnect());

const punch = (pin: string) =>
  request(app).post('/api/kiosk/punch').set('X-Device-Token', 'dev').send({ staffId: ana.id, pin });
const login = (password: string, address = '203.0.113.1', email = 'ana@test.com') =>
  request(app).post('/api/auth/login').set('X-Forwarded-For', address).send({ email, password });
const locks = async () => (await call('get', '/locks', liza)).body;
const unlock = (body: object, token = liza) => call('post', '/locks/unlock', token, body);
const records = async () => (await call('get', '/unlocks', marco)).body;

describe('a locked tablet (LOCK-1)', () => {
  const lock = async () => {
    for (let i = 0; i < 5; i++) expect((await punch('1111')).status).toBe(401);
  };

  it('is listed until the lock ends by itself', async () => {
    for (let i = 0; i < 4; i++) await punch('1111');
    expect(await locks()).toEqual({ tablets: [], logins: [] });
    vi.setSystemTime(start + 2 * MINUTE);
    await punch('1111');
    expect((await locks()).tablets).toEqual([{ deviceId: counter, name: 'Counter', lockedUntil: time(5) }]);
    vi.setSystemTime(start + 5 * MINUTE - 1);
    expect([(await locks()).tablets.length, (await punch('4829')).status]).toEqual([1, 429]);
    vi.setSystemTime(start + 5 * MINUTE);
    expect((await locks()).tablets).toEqual([]);
    expect((await unlock({ deviceId: counter })).body).toEqual({ unlocked: false });
    expect(await records()).toEqual([]);
    expect((await punch('4829')).status).toBe(200);
  });

  it('works at once after an unlock, which keeps the limit and is recorded', async () => {
    await lock();
    const res = await unlock({ deviceId: counter });
    expect([res.status, res.body]).toEqual([200, { unlocked: true }]);
    expect((await punch('4829')).status).toBe(200);
    await lock();
    expect((await punch('4829')).status).toBe(429);
    await unlock({ deviceId: counter }, marco);
    const record = { at: time(0), kind: 'tablet', name: 'Counter' };
    expect(await records()).toEqual([{ ...record, by: 'marco' }, { ...record, by: 'liza' }]);
  });

  it('is unlocked and recorded once by two owners at the same moment', async () => {
    await lock();
    const both = await Promise.all([unlock({ deviceId: counter }), unlock({ deviceId: counter }, marco)]);
    expect(both.map((r) => [r.status, r.body.unlocked])).toEqual(expect.arrayContaining([[200, true], [200, false]]));
    expect(await records()).toHaveLength(1);
  });

  it('is not listed or unlocked once revoked', async () => {
    await lock();
    await call('delete', `/devices/${counter}`, liza);
    expect((await locks()).tablets).toEqual([]);
    expect(outcome(await unlock({ deviceId: counter }))).toBe('404 NOT_FOUND');
  });
});

describe('a locked login (LOCK-1)', () => {
  it('for one place shows until when, and unlocking changes no password', async () => {
    for (let i = 0; i < 5; i++) {
      vi.setSystemTime(start + i * MINUTE);
      await login('wrong-one');
    }
    expect((await locks()).logins).toEqual([
      { userId: ana.id, name: 'ana', email: 'ana@test.com', scope: 'one_place', lockedUntil: time(15), wrongTries: 5 },
    ]);
    expect((await login('password123')).status).toBe(429);
    expect((await unlock({ userId: ana.id })).body).toEqual({ unlocked: true });
    expect([(await login('wrong-one')).status, (await login('password123')).status]).toEqual([401, 200]);
    expect(await records()).toEqual([{ at: time(4), by: 'liza', kind: 'login', name: 'ana' }]);
    expect((await unlock({ userId: ana.id })).body).toEqual({ unlocked: false });
  });

  it('everywhere is lifted for every place, as often as needed', async () => {
    for (let round = 1; round <= 2; round++) {
      for (let i = 0; i < 20; i++) expect((await login('wrong-one', `203.0.113.${i % 5}`)).status).toBe(401);
      expect((await locks()).logins).toMatchObject([{ scope: 'everywhere', lockedUntil: time(60), wrongTries: 20 }]);
      expect((await login('password123', '198.51.100.7')).status).toBe(429);
      expect((await call('get', '/me', anaToken)).status).toBe(200); // stays logged in
      await unlock({ userId: ana.id }, marco);
      expect((await login('password123', '203.0.113.1')).status).toBe(200);
      expect(await records()).toHaveLength(round);
    }
  });

  it('only lists real, active accounts, also for tries from before the account existed', async () => {
    for (const email of ['stranger@test.com', 'ana@test.com']) for (let i = 0; i < 5; i++) await login('wrong-one', undefined, email);
    expect((await locks()).logins.map((l: any) => l.email)).toEqual(['ana@test.com']);
    await call('put', `/staff/${ana.id}`, liza, { active: false });
    expect((await locks()).logins).toEqual([]);
    expect(outcome(await unlock({ userId: ana.id }))).toBe('404 NOT_FOUND');
    const made = await call('post', '/staff', liza, { name: 'S', email: 'stranger@test.com', password: 'password123' });
    expect((await locks()).logins.map((l: any) => l.email)).toEqual(['stranger@test.com']);
    expect((await unlock({ userId: made.body.id })).body).toEqual({ unlocked: true });
    expect((await login('password123', undefined, 'stranger@test.com')).status).toBe(200);
  });
});

it('is for owners only and needs exactly one target', async () => {
  for (const [method, path] of [['get', '/locks'], ['post', '/locks/unlock'], ['get', '/unlocks']] as const) {
    expect(outcome(await call(method, path, anaToken, method === 'post' ? { userId: ana.id } : undefined))).toBe('403 FORBIDDEN');
    expect(outcome(await call(method, path))).toBe('401 UNAUTHORIZED');
  }
  for (const body of [{}, { deviceId: counter, userId: ana.id }, { userId: '' }]) {
    expect(outcome(await unlock(body))).toBe('400 VALIDATION_ERROR');
  }
  for (const body of [{ deviceId: 'nope' }, { userId: 'nope' }]) expect(outcome(await unlock(body))).toBe('404 NOT_FOUND');
});
