import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import type { User } from '@prisma/client';
import { app, createUser, loginToken, resetDb } from './helpers';
import { prisma } from '../src/db';
import { hashPassword } from '../src/auth';
import { closeDueEntries } from '../src/autoClose';
import { crossesManilaMidnight, nextManilaMidnight } from '../src/manila';
import { sha256 } from '../src/tokens';

let ana: User;
beforeEach(async () => {
  await resetDb();
  ana = await createUser({ email: 'ana@test.com', role: 'staff' });
});
afterAll(() => prisma.$disconnect());

/** Manila wall-clock time, e.g. at('12-01 22:00'). */
const at = (s: string) => new Date(`2026-${s.replace(' ', 'T')}:00+08:00`);
const clockIn = (time: string, clockOut?: string) =>
  prisma.timeEntry.create({
    data: { userId: ana.id, clockIn: at(time), clockOut: clockOut ? at(clockOut) : null },
  });
const shift = (start: string, end: string, staffId = ana.id) =>
  prisma.shift.create({ data: { staffId, start: at(start), end: at(end) } });
const entry = () => prisma.timeEntry.findFirstOrThrow({ orderBy: { clockIn: 'asc' } });

describe('Manila midnight', () => {
  it('is 16:00 UTC and always strictly later', () => {
    expect(nextManilaMidnight(new Date('2026-12-01T15:59:59.999Z')).toISOString()).toBe('2026-12-01T16:00:00.000Z');
    expect(nextManilaMidnight(new Date('2026-12-01T16:00:00.000Z')).toISOString()).toBe('2026-12-02T16:00:00.000Z');
  });

  it('a shift ending exactly at midnight does not cross it', () => {
    expect(crossesManilaMidnight(at('12-01 16:00'), at('12-02 00:00'))).toBe(false);
    expect(crossesManilaMidnight(at('12-01 16:00'), at('12-02 00:01'))).toBe(true);
  });
});

describe('without an overnight shift', () => {
  it('closes at midnight, not before, keeping the clock-in', async () => {
    await shift('12-01 09:00', '12-01 17:00');
    await clockIn('12-01 09:00');
    expect(await closeDueEntries(at('12-01 23:59'))).toBe(0);
    expect((await entry()).clockOut).toBeNull();
    expect(await closeDueEntries(at('12-02 00:00'))).toBe(1);
    expect(await entry()).toMatchObject({
      clockIn: at('12-01 09:00'),
      clockOut: new Date('2026-12-01T16:00:00.000Z'),
      autoClosed: true,
    });
  });

  it('catches up days later with the same result, and reruns change nothing', async () => {
    await clockIn('12-01 09:00');
    expect(await closeDueEntries(at('12-09 12:00'))).toBe(1);
    const closed = await entry();
    expect(closed.clockOut).toEqual(at('12-02 00:00'));
    expect(await closeDueEntries(at('12-10 12:00'))).toBe(0);
    expect(await entry()).toEqual(closed);
  });

  it('never touches a normal clock-out', async () => {
    const done = await clockIn('12-01 09:00', '12-01 17:00');
    await closeDueEntries(at('12-09 12:00'));
    expect(await entry()).toEqual(done);
    expect(done.autoClosed).toBe(false);
  });

  it("ignores someone else's overnight shift", async () => {
    const ben = await createUser({ email: 'ben@test.com', role: 'staff' });
    await shift('12-01 22:00', '12-02 06:00', ben.id);
    await clockIn('12-01 22:00');
    await closeDueEntries(at('12-02 00:00'));
    expect((await entry()).clockOut).toEqual(at('12-02 00:00'));
  });
});

describe('with an overnight shift', () => {
  it.each([
    ['early', '12-01 21:45'],
    ['late, after midnight', '12-02 00:30'],
  ])('clocked in %s: stays open through the grace hour, then closes at the scheduled end', async (_, time) => {
    await shift('12-01 22:00', '12-02 06:00');
    await shift('12-02 22:00', '12-03 06:00');
    await clockIn(time);
    expect(await closeDueEntries(at('12-02 06:59'))).toBe(0);
    expect(await closeDueEntries(at('12-02 07:00'))).toBe(1);
    expect(await entry()).toMatchObject({ clockIn: at(time), clockOut: at('12-02 06:00'), autoClosed: true });
  });

  it('a clock-in after the shift ended falls back to the next midnight', async () => {
    await shift('12-01 22:00', '12-02 06:00');
    await clockIn('12-02 06:10');
    expect(await closeDueEntries(at('12-02 23:59'))).toBe(0);
    await closeDueEntries(at('12-03 00:00'));
    expect((await entry()).clockOut).toEqual(at('12-03 00:00'));
  });
});

it('a punch after a missed closure starts a new entry', async () => {
  await prisma.device.create({ data: { name: 'Tablet', tokenHash: sha256('dev') } });
  await prisma.user.update({ where: { id: ana.id }, data: { pinHash: await hashPassword('1234') } });
  await prisma.timeEntry.create({ data: { userId: ana.id, clockIn: new Date(Date.now() - 48 * 3600_000) } });
  const res = await request(app)
    .post('/api/kiosk/punch')
    .set('X-Device-Token', 'dev')
    .send({ staffId: ana.id, pin: '1234' });
  expect(res.body.action).toBe('in');
  expect((await entry()).autoClosed).toBe(true);
  expect(await prisma.timeEntry.count()).toBe(2);
});

describe('Manila day ranges', () => {
  const day = (from: string, to: string) =>
    `from=${at(`${from} 00:00`).toISOString()}&to=${at(`${to} 00:00`).toISOString()}`;

  async function get(path: string) {
    await createUser({ email: 'owner@test.com', role: 'owner' }).catch(() => undefined);
    const token = await loginToken(path.startsWith('/me') ? 'ana@test.com' : 'owner@test.com');
    const res = await request(app).get(`/api${path}`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    return res.body;
  }

  it('splits overnight minutes by day but returns the one original entry', async () => {
    const e = await clockIn('12-01 22:00', '12-02 06:00');
    const cases = [['12-01', '12-02', 120], ['12-02', '12-03', 360], ['12-01', '12-03', 480]] as const;
    for (const [from, to, minutes] of cases) {
      const [row] = await get(`/timesheet?${day(from, to)}`);
      expect(row.totalMinutes).toBe(minutes);
      expect(row.entries).toHaveLength(1);
      expect(row.entries[0]).toMatchObject({
        id: e.id,
        clockIn: e.clockIn.toISOString(),
        clockOut: e.clockOut!.toISOString(),
        autoClosed: false,
      });
      expect(await get(`/me/entries?${day(from, to)}`)).toEqual(row.entries);
    }
    for (const [from, to] of [['11-30', '12-01'], ['12-03', '12-04']]) {
      expect((await get(`/timesheet?${day(from, to)}`))[0]).toMatchObject({ entries: [], totalMinutes: 0 });
    }
  });

  it('an entry auto-closed at midnight belongs to its own day only', async () => {
    await clockIn('12-01 20:00');
    await closeDueEntries(at('12-02 00:00'));
    const [first] = await get(`/timesheet?${day('12-01', '12-02')}`);
    expect(first).toMatchObject({ totalMinutes: 240, entries: [{ autoClosed: true }] });
    expect(await get(`/me/entries?${day('12-02', '12-03')}`)).toEqual([]);
  });

  it('an entry starting exactly at midnight belongs to the new day', async () => {
    await clockIn('12-02 00:00', '12-02 01:00');
    expect((await get(`/timesheet?${day('12-01', '12-02')}`))[0].entries).toEqual([]);
    expect((await get(`/timesheet?${day('12-02', '12-03')}`))[0].totalMinutes).toBe(60);
  });

  it('an overnight shift is listed only on the day it starts', async () => {
    await shift('12-01 22:00', '12-02 06:00');
    expect(await get(`/shifts?${day('12-01', '12-02')}`)).toHaveLength(1);
    expect(await get(`/shifts?${day('12-02', '12-03')}`)).toEqual([]);
  });
});
