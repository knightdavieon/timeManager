import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { User } from '@prisma/client';
import { app, createUser, loginToken, resetDb } from './helpers';
import { hashPassword } from '../src/auth';
import { closeDueEntries } from '../src/autoClose';
import { prisma } from '../src/db';
import { inCurrentCutoff } from '../src/manila';
import { sha256 } from '../src/tokens';

const PIN = '4821';
/** Manila wall-clock time, e.g. at('12-10 22:00'). */
const at = (s: string) => new Date(`2026-${s.replace(' ', 'T')}:00+08:00`);
const setNow = (s: string) => vi.setSystemTime(at(s));

let ana: User;
let ownerId: string;
let owner: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  setNow('12-10 18:00');
  await resetDb();
  ownerId = (await createUser({ email: 'owner@test.com', role: 'owner' })).id;
  owner = await loginToken('owner@test.com');
  ana = await staff('ana');
  await prisma.device.create({ data: { name: 'Tablet', tokenHash: sha256('dev') } });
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
const kiosk = (path: string, body: object, token = 'dev') =>
  request(app).post(`/api/kiosk/${path}`).set('X-Device-Token', token).send(body);
const asOwner = (method: 'get' | 'post', path: string, token = owner) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${token}`);

/** A correction for the Manila date in `start`. */
const correction = (start: string, end: string, over: object = {}) =>
  kiosk('corrections', {
    staffId: ana.id, pin: PIN, date: `2026-${start.slice(0, 5)}`,
    clockIn: at(start).toISOString(), clockOut: at(end).toISOString(), reason: 'Forgot', ...over,
  });
const leave = (over: object = {}) =>
  kiosk('leave', { staffId: ana.id, pin: PIN, fromDate: '2026-12-20', toDate: '2026-12-22', reason: 'Trip', ...over });
async function filed(res: PromiseLike<{ status: number; body: any }>): Promise<string> {
  const { status, body } = await res;
  expect([status, body]).toEqual([201, { id: expect.any(String) }]);
  return body.id;
}
const entry = (start: string, end: string | null, over: object = {}) =>
  prisma.timeEntry.create({ data: { userId: ana.id, clockIn: at(start), clockOut: end && at(end), ...over } });
const entries = () => prisma.timeEntry.findMany({ where: { userId: ana.id }, orderBy: { clockIn: 'asc' } });
const list = async (path = '/corrections') => (await asOwner('get', path)).body as any[];
const approve = (id: string, path = 'corrections', replaceEntryIds: string[] = []) =>
  asOwner('post', `/${path}/${id}/approve`).send({ replaceEntryIds });
const replace = (id: string, ...chosen: { id: string }[]) => approve(id, 'corrections', chosen.map((e) => e.id));
const times = (e: { clockIn: Date; clockOut: Date | null }) => ({
  clockIn: e.clockIn.toISOString(), clockOut: e.clockOut?.toISOString() ?? null,
});
const reject = (id: string, path = 'corrections') => asOwner('post', `/${path}/${id}/reject`);
function expectError(res: { status: number; body: any }, status: number, code: string) {
  expect([res.status, res.body.error?.code]).toEqual([status, code]);
}

describe('filing, both kinds', () => {
  const kinds = { corrections: (o?: object) => correction('12-10 08:00', '12-10 17:00', o), leave };

  it('shares one PIN lockout with punching', async () => {
    const wrong = { pin: '0000' };
    expectError(await kinds.corrections(wrong), 401, 'INVALID_PIN');
    expectError(await kinds.corrections({ staffId: 'nobody' }), 401, 'INVALID_PIN');
    expectError(await leave(wrong), 401, 'INVALID_PIN');
    expectError(await leave({ pin: 'abc' }), 401, 'INVALID_PIN');
    expectError(await kiosk('punch', { staffId: ana.id, pin: '0000' }), 401, 'INVALID_PIN');
    expectError(await kinds.corrections(), 429, 'TOO_MANY_ATTEMPTS');
    expectError(await leave(), 429, 'TOO_MANY_ATTEMPTS');
    expectError(await kiosk('punch', { staffId: ana.id, pin: PIN }), 429, 'TOO_MANY_ATTEMPTS');
    setNow('12-10 18:06');
    await filed(leave());
  });

  it('counts parallel wrong PINs one at a time', async () => {
    const all = await Promise.all(Array.from({ length: 7 }, () => leave({ pin: '0000' })));
    expect(all.map((r) => r.status).sort()).toEqual([401, 401, 401, 401, 401, 429, 429]);
  });

  it.each(['corrections', 'leave'] as const)('%s: needs a paired device and active staff', async (path) => {
    expectError(await kiosk(path, {}, 'nope'), 401, 'DEVICE_NOT_PAIRED');
    await prisma.user.update({ where: { id: ana.id }, data: { active: false } });
    expectError(await kinds[path](), 403, 'STAFF_INACTIVE');
    await prisma.device.updateMany({ data: { revokedAt: new Date() } });
    expectError(await kinds[path](), 401, 'DEVICE_REVOKED');
  });

  it.each(['corrections', 'leave'] as const)('%s: needs a PIN and a reason, and never keeps or shows the PIN', async (path) => {
    const logs = (['log', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m));
    for (const bad of [{ pin: undefined }, { pin: 4821 }, { reason: undefined }, { reason: '  ' }, { reason: 'x'.repeat(501) }]) {
      expectError(await kinds[path](bad), 400, 'VALIDATION_ERROR');
    }
    expect(await prisma.pinFailure.count()).toBe(0);
    await filed(kinds[path]());
    const stored = [await prisma.correctionRequest.findMany(), await prisma.leaveRequest.findMany(), await list(`/${path}`)];
    // Ids and times can contain any digits, so look at the values one by one.
    const values = stored.flat().flatMap((row) => Object.entries(row));
    expect(values.filter(([k, v]) => /pin/i.test(k) || v === PIN)).toEqual([]);
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });

  it.each(['corrections', 'leave'] as const)('%s: only the owner can list and decide', async (path) => {
    const id = await filed(kinds[path]());
    const token = await loginToken('ana@test.com');
    for (const [method, url] of [['get', ''], ['post', `/${id}/approve`], ['post', `/${id}/reject`]] as const) {
      expect((await request(app)[method](`/api/${path}${url}`)).status).toBe(401);
      expectError(await asOwner(method, `/${path}${url}`, token), 403, 'FORBIDDEN');
    }
    expect((await list(`/${path}`))[0].status).toBe('open');
  });

  it.each(['corrections', 'leave'] as const)('%s: is decided once', async (path) => {
    const id = await filed(kinds[path]());
    const both = await Promise.all([approve(id, path), approve(id, path)]);
    expect(both.map((r) => r.status).sort()).toEqual([204, 409]);
    expectError(await reject(id, path), 409, 'ALREADY_DECIDED');
    expectError(await approve('nope', path), 404, 'NOT_FOUND');
    expectError(await reject('nope', path), 404, 'NOT_FOUND');
  });
});

describe('the current cutoff', () => {
  it('is day 1 to 15 or 16 to month end, in Manila', () => {
    const check = (now: string, date: string) => inCurrentCutoff(date, at(now), 15);
    expect(check('12-15 23:59', '2026-12-01')).toBe(true);
    expect(check('12-15 23:59', '2026-12-15')).toBe(true);
    expect(check('12-15 23:59', '2026-12-16')).toBe(false);
    expect(check('12-16 00:00', '2026-12-15')).toBe(false);
    expect(check('12-16 00:00', '2026-12-31')).toBe(true);
    expect(check('12-01 00:00', '2026-11-30')).toBe(false);
    expect(check('12-10 00:00', '2025-12-10')).toBe(false);
  });

  it('limits filing, but not a later decision', async () => {
    setNow('12-15 23:59');
    const id = await filed(correction('12-01 08:00', '12-01 17:00'));
    expectError(await correction('11-30 08:00', '11-30 17:00'), 400, 'OUTSIDE_CUTOFF');
    setNow('12-16 00:00');
    expectError(await correction('12-15 08:00', '12-15 17:00'), 400, 'OUTSIDE_CUTOFF');
    owner = await loginToken('owner@test.com'); // the first token has expired
    expect((await approve(id)).status).toBe(204);
    expect(await entries()).toHaveLength(1);
  });
});

describe('corrections', () => {
  it('refuses times that make no sense', async () => {
    const bad = [
      correction('12-10 17:00', '12-10 08:00'),
      correction('12-10 08:00', '12-10 08:00'),
      correction('12-10 08:00', '12-10 18:01'), // in the future
      correction('12-08 08:00', '12-09 08:01'), // over 24 hours
      correction('12-09 08:00', '12-09 17:00', { date: '2026-12-08' }),
      correction('12-09 08:00', '12-09 17:00', { date: '2026-02-30' }),
      correction('12-09 08:00', '12-09 17:00', { clockIn: 'soon' }),
      correction('12-09 08:00', '12-09 17:00', { clockOut: '2026-12-09T17:00:00' }),
      correction('12-09 08:00', '12-09 17:00', { clockOut: null }),
    ];
    for (const res of await Promise.all(bad)) expectError(res, 400, 'VALIDATION_ERROR');
    expect(await prisma.correctionRequest.count()).toBe(0);
  });

  it('changes nothing until approved, then replaces the entry and keeps all its old values', async () => {
    const e = await entry('12-09 09:00', '12-10 00:00', {
      autoClosed: true, flags: 'SYNC_GAP', clockInReceivedAt: at('12-09 12:00'), autoCloseDueAt: at('12-10 00:00'),
      deviceId: (await prisma.device.findFirstOrThrow()).id,
    });
    const id = await filed(correction('12-09 08:00', '12-09 17:00'));
    expect(await entries()).toEqual([e]);
    const dto = {
      id: e.id, userId: ana.id, ...times(e), deviceId: e.deviceId, autoClosed: true,
      clockInReceivedAt: at('12-09 12:00').toISOString(), clockOutReceivedAt: null, flags: ['SYNC_GAP'], lateMinutes: null,
    };
    const shown = {
      id, staffId: ana.id, staffName: 'ana', date: '2026-12-09',
      clockIn: at('12-09 08:00').toISOString(), clockOut: at('12-09 17:00').toISOString(),
      originalClockIn: null, originalClockOut: null, dayEntries: [dto], replacedEntries: [],
      reason: 'Forgot', status: 'open', createdAt: at('12-10 18:00').toISOString(), decidedBy: null, decidedAt: null,
    };
    expect(await list()).toEqual([shown]);

    setNow('12-10 19:00');
    expect((await replace(id, e)).status).toBe(204);
    const [saved] = await entries();
    expect(await entries()).toEqual([
      { id: expect.any(String), userId: ana.id, clockIn: at('12-09 08:00'), clockOut: at('12-09 17:00'), autoClosed: false,
        clockInReceivedAt: null, clockOutReceivedAt: null, flags: '', autoCloseDueAt: null, deviceId: null },
    ]);
    const { userId: _userId, ...old } = e;
    expect(await prisma.replacedEntry.findMany()).toEqual([{ ...old, requestId: id }]);
    const decided = {
      ...shown, status: 'approved', decidedBy: 'owner', decidedAt: at('12-10 19:00').toISOString(),
      originalClockIn: times(e).clockIn, originalClockOut: times(e).clockOut, replacedEntries: [times(e)],
    };
    expect(await list()).toMatchObject([{ ...decided, dayEntries: [{ id: saved.id }] }]);
    // Also kept where the previous release looks for them.
    expect(await prisma.correctionRequest.findFirst()).toMatchObject({
      entryId: saved.id, originalClockIn: e.clockIn, originalClockOut: e.clockOut, originalAutoClosed: true, decidedById: ownerId,
    });

    // A second correction adds to the history instead of replacing it.
    await replace(await filed(correction('12-09 08:30', '12-09 16:00')), saved);
    const [first, second] = await list();
    expect(first).toMatchObject({ ...decided, dayEntries: [{ clockIn: at('12-09 08:30').toISOString() }] });
    expect(second.replacedEntries).toEqual([times(saved)]);
  });

  it('replaces a stray evening record after a forgotten clock-in', async () => {
    // The evening clock-out was taken as a clock-in, and closed at midnight.
    const stray = await entry('12-09 17:05', '12-10 00:00', { autoClosed: true });
    const id = await filed(correction('12-09 08:00', '12-09 17:00')); // does not overlap it
    expect((await list())[0].dayEntries).toMatchObject([{ id: stray.id }]);
    expect((await replace(id, stray)).status).toBe(204);
    expect(await entries()).toMatchObject([{ clockIn: at('12-09 08:00'), clockOut: at('12-09 17:00') }]);
    expect((await list())[0]).toMatchObject({ originalClockIn: times(stray).clockIn, replacedEntries: [times(stray)] });
    expect((await asOwner('get', `/timesheet?staffId=${ana.id}`)).body[0].totalMinutes).toBe(9 * 60);
  });

  it('replaces several records at once, earliest first in the history', async () => {
    const late = await entry('12-09 18:00', '12-09 19:00');
    const night = await entry('12-08 22:00', '12-09 08:30'); // began the day before, but overlaps
    const noon = await entry('12-09 09:00', '12-09 12:00');
    const kept = await entry('12-09 20:00', '12-09 21:00');
    await entry('12-08 08:00', '12-08 12:00'); // neither that date nor overlapping
    const id = await filed(correction('12-09 08:00', '12-09 17:00'));
    expect((await list())[0].dayEntries.map((e: any) => e.id)).toEqual([night.id, noon.id, late.id, kept.id]);
    expect((await approve(id, 'corrections', [late.id, night.id, noon.id, noon.id])).status).toBe(204);
    expect(await entries()).toMatchObject([
      { clockIn: at('12-08 08:00') }, { clockIn: at('12-09 08:00'), clockOut: at('12-09 17:00') }, { id: kept.id },
    ]);
    expect((await list())[0]).toMatchObject({
      originalClockIn: times(night).clockIn, originalClockOut: times(night).clockOut,
      replacedEntries: [times(night), times(noon), times(late)],
    });
  });

  it('refuses ids that are not in dayEntries, and changes nothing', async () => {
    const ben = await staff('ben');
    const bens = await prisma.timeEntry.create({ data: { userId: ben.id, clockIn: at('12-09 09:00'), clockOut: at('12-09 17:00') } });
    const mine = await entry('12-09 09:00', '12-09 17:00');
    const otherDay = await entry('12-08 09:00', '12-08 17:00');
    const id = await filed(correction('12-09 08:00', '12-09 17:00'));
    for (const wrong of [bens, otherDay, { id: 'nope' }]) expectError(await replace(id, mine, wrong), 400, 'VALIDATION_ERROR');
    for (const body of [undefined, {}, { replaceEntryIds: null }, { replaceEntryIds: mine.id }, { replaceEntryIds: [1] }]) {
      expectError(await asOwner('post', `/corrections/${id}/approve`).send(body), 400, 'VALIDATION_ERROR');
    }
    expect(await prisma.timeEntry.count()).toBe(3);
    expect(await prisma.replacedEntry.count()).toBe(0);
    expect((await list())[0]).toMatchObject({ status: 'open', replacedEntries: [] });
    // Ben's record does not get in the way of Ana's.
    expect((await replace(id, mine)).status).toBe(204);
    expect(await prisma.timeEntry.findUnique({ where: { id: bens.id } })).toEqual(bens);
  });

  it('undoes everything when the last step fails', async () => {
    const e = await entry('12-09 09:00', '12-09 17:00');
    const id = await filed(correction('12-09 08:00', '12-09 17:00'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER fail_decision BEFORE UPDATE ON correction_requests BEGIN SELECT RAISE(ABORT, 'test'); END`,
    );
    try {
      expect((await replace(id, e)).status).toBe(500);
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER fail_decision');
    }
    expect(await entries()).toEqual([e]);
    expect(await prisma.replacedEntry.count()).toBe(0);
    expect((await replace(id, e)).status).toBe(204);
  });

  it('shows what requests decided by the previous release replaced', async () => {
    const old = {
      staffId: ana.id, deviceId: 'd', date: '2026-12-09', clockIn: at('12-09 08:00'), clockOut: at('12-09 17:00'),
      reason: 'Forgot', status: 'approved', decidedById: ownerId, decidedAt: at('12-10 09:00'),
    };
    const original = { originalClockIn: at('12-09 09:00'), originalClockOut: at('12-09 16:00'), originalAutoClosed: false };
    await prisma.correctionRequest.createMany({
      data: [
        { ...old, ...original, createdAt: at('12-10 01:00') },
        { ...old, ...original, originalClockOut: null, createdAt: at('12-10 02:00') }, // was still open
        { ...old, createdAt: at('12-10 03:00') }, // added an entry
        { ...old, ...original, status: 'rejected', createdAt: at('12-10 04:00') }, // only compared, nothing replaced
      ],
    });
    const clockIn = at('12-09 09:00').toISOString();
    const clockOut = at('12-09 16:00').toISOString();
    expect(await list()).toMatchObject([
      { originalClockIn: clockIn, originalClockOut: clockOut, replacedEntries: [{ clockIn, clockOut }] },
      { originalClockIn: clockIn, originalClockOut: null, replacedEntries: [{ clockIn, clockOut: null }] },
      { originalClockIn: null, originalClockOut: null, replacedEntries: [] },
      { originalClockIn: null, originalClockOut: null, replacedEntries: [] },
    ]);
  });

  it('adds an entry when none is chosen, which then counts in the timesheet', async () => {
    const morning = await entry('12-09 08:00', '12-09 12:00');
    const id = await filed(correction('12-09 12:00', '12-09 17:00')); // touching is not overlapping
    expect((await list())[0]).toMatchObject({ originalClockIn: null, originalClockOut: null });
    expect((await approve(id)).status).toBe(204);
    const [first, added] = await entries();
    expect(first).toEqual(morning);
    expect(added).toMatchObject({ clockIn: at('12-09 12:00'), clockOut: at('12-09 17:00'), deviceId: null, autoClosed: false });
    expect((await prisma.correctionRequest.findFirst())!.entryId).toBe(added.id);
    expect((await list())[0]).toMatchObject({ originalClockIn: null, originalClockOut: null });
    expect((await asOwner('get', `/timesheet?staffId=${ana.id}`)).body[0].totalMinutes).toBe(9 * 60);
  });

  it('replaces an open record, so the next punch is a clock-in', async () => {
    const open = await entry('12-10 09:00', null);
    const id = await filed(correction('12-10 08:00', '12-10 17:00'));
    expect((await list())[0].dayEntries).toMatchObject([{ id: open.id, clockOut: null }]);
    expectError(await approve(id), 409, 'PUNCH_CONFLICT');
    expect((await replace(id, open)).status).toBe(204);
    expect(await entries()).toMatchObject([{ clockIn: at('12-10 08:00'), clockOut: at('12-10 17:00') }]);
    expect((await list())[0]).toMatchObject({ originalClockIn: times(open).clockIn, originalClockOut: null, replacedEntries: [times(open)] });
    expect((await kiosk('punch', { staffId: ana.id, pin: PIN })).body.action).toBe('in');
  });

  it('is not undone by automatic closing', async () => {
    const e = await entry('12-09 09:00', null);
    await replace(await filed(correction('12-09 08:00', '12-09 17:00')), e);
    expect((await list())[0].originalClockOut).toBe(at('12-10 00:00').toISOString()); // closed first, as due
    await closeDueEntries(at('12-12 00:00'));
    expect(await entries()).toMatchObject([{ clockOut: at('12-09 17:00'), autoClosed: false }]);
  });

  it('handles overnight work on the date it starts', async () => {
    const e = await entry('12-08 22:30', '12-09 06:00');
    await replace(await filed(correction('12-08 22:00', '12-09 06:30')), e);
    expect(await entries()).toMatchObject([{ clockIn: at('12-08 22:00'), clockOut: at('12-09 06:30') }]);
  });

  it.each([
    ['another entry that day', '12-09 13:00', '12-09 17:00'],
    ['an overnight entry from the day before', '12-08 22:00', '12-09 08:30'],
    ['an open entry that day', '12-09 13:00', null],
  ])('refuses to overlap %s that was not chosen, and stays open', async (_name, start, end) => {
    setNow('12-09 18:00');
    const chosen = await entry('12-09 09:00', '12-09 12:00');
    await entry(start, end);
    const before = await entries();
    const id = await filed(correction('12-09 08:00', '12-09 14:00'));
    expectError(await replace(id, chosen), 409, 'PUNCH_CONFLICT');
    expect(await entries()).toEqual(before);
    expect(await prisma.replacedEntry.count()).toBe(0);
    expect((await list())[0]).toMatchObject({ status: 'open', decidedBy: null, decidedAt: null });
    expect((await reject(id)).status).toBe(204);
  });

  it('keeps a rejected request, with nothing replaced', async () => {
    const e = await entry('12-09 09:00', '12-09 17:00');
    const id = await filed(correction('12-09 08:00', '12-09 17:00'));
    expect((await reject(id)).status).toBe(204);
    expect(await entries()).toEqual([e]);
    expect((await list())[0]).toMatchObject({
      status: 'rejected', decidedBy: 'owner', originalClockIn: null, originalClockOut: null, replacedEntries: [],
    });
  });
});

describe('leave', () => {
  it('is listed, and approving or rejecting keeps the record and changes nothing else', async () => {
    const shift = await prisma.shift.create({ data: { staffId: ana.id, start: at('12-20 08:00'), end: at('12-20 17:00') } });
    const first = await filed(leave());
    setNow('12-10 18:01');
    const second = await filed(leave({ fromDate: '2026-12-02', toDate: '2026-12-02', reason: ' Sick ' }));
    const open = { staffId: ana.id, staffName: 'ana', status: 'open', decidedBy: null, decidedAt: null };
    expect(await list('/leave')).toEqual([
      { ...open, id: first, fromDate: '2026-12-20', toDate: '2026-12-22', reason: 'Trip', createdAt: at('12-10 18:00').toISOString() },
      { ...open, id: second, fromDate: '2026-12-02', toDate: '2026-12-02', reason: 'Sick', createdAt: at('12-10 18:01').toISOString() },
    ]);
    expect((await approve(first, 'leave')).status).toBe(204);
    expect((await reject(second, 'leave')).status).toBe(204);
    const by = { decidedBy: 'owner', decidedAt: at('12-10 18:01').toISOString() };
    expect(await list('/leave')).toMatchObject([{ status: 'approved', ...by }, { status: 'rejected', ...by }]);
    expect(await prisma.shift.findMany()).toEqual([shift]);
    expect(await entries()).toEqual([]);
  });

  it('refuses bad dates', async () => {
    for (const bad of [{ toDate: '2026-12-19' }, { fromDate: '2026-02-30' }, { fromDate: '12/20/2026' }, { toDate: undefined }]) {
      expectError(await leave(bad), 400, 'VALIDATION_ERROR');
    }
    expect(await prisma.leaveRequest.count()).toBe(0);
  });
});
