import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import { app, createUser, loginToken, resetDb } from './helpers';
import { prisma } from '../src/db';

const PIN = '1234';
let ownerToken: string;

beforeEach(async () => {
  await resetDb();
  await createUser({ email: 'owner@test.com', role: 'owner' });
  ownerToken = await loginToken('owner@test.com');
});
afterAll(() => prisma.$disconnect());

const asOwner = (method: 'get' | 'post' | 'put' | 'delete', path: string) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${ownerToken}`);
const asDevice = (token: string, method: 'get' | 'post', path: string) =>
  request(app)[method](`/api${path}`).set('X-Device-Token', token);
const pair = (code: string, name = 'Counter tablet') =>
  request(app).post('/api/devices/pair').send({ code, name });
const punch = (token: string, staffId: string, pin = PIN) =>
  asDevice(token, 'post', '/kiosk/punch').send({ staffId, pin });

async function newCode() {
  const res = await asOwner('post', '/devices/pairing-code');
  expect(res.status).toBe(201);
  return res.body as { code: string; expiresAt: string };
}
async function pairedToken(name?: string) {
  const res = await pair((await newCode()).code, name);
  expect(res.status).toBe(201);
  return res.body.deviceToken as string;
}
async function staffWithPin(name: string, pin = PIN) {
  const user = await createUser({ email: `${name}@test.com`, role: 'staff' });
  expect((await asOwner('put', `/staff/${user.id}/pin`).send({ pin })).status).toBe(204);
  return user;
}
function expectError(res: { status: number; body: any }, status: number, code: string) {
  expect([res.status, res.body.error?.code]).toEqual([status, code]);
}

describe('PUT /api/staff/:id/pin', () => {
  it('stores the PIN hashed and never returns it', async () => {
    const user = await staffWithPin('ana');
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.pinHash).toBeTruthy();
    expect(stored.pinHash).not.toContain(PIN);
  });

  it('accepts only 4 to 6 digits, without echoing the value', async () => {
    const user = await createUser({ email: 'ana@test.com', role: 'staff' });
    for (const pin of ['123', '1234567', '12a4', 98765]) {
      const res = await asOwner('put', `/staff/${user.id}/pin`).send({ pin });
      expectError(res, 400, 'VALIDATION_ERROR');
      expect(JSON.stringify(res.body)).not.toContain(String(pin));
    }
  });

  it('404s for unknown staff and is owner only', async () => {
    const user = await createUser({ email: 'ana@test.com', role: 'staff' });
    expectError(await asOwner('put', '/staff/nope/pin').send({ pin: PIN }), 404, 'NOT_FOUND');
    const token = await loginToken('ana@test.com');
    const res = await request(app)
      .put(`/api/staff/${user.id}/pin`)
      .set('Authorization', `Bearer ${token}`)
      .send({ pin: PIN });
    expectError(res, 403, 'FORBIDDEN');
  });
});

describe('pairing', () => {
  it('codes expire after 10 minutes', async () => {
    const { code, expiresAt } = await newCode();
    const ttl = new Date(expiresAt).getTime() - Date.now();
    expect(ttl).toBeGreaterThan(9.5 * 60_000);
    expect(ttl).toBeLessThanOrEqual(10 * 60_000);

    await prisma.pairingCode.updateMany({ data: { expiresAt: new Date(Date.now() - 1) } });
    await newCode(); // making another code must not turn "expired" into "incorrect"
    expectError(await pair(code), 400, 'PAIRING_CODE_EXPIRED');
    expect(await prisma.device.count()).toBe(0);
  });

  it('codes work once, even when used at the same time', async () => {
    const { code } = await newCode();
    const results = await Promise.all([pair(code), pair(code), pair(code)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400, 400]);
    for (const r of results.filter((r) => r.status === 400)) expectError(r, 400, 'PAIRING_CODE_USED');
    await newCode();
    expectError(await pair(code), 400, 'PAIRING_CODE_USED');
    expect(await prisma.device.count()).toBe(1);
  });

  it('rejects unknown codes and a missing name', async () => {
    expectError(await pair('0000000000'), 400, 'PAIRING_CODE_INVALID');
    expectError(await pair((await newCode()).code, ' '), 400, 'VALIDATION_ERROR');
  });

  it('stores only hashes of the code and token', async () => {
    const { code } = await newCode();
    const { deviceToken } = (await pair(code)).body;
    const stored = JSON.stringify([await prisma.device.findMany(), await prisma.pairingCode.findMany()]);
    expect(stored).not.toContain(deviceToken);
    expect(stored).not.toContain(code);
  });
});

describe('device management', () => {
  it('lists devices in the contract shape, without the token', async () => {
    await pairedToken('Bar');
    const res = await asOwner('get', '/devices');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(Object.keys(res.body[0]).sort()).toEqual([
      'createdAt', 'id', 'lastSeenAt', 'lastSyncAt', 'name', 'pendingCount', 'revoked',
    ]);
    expect(res.body[0]).toMatchObject({ name: 'Bar', revoked: false, lastSyncAt: null, pendingCount: 0 });
  });

  it('revoked devices get DEVICE_REVOKED everywhere', async () => {
    const token = await pairedToken();
    const staff = await staffWithPin('ana');
    const [device] = (await asOwner('get', '/devices')).body;
    expect((await asOwner('delete', `/devices/${device.id}`)).status).toBe(204);

    expectError(await asDevice(token, 'get', '/kiosk/staff'), 401, 'DEVICE_REVOKED');
    expectError(await asDevice(token, 'get', '/kiosk/who-is-in'), 401, 'DEVICE_REVOKED');
    expectError(await punch(token, staff.id), 401, 'DEVICE_REVOKED');
    expect((await asOwner('get', '/devices')).body[0].revoked).toBe(true);
    expectError(await asOwner('delete', '/devices/nope'), 404, 'NOT_FOUND');
  });

  it('is owner only', async () => {
    await createUser({ email: 'ana@test.com', role: 'staff' });
    const token = await loginToken('ana@test.com');
    const calls = [['post', '/devices/pairing-code'], ['get', '/devices'], ['delete', '/devices/x']] as const;
    for (const [method, path] of calls) {
      const staff = await request(app)[method](`/api${path}`).set('Authorization', `Bearer ${token}`);
      expectError(staff, 403, 'FORBIDDEN');
      expectError(await request(app)[method](`/api${path}`), 401, 'UNAUTHORIZED');
    }
  });
});

describe('kiosk', () => {
  it('needs a device token, not a bearer token', async () => {
    expectError(await asOwner('get', '/kiosk/staff'), 401, 'DEVICE_NOT_PAIRED');
    expectError(await asDevice('garbage', 'get', '/kiosk/staff'), 401, 'DEVICE_NOT_PAIRED');
    expectError(await request(app).post('/api/kiosk/punch'), 401, 'DEVICE_NOT_PAIRED');
  });

  it('lists only active staff, with id and name only', async () => {
    const token = await pairedToken();
    const ana = await createUser({ email: 'ana@test.com', role: 'staff' });
    await createUser({ email: 'off@test.com', role: 'staff', active: false });
    const res = await asDevice(token, 'get', '/kiosk/staff');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: ana.id, name: 'ana' }]);
  });

  it('punch toggles in and out, and who-is-in follows', async () => {
    const token = await pairedToken();
    const ana = await staffWithPin('ana');
    const whoIsIn = async () => (await asDevice(token, 'get', '/kiosk/who-is-in')).body;
    expect(await whoIsIn()).toEqual([]);

    const before = Date.now();
    const inRes = await asDevice(token, 'post', '/kiosk/punch').send({
      staffId: ana.id, pin: PIN, at: '2000-01-01T00:00:00.000Z',
    });
    expect(inRes.status).toBe(200);
    expect(inRes.body).toEqual({ staffName: 'ana', action: 'in', at: expect.any(String) });
    expect(new Date(inRes.body.at).getTime()).toBeGreaterThanOrEqual(before);
    expect(await whoIsIn()).toEqual([{ name: 'ana', since: inRes.body.at }]);

    const outRes = await punch(token, ana.id);
    expect(outRes.body).toMatchObject({ staffName: 'ana', action: 'out' });
    expect(await whoIsIn()).toEqual([]);

    const [device] = await prisma.device.findMany();
    const entries = await prisma.timeEntry.findMany();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      userId: ana.id,
      deviceId: device.id,
      clockIn: new Date(inRes.body.at),
      clockOut: new Date(outRes.body.at),
    });
    expect((await punch(token, ana.id)).body.action).toBe('in');
  });

  it('simultaneous punches never leave two open entries', async () => {
    const token = await pairedToken();
    const ana = await staffWithPin('ana');
    const results = await Promise.all([punch(token, ana.id), punch(token, ana.id), punch(token, ana.id)]);
    expect(results.map((r) => r.body.action).sort()).toEqual(['in', 'in', 'out']);
    expect(await prisma.timeEntry.count({ where: { clockOut: null } })).toBe(1);
    // The database enforces it too.
    await expect(prisma.timeEntry.create({ data: { userId: ana.id, clockIn: new Date() } })).rejects.toThrow();
  });

  it('refuses inactive staff and hides them from who-is-in', async () => {
    const token = await pairedToken();
    const ana = await staffWithPin('ana');
    await punch(token, ana.id);
    await prisma.user.update({ where: { id: ana.id }, data: { active: false } });
    expectError(await punch(token, ana.id), 403, 'STAFF_INACTIVE');
    expect((await asDevice(token, 'get', '/kiosk/who-is-in')).body).toEqual([]);
  });

  it('gives INVALID_PIN for a wrong PIN, no PIN set, an unknown id and an owner', async () => {
    const token = await pairedToken();
    const ana = await staffWithPin('ana');
    const noPin = await createUser({ email: 'ben@test.com', role: 'staff' });
    const owner = await prisma.user.findFirstOrThrow({ where: { role: 'owner' } });
    expectError(await punch(token, ana.id, '9999'), 401, 'INVALID_PIN');
    for (const id of [noPin.id, 'nope', owner.id]) {
      expectError(await punch(token, id), 401, 'INVALID_PIN');
    }
    expect(await prisma.timeEntry.count()).toBe(0);
  });
});

describe('PIN lockout', () => {
  it('locks one device after 5 failures and unlocks when they age out', async () => {
    const token = await pairedToken();
    const other = await pairedToken('Other');
    const ana = await staffWithPin('ana');
    for (let i = 0; i < 4; i++) expectError(await punch(token, ana.id, '9999'), 401, 'INVALID_PIN');
    // A correct punch in between must not reset the count.
    expect((await punch(token, ana.id)).status).toBe(200);
    expectError(await punch(token, ana.id, '9999'), 401, 'INVALID_PIN');

    expectError(await punch(token, ana.id), 429, 'TOO_MANY_ATTEMPTS');
    expect((await punch(other, ana.id)).status).toBe(200);

    await prisma.pinFailure.updateMany({ data: { at: new Date(Date.now() - 5 * 60_000 - 1) } });
    expect((await punch(token, ana.id)).status).toBe(200);
  });

  it('cannot be bypassed with parallel guesses', async () => {
    const token = await pairedToken();
    const ana = await staffWithPin('ana');
    const results = await Promise.all(Array.from({ length: 12 }, () => punch(token, ana.id, '9999')));
    expect(results.filter((r) => r.status === 401)).toHaveLength(5);
    expect(results.filter((r) => r.status === 429)).toHaveLength(7);
  });
});
