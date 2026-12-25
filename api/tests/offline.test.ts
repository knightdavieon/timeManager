import { randomUUID, webcrypto } from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import type { User } from '@prisma/client';
import { app, createUser, loginToken, resetDb } from './helpers';
import { prisma } from '../src/db';
import { hashPassword } from '../src/auth';
import { closeDueEntries } from '../src/autoClose';
import { getPinKey } from '../src/pinKey';
import { runExclusive } from '../src/queue';
import { sha256 } from '../src/tokens';

const PIN = '1234';
const MIN = 60_000;
/** Manila wall-clock time, e.g. at('12-01 22:00'). */
const at = (s: string) => new Date(`2026-${s.replace(' ', 'T')}${s.length === 11 ? ':00' : ''}+08:00`);
const setNow = (s: string | Date) => vi.setSystemTime(typeof s === 'string' ? at(s) : s);

let ana: User;
let owner: string;
let key: { id: string; publicKey: string };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  setNow('12-10 18:00');
  await resetDb();
  await createUser({ email: 'owner@test.com', role: 'owner' });
  owner = await loginToken('owner@test.com');
  ana = await staff('ana');
  await prisma.device.create({ data: { name: 'Tablet', tokenHash: sha256('dev') } });
  key = (await device('get', '/kiosk/config')).body.pinKey;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

async function staff(name: string) {
  const user = await createUser({ email: `${name}@test.com`, role: 'staff' });
  return prisma.user.update({ where: { id: user.id }, data: { pinHash: await hashPassword(PIN) } });
}
const device = (method: 'get' | 'post', path: string, token = 'dev') =>
  request(app)[method](`/api${path}`).set('X-Device-Token', token);
const asOwner = (method: 'get' | 'post', path: string) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${owner}`);
const online = (body: object) => device('post', '/kiosk/punch').send({ staffId: ana.id, pin: PIN, ...body });

/** Encrypts as the tablet does, with Web Crypto. */
async function encrypt(pin: string, publicKey = key.publicKey) {
  const algorithm = { name: 'RSA-OAEP', hash: 'SHA-256' };
  const spki = Buffer.from(publicKey, 'base64');
  const imported = await webcrypto.subtle.importKey('spki', spki, algorithm, false, ['encrypt']);
  return Buffer.from(await webcrypto.subtle.encrypt(algorithm, imported, Buffer.from(pin))).toString('base64');
}
async function saved(action: 'in' | 'out' | 'unknown', time: string | Date, over: { pin?: string; [k: string]: unknown } = {}) {
  const { pin = PIN, ...rest } = over;
  return {
    id: randomUUID() as string,
    staffId: ana.id,
    action,
    punchedAt: (typeof time === 'string' ? at(time) : time).toISOString(),
    pinKeyId: key.id,
    encryptedPin: await encrypt(pin),
    ...rest,
  };
}
const sendSync = (punches: unknown[], over: object = {}) =>
  device('post', '/kiosk/punches/sync').send({ sentAt: new Date().toISOString(), pendingCount: 0, punches, ...over });
async function sync(...punches: { id: string }[]) {
  const res = await sendSync(punches);
  expect(res.status).toBe(200);
  expect(Object.keys(res.body)).toEqual(['received']);
  expect([...res.body.received].sort()).toEqual(punches.map((p) => p.id).sort());
}
const entries = () => prisma.timeEntry.findMany({ orderBy: { clockIn: 'asc' } });
const issues = async () => (await asOwner('get', '/punch-issues')).body as any[];
const reasons = async () => (await issues()).map((i) => i.reason);
const decide = (id: string, how: 'approve' | 'reject', body?: object) =>
  asOwner('post', `/punch-issues/${id}/${how}`).send(body);
const timesheet = async () => (await asOwner('get', `/timesheet?staffId=${ana.id}`)).body[0];
const shift = (start: string, end: string) =>
  prisma.shift.create({ data: { staffId: ana.id, start: at(start), end: at(end) } });
function expectError(res: { status: number; body: any }, status: number, code: string) {
  expect([res.status, res.body.error?.code]).toEqual([status, code]);
}

describe('PIN key', () => {
  it('is the same in pairing and config, is made once, and never exposes the private key', async () => {
    const { code } = (await asOwner('post', '/devices/pairing-code')).body;
    const paired = await request(app).post('/api/devices/pair').send({ code, name: 'New' });
    expect(paired.body).toEqual({ deviceToken: expect.any(String), pinKey: key });
    expect(Object.keys(key).sort()).toEqual(['id', 'publicKey']);
    const config = await device('get', '/kiosk/config');
    expect(config.body).toEqual({ pinKey: key, serverTime: at('12-10 18:00').toISOString() });

    await prisma.pinKey.deleteMany();
    const made = await Promise.all([getPinKey(), getPinKey(), getPinKey()]);
    expect(await prisma.pinKey.count()).toBe(1);
    expect(new Set(made.map((k) => k.id)).size).toBe(1);
  });

  it('config needs a paired device', async () => {
    expectError(await device('get', '/kiosk/config', 'nope'), 401, 'DEVICE_NOT_PAIRED');
  });
});

describe('online punch with an id', () => {
  it('returns the first result when repeated, even at the same time, without punching twice', async () => {
    const id = randomUUID();
    const all = await Promise.all([online({ id }), online({ id }), online({ id: id.toUpperCase() })]);
    setNow('12-10 18:05');
    all.push(await online({ id }));
    for (const res of all) {
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ staffName: 'ana', action: 'in', at: at('12-10 18:00').toISOString() });
    }
    expect(await entries()).toHaveLength(1);
    expect((await entries())[0]).toMatchObject({ clockOut: null, clockInReceivedAt: at('12-10 18:00') });
    expect(await issues()).toEqual([]);
  });

  it('refuses the same id for someone else, and an id that is not a UUID', async () => {
    const id = randomUUID();
    await online({ id });
    const ben = await staff('ben');
    expectError(await online({ id, staffId: ben.id }), 400, 'VALIDATION_ERROR');
    expectError(await online({ id: 'nope' }), 400, 'VALIDATION_ERROR');
    expect(await entries()).toHaveLength(1);
  });

  it('a failed try does not use up the id', async () => {
    const id = randomUUID();
    expectError(await online({ id, pin: '9999' }), 401, 'INVALID_PIN');
    expect((await online({ id })).body.action).toBe('in');
  });

  it('still works without an id', async () => {
    expect((await online({})).body.action).toBe('in');
    setNow('12-10 19:00');
    expect((await online({})).body.action).toBe('out');
    expect((await entries())[0]).toMatchObject({
      clockIn: at('12-10 18:00'), clockOut: at('12-10 19:00'), clockOutReceivedAt: at('12-10 19:00'),
    });
    expect(await prisma.kioskPunch.count()).toBe(0);
  });

  it('never gives negative time after a synced clock-in from a fast tablet clock', async () => {
    await sync(await saved('in', '12-10 18:03'));
    expect((await online({})).body.action).toBe('out');
    expect((await entries())[0].clockOut).toEqual(at('12-10 18:03'));
  });
});

describe('sync', () => {
  it('applies punches by punchedAt, with the times of the tablet and of receipt', async () => {
    await sync(await saved('out', '12-10 17:30'), await saved('in', '12-10 09:00'));
    const [entry] = (await timesheet()).entries;
    expect(entry).toMatchObject({
      clockIn: at('12-10 09:00').toISOString(),
      clockOut: at('12-10 17:30').toISOString(),
      clockInReceivedAt: at('12-10 18:00').toISOString(),
      clockOutReceivedAt: at('12-10 18:00').toISOString(),
      autoClosed: false,
      flags: ['SYNC_GAP'],
      lateMinutes: null,
    });
    expect(await issues()).toEqual([]);
  });

  it('a retry, a repeat inside one request and a parallel request never punch twice', async () => {
    const punches = [await saved('in', '12-10 09:00'), await saved('out', '12-10 12:00')];
    const parallel = await Promise.all([sendSync(punches), sendSync([...punches, ...punches])]);
    for (const res of [...parallel, await sendSync(punches)]) {
      expect(res.body).toEqual({ received: punches.map((p) => p.id) });
    }
    expect(await entries()).toHaveLength(1);
    expect(await prisma.kioskPunch.count()).toBe(2);
  });

  it('the same id online and then by sync, or the other way round, counts once', async () => {
    const id = randomUUID();
    await online({ id });
    await sync(await saved('in', '12-10 17:59', { id }));
    expect(await entries()).toHaveLength(1);

    const out = await saved('out', '12-10 18:01');
    setNow('12-10 18:02');
    await sync(out);
    expect((await online({ id: out.id })).body).toEqual({ staffName: 'ana', action: 'out', at: out.punchedAt });
    expect(await entries()).toHaveLength(1);
    expect(await issues()).toEqual([]);
  });

  it('a held id sent online is neither applied nor reported as a success', async () => {
    const p = await saved('in', '12-10 17:00', { pin: '9999' });
    await sync(p);
    expectError(await online({ id: p.id }), 400, 'VALIDATION_ERROR');
    expect(await entries()).toEqual([]);
  });

  it('an id reused for someone else is not received', async () => {
    const p = await saved('in', '12-10 17:00');
    await sync(p);
    const ben = await staff('ben');
    expect((await sendSync([{ ...p, staffId: ben.id }])).body).toEqual({ received: [] });
  });

  it('a malformed punch stays on the tablet and does not block the others', async () => {
    const good = await saved('in', '12-10 17:00');
    const bad = [null, 'x', { ...good, id: 'nope' }, await saved('in', '12-10 17:00', { punchedAt: 'yesterday' })];
    const res = await sendSync([...bad, good], { pendingCount: 3 });
    expect(res.body).toEqual({ received: [good.id] });
    expect(await entries()).toHaveLength(1);
    expect((await asOwner('get', '/devices')).body[0].pendingCount).toBe(7);
  });

  it('a punch that cannot be stored is not received, leaves no entry, and works on retry', async () => {
    const ben = await staff('ben');
    const fails = await saved('in', '12-10 08:00');
    const works = await saved('in', '12-10 09:00', { staffId: ben.id });
    // Fails in the database, after the time entry was written in the same transaction.
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER fail_one BEFORE INSERT ON kiosk_punches WHEN NEW.id = '${fails.id}' BEGIN SELECT RAISE(ABORT, 'disk'); END`,
    );
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect((await sendSync([fails, works])).body).toEqual({ received: [works.id] });
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER fail_one');
    }
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain(fails.encryptedPin);
    expect((await entries()).map((e) => e.userId)).toEqual([ben.id]);
    await sync(fails);
    expect(await entries()).toHaveLength(2);
  });

  it('accepts 100 punches but not 101, and validates the request itself', async () => {
    const p = await saved('in', '12-10 17:00');
    const many = Array.from({ length: 100 }, (_, i) => ({
      ...p, id: randomUUID() as string, action: i % 2 ? 'out' : 'in', punchedAt: at('12-10 10:00').getTime() + i * 1000,
    })).map((x) => ({ ...x, punchedAt: new Date(x.punchedAt).toISOString() }));
    await sync(...many);
    expect(await entries()).toHaveLength(50);
    expectError(await sendSync([...many, p]), 400, 'VALIDATION_ERROR');
    expectError(await sendSync([], { sentAt: 'now' }), 400, 'VALIDATION_ERROR');
    expectError(await sendSync([], { pendingCount: -1 }), 400, 'VALIDATION_ERROR');
  });

  it('an empty check-in updates lastSyncAt and pendingCount', async () => {
    const devices = async () => (await asOwner('get', '/devices')).body[0];
    expect(await devices()).toMatchObject({ lastSyncAt: null, pendingCount: 0 });
    expect((await sendSync([], { pendingCount: 4 })).body).toEqual({ received: [] });
    expect(await devices()).toMatchObject({ lastSyncAt: at('12-10 18:00').toISOString(), pendingCount: 4 });
  });

  it('a revoked or unknown device is refused and nothing is stored', async () => {
    const body = { sentAt: new Date().toISOString(), pendingCount: 0, punches: [await saved('in', '12-10 17:00')] };
    expectError(await device('post', '/kiosk/punches/sync', 'nope').send(body), 401, 'DEVICE_NOT_PAIRED');
    await prisma.device.updateMany({ data: { revokedAt: new Date() } });
    expectError(await device('post', '/kiosk/punches/sync').send(body), 401, 'DEVICE_REVOKED');
    expect(await prisma.kioskPunch.count()).toBe(0);
    // After pairing again, the same punches are accepted.
    await prisma.device.create({ data: { name: 'Again', tokenHash: sha256('dev2') } });
    const res = await device('post', '/kiosk/punches/sync', 'dev2').send(body);
    expect(res.body).toEqual({ received: [body.punches[0].id] });
  });
});

describe('held punches', () => {
  it('holds a wrong PIN without saying so, storing the PIN or counting towards the lockout', async () => {
    const log = vi.spyOn(console, 'error');
    const wrong = await Promise.all(
      Array.from({ length: 6 }, (_, i) => saved('in', `12-10 17:0${i}`, { pin: '987654' })),
    );
    await sync(...wrong);
    await sync(await saved('in', '12-10 17:10', { encryptedPin: 'not encrypted' }));
    expect(await reasons()).toEqual(Array(7).fill('WRONG_PIN'));
    expect(await entries()).toEqual([]);
    expect(await prisma.pinFailure.count()).toBe(0);
    expect((await online({})).status).toBe(200);
    const stored = JSON.stringify([await prisma.kioskPunch.findMany(), await issues()]);
    expect(stored).not.toContain('987654');
    expect(stored).not.toContain(wrong[0].encryptedPin);
    expect(log).not.toHaveBeenCalled();
  });

  it('lists an issue in the contract shape', async () => {
    const p = await saved('in', '12-10 16:00', { pin: '9999' });
    await sync(p);
    expect(await issues()).toEqual([{
      id: p.id, staffId: ana.id, staffName: 'ana', action: 'in', punchedAt: p.punchedAt,
      receivedAt: at('12-10 18:00').toISOString(), deviceId: expect.any(String), reason: 'WRONG_PIN',
      flags: ['SYNC_GAP'], status: 'open', decidedBy: null, decidedAt: null,
    }]);
  });

  it('holds an unknown key, unknown staff and inactive staff', async () => {
    await prisma.user.update({ where: { id: ana.id }, data: { active: false } });
    await sync(
      await saved('in', '12-10 15:00', { pinKeyId: 'old' }),
      await saved('in', '12-10 16:00', { staffId: 'nobody' }),
      await saved('in', '12-10 17:00'),
    );
    expect(await reasons()).toEqual(['UNKNOWN_KEY', 'WRONG_PIN', 'STAFF_INACTIVE']);
    expect(await entries()).toEqual([]);
  });

  it('holds a future time beyond the 5 minutes allowed for clocks', async () => {
    const ben = await staff('ben');
    await sync(await saved('in', '12-10 18:05'), await saved('in', '12-10 18:05:01', { staffId: ben.id }));
    expect(await reasons()).toEqual(['FUTURE_TIME']);
    expect(await entries()).toHaveLength(1);
  });

  it('holds an in while clocked in, and an out with nothing to close', async () => {
    await sync(await saved('out', '12-10 08:00'), await saved('in', '12-10 09:00'), await saved('in', '12-10 10:00'));
    await sync(await saved('out', '12-10 09:00')); // not after clockIn
    expect(await reasons()).toEqual(['UNMATCHED', 'UNMATCHED', 'UNMATCHED']);
    expect((await timesheet()).totalMinutes).toBe(0);
    await sync(await saved('out', '12-10 12:00'));
    await sync(await saved('out', '12-10 13:00')); // a real clock-out is never replaced
    expect((await timesheet()).totalMinutes).toBe(180);
  });

  it('holds punches that would overlap finished work', async () => {
    await sync(await saved('in', '12-10 13:00'), await saved('out', '12-10 17:00'));
    await sync(await saved('in', '12-10 14:00'));
    await sync(await saved('in', '12-10 09:00'), await saved('out', '12-10 12:00')); // fits before it
    expect(await reasons()).toEqual(['OVERLAP']);
    expect((await timesheet()).totalMinutes).toBe(420);
  });
});

describe('a real clock-out after an automatic one', () => {
  it('replaces it up to midnight, and not later', async () => {
    for (const [out, ok] of [['12-10 00:00', true], ['12-10 00:01', false], ['12-09 17:00', true]] as const) {
      await prisma.kioskPunch.deleteMany();
      await prisma.timeEntry.deleteMany();
      await sync(await saved('in', '12-09 09:00'));
      expect((await entries())[0]).toMatchObject({ clockOut: at('12-10 00:00'), autoClosed: true });
      await sync(await saved('out', out));
      expect((await entries())[0]).toMatchObject({ clockOut: at(ok ? out : '12-10 00:00'), autoClosed: !ok });
      expect(await reasons()).toEqual(ok ? [] : ['UNMATCHED']);
    }
  });

  it('overnight: up to 60 minutes after the shift, even if the shift is deleted later', async () => {
    const night = await shift('12-08 22:00', '12-09 06:00');
    await sync(await saved('in', '12-08 22:00'));
    expect((await entries())[0]).toMatchObject({ clockOut: at('12-09 06:00'), autoClosed: true });
    await prisma.shift.delete({ where: { id: night.id } });
    await sync(await saved('out', '12-09 07:01'));
    expect(await reasons()).toEqual(['UNMATCHED']);
    await sync(await saved('out', '12-09 07:00'));
    expect(await entries()).toMatchObject([{ clockOut: at('12-09 07:00'), autoClosed: false }]);
    expect((await timesheet()).totalMinutes).toBe(540);
  });

  it('works for an entry closed by the sweep, including before this release', async () => {
    await prisma.timeEntry.create({ data: { userId: ana.id, clockIn: at('12-09 09:00') } });
    await runExclusive(() => closeDueEntries(new Date()));
    await prisma.timeEntry.updateMany({ data: { autoCloseDueAt: null } });
    await sync(await saved('out', '12-09 17:00'));
    expect(await entries()).toMatchObject([{ clockOut: at('12-09 17:00'), autoClosed: false }]);
  });

  it('several days in one sync, with a forgotten clock-out in between', async () => {
    await sync(
      await saved('in', '12-08 09:00'),
      await saved('in', '12-09 09:00'), await saved('out', '12-09 17:00'),
      await saved('in', '12-10 09:00'),
    );
    expect((await entries()).map((e) => [e.clockOut, e.autoClosed])).toEqual([
      [at('12-09 00:00'), true], [at('12-09 17:00'), false], [null, false],
    ]);
    expect(await issues()).toEqual([]);
  });
});

describe('flags', () => {
  const flagsAfter = async (punchedAt: Date, sentAt = new Date()) => {
    await prisma.timeEntry.deleteMany();
    const p = await saved('in', punchedAt);
    expect((await sendSync([p], { sentAt: sentAt.toISOString() })).body.received).toEqual([p.id]);
    return (await timesheet()).entries[0].flags;
  };
  const ago = (ms: number) => new Date(Date.now() - ms);

  it('SYNC_GAP only after more than 1 hour', async () => {
    expect(await flagsAfter(ago(60 * MIN))).toEqual([]);
    expect(await flagsAfter(ago(60 * MIN + 1))).toEqual(['SYNC_GAP']);
  });

  it('CLOCK_WRONG only beyond 5 minutes, either way', async () => {
    for (const sign of [1, -1]) {
      expect(await flagsAfter(ago(MIN), ago(sign * 5 * MIN))).toEqual([]);
      expect(await flagsAfter(ago(MIN), ago(sign * (5 * MIN + 1)))).toEqual(['CLOCK_WRONG']);
    }
    expect(await flagsAfter(ago(61 * MIN), ago(6 * MIN))).toEqual(['SYNC_GAP', 'CLOCK_WRONG']);
  });

  it('an entry has the flags of both its punches, and none when online', async () => {
    await sync(await saved('in', '12-10 09:00'));
    await sync(await saved('out', '12-10 17:59'));
    await online({});
    expect((await timesheet()).entries.map((e: any) => e.flags)).toEqual([['SYNC_GAP'], []]);
  });
});

describe('lateMinutes', () => {
  const late = async () => (await timesheet()).entries.map((e: any) => e.lateMinutes);

  it.each([['09:15', null], ['09:16', 16], ['09:30', 30], ['08:50', null]])('in at %s for 09:00: %s', async (t, expected) => {
    await shift('12-10 09:00', '12-10 17:00');
    await sync(await saved('in', `12-10 ${t}`));
    expect(await late()).toEqual([expected]);
  });

  it('is null with no shift, or once the shift is over', async () => {
    await shift('12-10 09:00', '12-10 11:00');
    await sync(await saved('in', '12-09 11:00'));
    await sync(await saved('in', '12-10 11:00'), await saved('out', '12-10 12:00'));
    expect(await late()).toEqual([null, null]);
  });

  it('only the first clock-in of a shift counts, also outside the requested range', async () => {
    await shift('12-10 09:00', '12-10 17:00');
    await sync(await saved('in', '12-10 09:20'), await saved('out', '12-10 12:00'), await saved('in', '12-10 13:00'));
    expect(await late()).toEqual([20, null]);
    const from = at('12-10 12:30').toISOString();
    const res = await asOwner('get', `/timesheet?staffId=${ana.id}&from=${from}`);
    expect(res.body[0].entries.map((e: any) => e.lateMinutes)).toEqual([null]);
    const mine = await request(app)
      .get('/api/me/entries')
      .set('Authorization', `Bearer ${await loginToken('ana@test.com')}`);
    expect(mine.body.map((e: any) => e.lateMinutes)).toEqual([20, null]);
  });

  it('an entry that ended before the shift does not count as its first clock-in', async () => {
    await shift('12-10 13:00', '12-10 17:00');
    await sync(await saved('in', '12-10 08:00'), await saved('out', '12-10 13:00'), await saved('in', '12-10 13:40'));
    expect(await late()).toEqual([null, 40]);
  });

  it('works for an overnight shift, before and after midnight', async () => {
    await shift('12-08 22:00', '12-09 06:00');
    await sync(await saved('in', '12-09 00:30'), await saved('out', '12-09 02:00'), await saved('in', '12-09 03:00'));
    expect(await late()).toEqual([150, null]);
  });

  it('moves to an earlier clock-in that is approved later', async () => {
    await shift('12-10 09:00', '12-10 17:00');
    const [i, o] = [await saved('in', '12-10 09:00', { pin: '9999' }), await saved('out', '12-10 12:00')];
    await sync(i, o, await saved('in', '12-10 13:00'), await saved('out', '12-10 17:00'));
    expect(await late()).toEqual([240]);
    expect((await decide(i.id, 'approve')).status).toBe(204); // with its clock-out
    expect(await late()).toEqual([null, null]);
    expect((await timesheet()).totalMinutes).toBe(420);
  });
});

describe('owner review', () => {
  it('approve applies the punch with its own times and flags, and keeps the record', async () => {
    const p = await saved('in', '12-10 09:00', { pin: '9999' });
    await sync(p);
    setNow('12-10 19:00');
    expect((await decide(p.id, 'approve')).status).toBe(204);
    expect(await entries()).toMatchObject([
      { clockIn: at('12-10 09:00'), clockInReceivedAt: at('12-10 18:00'), flags: 'SYNC_GAP', clockOut: null },
    ]);
    expect(await issues()).toMatchObject([
      { status: 'approved', reason: 'WRONG_PIN', decidedBy: 'owner', decidedAt: at('12-10 19:00').toISOString() },
    ]);
    await sync(p); // still never applied twice
    expect(await entries()).toHaveLength(1);
  });

  it('a punch that does not fit is a conflict and stays open', async () => {
    const out = await saved('out', '12-10 17:00');
    await sync(out);
    expectError(await decide(out.id, 'approve'), 409, 'PUNCH_CONFLICT');
    expect(await issues()).toMatchObject([{ status: 'open', decidedBy: null, decidedAt: null }]);
    await sync(await saved('in', '12-10 09:00'));
    expect((await decide(out.id, 'approve')).status).toBe(204);
    expect((await timesheet()).totalMinutes).toBe(480);
  });

  it("yesterday's held pair can be approved while the person is clocked in today", async () => {
    const [i, o] = [await saved('in', '12-09 09:00', { pin: '9999' }), await saved('out', '12-09 17:00')];
    await sync(i, o);
    await online({});
    expect((await decide(i.id, 'approve')).status).toBe(204);
    expectError(await decide(o.id, 'approve'), 409, 'ALREADY_DECIDED'); // approved with its clock-in
    expect((await issues()).map((x) => [x.status, x.decidedBy])).toEqual(Array(2).fill(['approved', 'owner']));
    expect(await entries()).toMatchObject([
      { clockIn: at('12-09 09:00'), clockOut: at('12-09 17:00'), autoClosed: false },
      { clockOut: null },
    ]);
  });

  it('a future time cannot be approved until it has passed', async () => {
    const p = await saved('in', '12-10 20:00');
    await sync(p);
    expectError(await decide(p.id, 'approve'), 409, 'PUNCH_CONFLICT');
    setNow('12-10 20:00');
    expect((await decide(p.id, 'approve')).status).toBe(204);
  });

  it('reject applies nothing; a decision is final, even when made twice at once', async () => {
    const [a, b] = [await saved('in', '12-10 09:00', { pin: '9' }), await saved('in', '12-10 10:00', { pin: '9' })];
    await sync(a, b);
    expect((await decide(a.id, 'reject')).status).toBe(204);
    expect(await entries()).toEqual([]);
    for (const how of ['approve', 'reject'] as const) expectError(await decide(a.id, how), 409, 'ALREADY_DECIDED');
    const both = await Promise.all([decide(b.id, 'approve'), decide(b.id, 'approve')]);
    expect(both.map((r) => r.status).sort()).toEqual([204, 409]);
    expect((await issues()).map((i) => i.status)).toEqual(['rejected', 'approved']);
  });

  it('unknown ids and punches that were never held are NOT_FOUND', async () => {
    const applied = await saved('in', '12-10 09:00');
    await sync(applied);
    for (const id of ['nope', applied.id]) {
      for (const how of ['approve', 'reject'] as const) expectError(await decide(id, how), 404, 'NOT_FOUND');
    }
  });

  it('is owner only', async () => {
    const token = await loginToken('ana@test.com');
    const calls = [['get', ''], ['post', '/x/approve'], ['post', '/x/reject']] as const;
    for (const [method, path] of calls) {
      const call = () => request(app)[method](`/api/punch-issues${path}`);
      expectError(await call().set('Authorization', `Bearer ${token}`), 403, 'FORBIDDEN');
      expectError(await call().set('X-Device-Token', 'dev'), 401, 'UNAUTHORIZED');
    }
  });
});

describe('unanswered punches', () => {
  it('are held as NO_ACTION, or WRONG_PIN, and never change the entries', async () => {
    await sync(await saved('in', '12-10 09:00'));
    await sync(
      await saved('unknown', '12-10 12:00'),
      await saved('unknown', '12-10 13:00', { pin: '9999' }),
      await saved('unknown', '12-10 14:00', { pinKeyId: 'old' }),
      await saved('unknown', '12-10 19:00'),
    );
    expect((await issues()).map((i) => [i.action, i.reason])).toEqual([
      ['unknown', 'NO_ACTION'], ['unknown', 'WRONG_PIN'], ['unknown', 'NO_ACTION'], ['unknown', 'NO_ACTION'],
    ]);
    expect(await entries()).toMatchObject([{ clockOut: null }]);
  });

  it('need the action when approved, which is then stored', async () => {
    const [i, o] = [await saved('unknown', '12-10 09:00'), await saved('unknown', '12-10 12:00')];
    await sync(i, o);
    for (const body of [undefined, {}, { action: 'unknown' }, { action: null }]) {
      expectError(await decide(i.id, 'approve', body), 400, 'VALIDATION_ERROR');
    }
    expectError(await decide(o.id, 'approve', { action: 'out' }), 409, 'PUNCH_CONFLICT');
    expect((await issues()).map((x) => [x.action, x.status])).toEqual([['unknown', 'open'], ['out', 'open']]);
    expect((await decide(i.id, 'approve', { action: 'in' })).status).toBe(204);
    expect((await decide(o.id, 'approve', { action: 'out' })).status).toBe(204);
    expect((await issues()).map((x) => [x.action, x.reason])).toEqual([['in', 'NO_ACTION'], ['out', 'NO_ACTION']]);
    expect((await timesheet()).totalMinutes).toBe(180);
    expect((await online({ id: i.id })).body).toEqual({ staffName: 'ana', action: 'in', at: i.punchedAt });
  });

  it('the action is ignored for a punch that has one, and rejecting needs none', async () => {
    const [i, u] = [await saved('in', '12-10 09:00', { pin: '9999' }), await saved('unknown', '12-10 12:00')];
    await sync(i, u);
    expect((await decide(i.id, 'approve', { action: 'nonsense' })).status).toBe(204);
    expect(await entries()).toMatchObject([{ clockIn: at('12-10 09:00'), clockOut: null }]);
    expect((await decide(u.id, 'reject')).status).toBe(204);
  });
});

describe('saved answers', () => {
  const answers = async () => (await issues()).map((x) => [x.action, x.reason, x.status]);
  let i: { id: string };
  let o: { id: string };
  let before: Awaited<ReturnType<typeof entries>>;

  /** Two unanswered punches before an existing entry. */
  beforeEach(async () => {
    [i, o] = [await saved('unknown', '12-10 09:00'), await saved('unknown', '12-10 12:00')];
    await sync(await saved('in', '12-10 13:00'), await saved('out', '12-10 17:00'));
    await sync(i, o);
    before = await entries();
    expect(before).toHaveLength(1);
  });
  async function expectConflict(id: string, body?: object) {
    expectError(await decide(id, 'approve', body), 409, 'PUNCH_CONFLICT');
    expect(await entries()).toEqual(before);
  }
  async function expectOnePair() {
    expect(await answers()).toEqual([['in', 'NO_ACTION', 'approved'], ['out', 'NO_ACTION', 'approved']]);
    const all = await entries();
    expect(all).toHaveLength(2);
    expect(all[0]).toMatchObject({ clockIn: at('12-10 09:00'), clockOut: at('12-10 12:00'), autoClosed: false });
    expect(all[1]).toEqual(before[0]);
    expect((await timesheet()).totalMinutes).toBe(3 * 60 + 4 * 60);
  }

  it('the out answered first: the in then applies both', async () => {
    await expectConflict(o.id, { action: 'out' });
    expect(await answers()).toEqual([['unknown', 'NO_ACTION', 'open'], ['out', 'NO_ACTION', 'open']]);
    expect((await issues())[1]).toMatchObject({ decidedBy: null, decidedAt: null });
    expect((await decide(i.id, 'approve', { action: 'in' })).status).toBe(204);
    await expectOnePair();
  });

  it('the in answered first: both are saved, and approving the in with no action applies both', async () => {
    await expectConflict(i.id, { action: 'in' });
    await expectConflict(o.id, { action: 'out' });
    expect(await answers()).toEqual([['in', 'NO_ACTION', 'open'], ['out', 'NO_ACTION', 'open']]);
    expect((await decide(i.id, 'approve')).status).toBe(204);
    await expectOnePair();
  });

  it('can be changed while open, and the new answer is the one that counts', async () => {
    await expectConflict(i.id, { action: 'out' });
    await expectConflict(o.id, { action: 'in' });
    expect(await answers()).toEqual([['out', 'NO_ACTION', 'open'], ['in', 'NO_ACTION', 'open']]);
    await expectConflict(i.id, { action: 'in' }); // 12:00 is no longer an out
    await expectConflict(o.id, { action: 'out' });
    expect((await decide(i.id, 'approve', {})).status).toBe(204);
    await expectOnePair();
    expectError(await decide(o.id, 'approve', { action: 'in' }), 409, 'ALREADY_DECIDED');
    expect((await issues())[1].action).toBe('out');
  });

  it('no action keeps the saved one, an invalid one changes nothing, and it can still be rejected', async () => {
    await expectConflict(o.id, { action: 'out' });
    await expectConflict(o.id);
    await expectConflict(o.id, { action: null });
    expectError(await decide(o.id, 'approve', { action: 'nonsense' }), 400, 'VALIDATION_ERROR');
    expect((await issues())[1]).toMatchObject({ action: 'out', status: 'open' });
    expect((await decide(o.id, 'reject')).status).toBe(204);
    await expectConflict(i.id, { action: 'in' }); // a rejected out does not count
    expect(await answers()).toEqual([['in', 'NO_ACTION', 'open'], ['out', 'NO_ACTION', 'rejected']]);
  });

  it('only NO_ACTION punches save an answer', async () => {
    const wrongPin = await saved('unknown', '12-10 10:00', { pin: '9999' });
    const held = await saved('out', '12-10 18:00');
    await sync(wrongPin, held);
    await expectConflict(wrongPin.id, { action: 'out' });
    await expectConflict(held.id, { action: 'in' });
    expect((await issues()).filter((x) => x.reason !== 'NO_ACTION').map((x) => x.action)).toEqual(['unknown', 'out']);
  });
});

describe('no overlapping hours', () => {
  const spans = async () => (await entries()).map((e) => [e.clockIn, e.clockOut]);
  const day = [[at('12-10 09:00'), at('12-10 12:00')], [at('12-10 13:00'), at('12-10 17:00')]];
  const four = () =>
    Promise.all([
      saved('in', '12-10 09:00'), saved('out', '12-10 12:00'), saved('in', '12-10 13:00'), saved('out', '12-10 17:00'),
    ]);
  async function expectNoOverlap(note: string) {
    const all = await entries();
    all.slice(1).forEach((e, i) => {
      expect(all[i].clockOut, note).not.toBeNull();
      expect(all[i].clockOut!.getTime(), note).toBeLessThanOrEqual(e.clockIn.getTime());
    });
  }
  async function clear() {
    await prisma.kioskPunch.deleteMany();
    await prisma.timeEntry.deleteMany();
  }

  it('four punches in one request, in any order', async () => {
    const p = await four();
    const orders = p.flatMap((a) =>
      p.flatMap((b) => p.flatMap((c) => p.filter((d) => new Set([a, b, c, d]).size === 4).map((d) => [a, b, c, d]))),
    );
    expect(orders).toHaveLength(24);
    for (const order of orders) {
      await clear();
      await sync(...order);
      expect(await spans()).toEqual(day);
    }
    expect(await issues()).toEqual([]);
  });

  // On the day itself, and two days later when open entries are already due to be closed.
  it.each(['12-10 18:00', '12-12 10:00'])('four punches split over two requests in every way, at %s', async (now) => {
    setNow(now);
    owner = await loginToken('owner@test.com');
    const p = await four();
    for (let mask = 0; mask < 16; mask++) {
      await clear();
      await sync(...p.filter((_, i) => mask & (1 << i)));
      await expectNoOverlap(`first request of ${mask}`);
      await sync(...p.filter((_, i) => !(mask & (1 << i))));
      await expectNoOverlap(`both requests of ${mask}`);
      const held = await issues();
      if ([0, 3, 12, 15].includes(mask)) expect([held, await spans()], `${mask}`).toEqual([[], day]);
      // Whatever the owner then approves, nothing overlaps.
      for (const { id } of [...held, ...held]) {
        const { status } = await decide(id, 'approve');
        expect([204, 409]).toContain(status);
        await expectNoOverlap(`approvals of ${mask}`);
      }
    }
  });

  it('holds an earlier in without its out, and approving it approves the held out as well', async () => {
    await sync(await saved('in', '12-10 13:00'));
    const [i, o] = [await saved('in', '12-10 09:00'), await saved('out', '12-10 13:00')];
    await sync(i);
    expect(await reasons()).toEqual(['OVERLAP']);
    expectError(await decide(i.id, 'approve'), 409, 'PUNCH_CONFLICT');
    expect(await issues()).toMatchObject([{ status: 'open' }]);
    expect(await entries()).toHaveLength(1);

    await sync(o); // no entry to close
    expect(await reasons()).toEqual(['OVERLAP', 'UNMATCHED']);
    expect((await decide(i.id, 'approve')).status).toBe(204);
    expect((await issues()).map((x) => x.status)).toEqual(['approved', 'approved']);
    expect(await spans()).toEqual([[at('12-10 09:00'), at('12-10 13:00')], [at('12-10 13:00'), null]]); // may touch
  });

  it('an out that ends after the next entry starts, has a wrong PIN or is of someone else does not count', async () => {
    const ben = await staff('ben');
    await sync(await saved('in', '12-10 13:00'), await saved('out', '12-10 17:00'));
    await sync(
      await saved('in', '12-10 09:00'),
      await saved('out', '12-10 10:00', { pin: '9999' }),
      await saved('out', '12-10 11:00', { staffId: ben.id }),
      await saved('out', '12-10 13:01'),
    );
    expect(await reasons()).toEqual(['OVERLAP', 'WRONG_PIN', 'UNMATCHED', 'UNMATCHED']);
    expect(await spans()).toEqual([day[1]]);
  });

  it('an earlier pair that cannot be stored stays on the tablet as a whole', async () => {
    await sync(await saved('in', '12-10 13:00'));
    const pair = [await saved('in', '12-10 09:00'), await saved('out', '12-10 12:00')];
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER fail_one BEFORE INSERT ON kiosk_punches WHEN NEW.id = '${pair[1].id}' BEGIN SELECT RAISE(ABORT, 'disk'); END`,
    );
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect((await sendSync(pair)).body).toEqual({ received: [] });
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER fail_one');
    }
    expect((await asOwner('get', '/devices')).body[0].pendingCount).toBe(2);
    expect(await entries()).toHaveLength(1);
    await sync(...pair);
    expect(await spans()).toEqual([day[0], [at('12-10 13:00'), null]]);
    expect(await issues()).toEqual([]);
  });

  it('a late out never extends an automatically closed entry over a later one', async () => {
    await shift('12-08 22:00', '12-09 06:00');
    await sync(await saved('in', '12-08 22:00')); // closed at 06:00, a real out may come until 07:00
    await sync(await saved('in', '12-09 06:30'), await saved('out', '12-09 06:40'));
    await sync(await saved('out', '12-09 06:50'));
    expect(await reasons()).toEqual(['OVERLAP']);
    await expectNoOverlap('late out');
  });

  it('an open entry left before a later one by an older release is closed where that one starts', async () => {
    await prisma.timeEntry.createMany({
      data: [
        { userId: ana.id, clockIn: at('12-10 09:00') },
        { userId: ana.id, clockIn: at('12-10 13:00'), clockOut: at('12-10 17:00') },
      ],
    });
    expect((await online({})).body.action).toBe('in');
    expect(await entries()).toMatchObject([
      { clockOut: at('12-10 13:00'), autoClosed: true },
      { clockOut: at('12-10 17:00'), autoClosed: false },
      { clockIn: at('12-10 18:00'), clockOut: null },
    ]);
  });

  it('an online in just after a synced out from a fast tablet clock starts where that ended', async () => {
    await sync(await saved('in', '12-10 17:00'), await saved('out', '12-10 18:03'));
    expect((await online({})).body.action).toBe('in');
    expect((await entries())[1].clockIn).toEqual(at('12-10 18:03'));
    await expectNoOverlap('online');
  });
});
