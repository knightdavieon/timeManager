import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import type { User } from '@prisma/client';
import { app, createUser, loginToken, resetDb } from './helpers';
import { prisma } from '../src/db';

let owner: User, ana: User, ben: User;
let ownerToken: string, anaToken: string;

beforeEach(async () => {
  await resetDb();
  owner = await createUser({ email: 'owner@test.com', role: 'owner' });
  ana = await createUser({ email: 'ana@test.com', role: 'staff' });
  ben = await createUser({ email: 'ben@test.com', role: 'staff' });
  ownerToken = await loginToken('owner@test.com');
  anaToken = await loginToken('ana@test.com');
});
afterAll(() => prisma.$disconnect());

type Method = 'get' | 'post' | 'put' | 'delete';
const as = (token: string, method: Method, path: string) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${token}`);
function expectError(res: { status: number; body: any }, status: number, code: string) {
  expect([res.status, res.body.error?.code]).toEqual([status, code]);
}

const DAY1 = '2026-12-01T00:00:00.000Z';
const DAY2 = '2026-12-02T00:00:00.000Z';
const addShift = (staffId: string, start: string, end: string) =>
  prisma.shift.create({ data: { staffId, start: new Date(start), end: new Date(end) } });
const addEntry = (userId: string, clockIn: string, clockOut: string | null) =>
  prisma.timeEntry.create({
    data: { userId, clockIn: new Date(clockIn), clockOut: clockOut ? new Date(clockOut) : null },
  });

describe('shifts CRUD', () => {
  const body = () => ({ staffId: ana.id, start: '2026-12-01T09:00:00+08:00', end: '2026-12-01T17:00:00+08:00' });

  it('creates, updates and deletes, returning UTC times', async () => {
    const created = await as(ownerToken, 'post', '/shifts').send({ ...body(), note: 'Opening' });
    expect(created.status).toBe(201);
    expect(created.body).toEqual({
      id: expect.any(String),
      staffId: ana.id,
      start: '2026-12-01T01:00:00.000Z',
      end: '2026-12-01T09:00:00.000Z',
      note: 'Opening',
    });
    const path = `/shifts/${created.body.id}`;

    const moved = await as(ownerToken, 'put', path).send({ staffId: ben.id });
    expect(moved.status).toBe(200);
    expect(moved.body).toEqual({ ...created.body, staffId: ben.id });
    expect((await as(ownerToken, 'put', path).send({ note: null })).body.note).toBeNull();

    expect((await as(ownerToken, 'delete', path)).status).toBe(204);
    expect(await prisma.shift.count()).toBe(0);
    expectError(await as(ownerToken, 'delete', path), 404, 'NOT_FOUND');
    expectError(await as(ownerToken, 'put', path).send({ note: 'x' }), 404, 'NOT_FOUND');
  });

  it('note is optional', async () => {
    const res = await as(ownerToken, 'post', '/shifts').send(body());
    expect(res.status).toBe(201);
    expect(res.body.note).toBeNull();
  });

  it('rejects invalid data', async () => {
    const off = await createUser({ email: 'off@test.com', role: 'staff', active: false });
    const bad = [
      { end: body().start },
      { end: '2026-11-30T00:00:00Z' },
      { start: '2026-12-01' },
      { start: 'soon' },
      { staffId: undefined },
      { staffId: 'nope' },
      { staffId: off.id },
      { staffId: owner.id },
    ];
    for (const override of bad) {
      expectError(await as(ownerToken, 'post', '/shifts').send({ ...body(), ...override }), 400, 'VALIDATION_ERROR');
    }
    expect(await prisma.shift.count()).toBe(0);
  });

  it('checks a partial update against the stored times and staff', async () => {
    const shift = await addShift(ana.id, '2026-12-01T01:00:00Z', '2026-12-01T09:00:00Z');
    for (const change of [{ end: '2026-12-01T00:30:00Z' }, { start: '2026-12-01T09:00:00Z' }, { staffId: 'nope' }, {}]) {
      expectError(await as(ownerToken, 'put', `/shifts/${shift.id}`).send(change), 400, 'VALIDATION_ERROR');
    }
    expect(await prisma.shift.findUnique({ where: { id: shift.id } })).toEqual(shift);
  });

  it('staff and anonymous users cannot write', async () => {
    const shift = await addShift(ana.id, '2026-12-01T01:00:00Z', '2026-12-01T09:00:00Z');
    const calls = [['post', '/shifts'], ['put', `/shifts/${shift.id}`], ['delete', `/shifts/${shift.id}`]] as const;
    for (const [method, path] of calls) {
      expectError(await as(anaToken, method, path).send(body()), 403, 'FORBIDDEN');
      expectError(await request(app)[method](`/api${path}`).send(body()), 401, 'UNAUTHORIZED');
    }
    expect(await prisma.shift.count()).toBe(1);
  });
});

describe('GET /api/shifts', () => {
  it('owner sees all or one; staff only ever see their own', async () => {
    const a = await addShift(ana.id, '2026-12-01T01:00:00Z', '2026-12-01T09:00:00Z');
    const b = await addShift(ben.id, '2026-12-01T02:00:00Z', '2026-12-01T10:00:00Z');
    const ids = async (token: string, query = '') =>
      (await as(token, 'get', `/shifts${query}`)).body.map((s: { id: string }) => s.id);
    expect(await ids(ownerToken)).toEqual([a.id, b.id]);
    expect(await ids(ownerToken, `?staffId=${ben.id}`)).toEqual([b.id]);
    expect(await ids(anaToken)).toEqual([a.id]);
    expect(await ids(anaToken, `?staffId=${ben.id}`)).toEqual([a.id]);
    expectError(await request(app).get('/api/shifts'), 401, 'UNAUTHORIZED');
  });

  it('from is inclusive and to is exclusive, by start time', async () => {
    await addShift(ana.id, '2026-11-30T23:59:59Z', '2026-12-01T08:00:00Z');
    const first = await addShift(ana.id, DAY1, '2026-12-01T08:00:00Z');
    const last = await addShift(ana.id, '2026-12-01T23:00:00Z', '2026-12-02T07:00:00Z');
    await addShift(ana.id, DAY2, '2026-12-02T08:00:00Z');
    const res = await as(ownerToken, 'get', `/shifts?from=${DAY1}&to=${DAY2}`);
    expect(res.body.map((s: { id: string }) => s.id)).toEqual([first.id, last.id]);
  });
});

it('rejects bad ranges on every ranged endpoint', async () => {
  for (const path of ['/shifts', '/timesheet', '/me/entries']) {
    for (const query of ['from=2026-12-01', 'to=nope', `from=${DAY2}&to=${DAY1}`]) {
      expectError(await as(ownerToken, 'get', `${path}?${query}`), 400, 'VALIDATION_ERROR');
    }
  }
});

describe('GET /api/timesheet', () => {
  it('totals completed entries and lists open ones as zero', async () => {
    // 90.5 + 30.5 minutes: rounding each entry would give 120, not 121.
    const e1 = await addEntry(ana.id, '2026-12-01T01:00:00Z', '2026-12-01T02:30:30Z');
    await addEntry(ana.id, '2026-12-01T03:00:00Z', '2026-12-01T03:30:30Z');
    await addEntry(ana.id, '2026-12-01T05:00:00Z', null);
    const res = await as(ownerToken, 'get', '/timesheet');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(Object.keys(res.body[0]).sort()).toEqual(['entries', 'name', 'staffId', 'totalMinutes']);
    expect(res.body[0]).toMatchObject({ staffId: ana.id, name: 'ana', totalMinutes: 121 });
    expect(res.body[0].entries).toHaveLength(3);
    expect(res.body[0].entries[0]).toEqual({
      id: e1.id,
      userId: ana.id,
      clockIn: '2026-12-01T01:00:00.000Z',
      clockOut: '2026-12-01T02:30:30.000Z',
      deviceId: null,
      autoClosed: false,
      clockInReceivedAt: null,
      clockOutReceivedAt: null,
      flags: [],
      lateMinutes: null,
    });
    expect(res.body[0].entries[2].clockOut).toBeNull();
    expect(res.body[1]).toEqual({ staffId: ben.id, name: 'ben', entries: [], totalMinutes: 0 });
  });

  it('filters by range and staff, splitting an entry at the range boundary', async () => {
    await addEntry(ana.id, '2026-12-01T22:00:00Z', '2026-12-02T02:00:00Z');
    await addEntry(ana.id, DAY2, '2026-12-02T01:00:00Z');
    await addEntry(ben.id, '2026-12-01T01:00:00Z', '2026-12-01T02:00:00Z');
    const day1 = await as(ownerToken, 'get', `/timesheet?from=${DAY1}&to=${DAY2}&staffId=${ana.id}`);
    expect(day1.body).toHaveLength(1);
    expect(day1.body[0]).toMatchObject({ staffId: ana.id, totalMinutes: 120 });
    const day2 = await as(ownerToken, 'get', `/timesheet?from=${DAY2}&staffId=${ana.id}`);
    expect(day2.body[0].totalMinutes).toBe(180);
    expect((await as(ownerToken, 'get', '/timesheet?staffId=nope')).body).toEqual([]);
  });

  it('keeps the history of deactivated staff', async () => {
    await addEntry(ana.id, '2026-12-01T01:00:00Z', '2026-12-01T02:00:00Z');
    await prisma.user.updateMany({ where: { role: 'staff' }, data: { active: false } });
    const res = await as(ownerToken, 'get', '/timesheet');
    expect(res.body.map((r: { staffId: string }) => r.staffId)).toEqual([ana.id]);
  });

  it('is owner only', async () => {
    expectError(await as(anaToken, 'get', '/timesheet'), 403, 'FORBIDDEN');
    expectError(await request(app).get('/api/timesheet'), 401, 'UNAUTHORIZED');
  });
});

describe('own clock data', () => {
  it('clock-status follows only the own open entry', async () => {
    await addEntry(ben.id, '2026-12-01T01:00:00Z', null);
    await addEntry(ana.id, '2026-12-01T01:00:00Z', '2026-12-01T02:00:00Z');
    const status = async () => (await as(anaToken, 'get', '/me/clock-status')).body;
    expect(await status()).toEqual({ clockedIn: false, since: null });
    await addEntry(ana.id, '2026-12-01T03:00:00Z', null);
    expect(await status()).toEqual({ clockedIn: true, since: '2026-12-01T03:00:00.000Z' });
  });

  it('entries returns only own entries, within the range', async () => {
    const mine = await addEntry(ana.id, DAY1, '2026-12-01T02:00:00Z');
    await addEntry(ana.id, DAY2, '2026-12-02T02:00:00Z');
    await addEntry(ben.id, DAY1, '2026-12-01T02:00:00Z');
    const res = await as(anaToken, 'get', `/me/entries?from=${DAY1}&to=${DAY2}&staffId=${ben.id}`);
    expect(res.status).toBe(200);
    expect(res.body.map((e: { id: string }) => e.id)).toEqual([mine.id]);
    expect((await as(anaToken, 'get', '/me/entries')).body).toHaveLength(2);
  });

  it('needs a login', async () => {
    for (const path of ['/me/clock-status', '/me/entries']) {
      expectError(await request(app).get(`/api${path}`), 401, 'UNAUTHORIZED');
    }
  });
});
