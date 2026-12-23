import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import type { User } from '@prisma/client';
import { app, createUser, loginToken, resetDb } from './helpers';
import { prisma } from '../src/db';
import { hashPassword } from '../src/auth';
import { sha256 } from '../src/tokens';

let owner: User, ana: User;
let ownerToken: string, anaToken: string;

beforeEach(async () => {
  await resetDb();
  owner = await createUser({ email: 'owner@test.com', role: 'owner' });
  ana = await createUser({ email: 'ana@test.com', role: 'staff' });
  ownerToken = await loginToken('owner@test.com');
  anaToken = await loginToken('ana@test.com');
});
afterAll(() => prisma.$disconnect());

type Method = 'get' | 'post' | 'put' | 'delete';
const as = (token: string, method: Method, path: string) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${token}`);
const login = (email: string, password: string) =>
  request(app).post('/api/auth/login').send({ email, password });
function expectError(res: { status: number; body: any }, status: number, code: string) {
  expect([res.status, res.body.error?.code]).toEqual([status, code]);
}

describe('PUT /api/staff/:id', () => {
  it('updates only the given fields and ignores role', async () => {
    const res = await as(ownerToken, 'put', `/staff/${ana.id}`).send({ name: 'Ana B', role: 'owner' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: ana.id, name: 'Ana B', email: 'ana@test.com', role: 'staff', active: true });
    const email = await as(ownerToken, 'put', `/staff/${ana.id}`).send({ email: 'New@Test.com' });
    expect(email.body).toMatchObject({ name: 'Ana B', email: 'new@test.com' });
  });

  it('rejects bad input, taken emails and unknown ids', async () => {
    for (const body of [{}, { name: ' ' }, { email: 'nope' }, { active: 'false' }]) {
      expectError(await as(ownerToken, 'put', `/staff/${ana.id}`).send(body), 400, 'VALIDATION_ERROR');
    }
    expectError(await as(ownerToken, 'put', `/staff/${ana.id}`).send({ email: owner.email }), 409, 'EMAIL_TAKEN');
    expectError(await as(ownerToken, 'put', '/staff/nope').send({ name: 'X' }), 404, 'NOT_FOUND');
  });

  it('an owner cannot deactivate themselves but can edit their details', async () => {
    const res = await as(ownerToken, 'put', `/staff/${owner.id}`).send({ active: false });
    expectError(res, 400, 'CANNOT_DEACTIVATE_SELF');
    expect((await as(ownerToken, 'get', '/me')).body.active).toBe(true);
    expect((await as(ownerToken, 'put', `/staff/${owner.id}`).send({ name: 'Boss' })).status).toBe(200);
  });
});

it('deactivation blocks login, token and punch, hides from the kiosk, and keeps history', async () => {
  const device = { 'X-Device-Token': 'test-device' };
  await prisma.device.create({ data: { name: 'Tablet', tokenHash: sha256('test-device') } });
  await prisma.user.update({ where: { id: ana.id }, data: { pinHash: await hashPassword('1234') } });
  const punch = () => request(app).post('/api/kiosk/punch').set(device).send({ staffId: ana.id, pin: '1234' });
  await punch();
  await punch();

  const off = await as(ownerToken, 'put', `/staff/${ana.id}`).send({ active: false });
  expect(off.body.active).toBe(false);

  expectError(await login('ana@test.com', 'password123'), 401, 'ACCOUNT_DISABLED');
  const calls = [
    ['get', '/me'],
    ['put', '/me/password'],
    ['get', '/me/clock-status'],
    ['get', '/me/entries'],
    ['get', '/shifts'],
    ['get', '/timesheet'],
    ['get', '/staff'],
    ['get', '/devices'],
  ] as const;
  for (const [method, path] of calls) expectError(await as(anaToken, method, path), 401, 'ACCOUNT_DISABLED');
  expectError(await punch(), 403, 'STAFF_INACTIVE');
  expect((await request(app).get('/api/kiosk/staff').set(device)).body).toEqual([]);

  expect((await as(ownerToken, 'get', '/staff')).body).toHaveLength(2);
  expect((await as(ownerToken, 'get', '/timesheet')).body[0].entries).toHaveLength(1);

  await as(ownerToken, 'put', `/staff/${ana.id}`).send({ active: true });
  expect((await login('ana@test.com', 'password123')).status).toBe(200);
});

describe('deactivating someone who is clocked in', () => {
  const deactivate = () => as(ownerToken, 'put', `/staff/${ana.id}`).send({ name: 'Changed', active: false });

  it('is refused and changes nothing', async () => {
    const entry = await prisma.timeEntry.create({ data: { userId: ana.id, clockIn: new Date() } });
    expectError(await deactivate(), 400, 'STAFF_CLOCKED_IN');
    expect(await prisma.user.findUnique({ where: { id: ana.id } })).toEqual(ana);
    expect((await as(anaToken, 'get', '/me')).status).toBe(200);
    // Other edits still work, and so does deactivation once clocked out.
    expect((await as(ownerToken, 'put', `/staff/${ana.id}`).send({ name: 'Ana B' })).status).toBe(200);
    await prisma.timeEntry.update({ where: { id: entry.id }, data: { clockOut: new Date() } });
    expect((await deactivate()).body).toMatchObject({ name: 'Changed', active: false });
  });

  it('is allowed when the open entry was already due to be closed', async () => {
    await prisma.timeEntry.create({ data: { userId: ana.id, clockIn: new Date(Date.now() - 48 * 3600_000) } });
    expect((await deactivate()).status).toBe(200);
    expect((await prisma.timeEntry.findFirstOrThrow()).autoClosed).toBe(true);
  });
});

describe('PUT /api/staff/:id/password', () => {
  it('invalidates every earlier token of that person only', async () => {
    const second = await loginToken('ana@test.com');
    const ben = await createUser({ email: 'ben@test.com', role: 'staff' });
    const benToken = await loginToken('ben@test.com');
    await as(ownerToken, 'put', `/staff/${ana.id}/password`).send({ newPassword: 'brand-new-pw' });

    for (const token of [anaToken, second]) {
      expectError(await as(token, 'get', '/me'), 401, 'UNAUTHORIZED');
      expectError(await as(token, 'get', '/shifts'), 401, 'UNAUTHORIZED');
    }
    const fresh = await loginToken('ana@test.com', 'brand-new-pw');
    expect((await as(fresh, 'get', '/me')).status).toBe(200);
    expect((await as(benToken, 'get', '/me')).body.id).toBe(ben.id);
    expect((await as(ownerToken, 'get', '/me')).status).toBe(200);

    // Inactive wins over an outdated token, as the contract asks.
    await as(ownerToken, 'put', `/staff/${ana.id}`).send({ active: false });
    expectError(await as(anaToken, 'get', '/me'), 401, 'ACCOUNT_DISABLED');
  });

  it('replaces the password without returning anything', async () => {
    const res = await as(ownerToken, 'put', `/staff/${ana.id}/password`).send({ newPassword: 'brand-new-pw' });
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expectError(await login('ana@test.com', 'password123'), 401, 'INVALID_CREDENTIALS');
    expect((await login('ana@test.com', 'brand-new-pw')).status).toBe(200);
  });

  it('rejects short passwords, unknown ids and owner accounts', async () => {
    const reset = (id: string, newPassword: string) =>
      as(ownerToken, 'put', `/staff/${id}/password`).send({ newPassword });
    const short = await reset(ana.id, 'short-7');
    expectError(short, 400, 'VALIDATION_ERROR');
    expect(short.text).not.toContain('short-7');
    expectError(await reset('nope', 'brand-new-pw'), 404, 'NOT_FOUND');
    expectError(await reset(owner.id, 'brand-new-pw'), 404, 'NOT_FOUND');
    expect((await login('owner@test.com', 'password123')).status).toBe(200);
  });
});

it('staff cannot use the owner account endpoints, even on themselves', async () => {
  const bodies = { '': { name: 'X' }, '/pin': { pin: '1234' }, '/password': { newPassword: 'brand-new-pw' } };
  for (const [suffix, body] of Object.entries(bodies)) {
    const path = `/staff/${ana.id}${suffix}`;
    expectError(await as(anaToken, 'put', path).send(body), 403, 'FORBIDDEN');
    expectError(await request(app).put(`/api${path}`).send(body), 401, 'UNAUTHORIZED');
  }
  expect(await prisma.user.findUnique({ where: { id: ana.id } })).toEqual(ana);
});

describe('PUT /api/me/password', () => {
  const change = (token: string, currentPassword: unknown, newPassword: unknown) =>
    as(token, 'put', '/me/password').send({ currentPassword, newPassword });

  it('works for staff and owners, changing only their own password', async () => {
    expect((await change(anaToken, 'password123', 'anas-new-pw')).status).toBe(204);
    expectError(await login('ana@test.com', 'password123'), 401, 'INVALID_CREDENTIALS');
    expect((await login('ana@test.com', 'anas-new-pw')).status).toBe(200);
    // Unlike an owner reset, this keeps existing sessions.
    expect((await as(anaToken, 'get', '/me')).status).toBe(200);
    expect((await login('owner@test.com', 'password123')).status).toBe(200);
    expect((await change(ownerToken, 'password123', 'owners-new-pw')).status).toBe(204);
    expect((await login('owner@test.com', 'owners-new-pw')).status).toBe(200);
  });

  it('fails on a wrong current password, a short new one, missing fields or no login', async () => {
    expectError(await change(anaToken, 'wrong-password', 'anas-new-pw'), 400, 'INVALID_CURRENT_PASSWORD');
    expectError(await change(anaToken, 'password123', 'short'), 400, 'VALIDATION_ERROR');
    expectError(await change(anaToken, undefined, 'anas-new-pw'), 400, 'VALIDATION_ERROR');
    expectError(await request(app).put('/api/me/password'), 401, 'UNAUTHORIZED');
    expect((await login('ana@test.com', 'password123')).status).toBe(200);
  });
});
