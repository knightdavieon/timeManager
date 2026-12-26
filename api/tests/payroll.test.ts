import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { User } from '@prisma/client';
import { app, createUser, loginToken, resetDb } from './helpers';
import { hashPassword } from '../src/auth';
import { prisma } from '../src/db';
import { cutoffOf } from '../src/manila';
import { csvText } from '../src/payroll';
import { sha256 } from '../src/tokens';

const RATE = 60_000;
const DEFAULTS = {
  cutoffDay: 15, overtimeMinimum: 60, roundingStep: 30, nightStart: '22:00', nightEnd: '05:00', overtimePay: 5000,
  nightPayPerHour: 0, restDayPercent: 0, regularHolidayWorkedPercent: 0, regularHolidayOffPercent: 0,
  specialHolidayWorkedPercent: 0,
};
/** Manila wall-clock time, e.g. at('12-10 22:00'). */
const at = (s: string) => new Date(`2026-${s.replace(' ', 'T')}:00+08:00`);
const setNow = (s: string) => vi.setSystemTime(at(s));

let ana: User;
let owner: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  setNow('12-20 12:00');
  await resetDb();
  await createUser({ email: 'owner@test.com', role: 'owner' });
  owner = await loginToken('owner@test.com');
  ana = await createUser({ email: 'ana@test.com', role: 'staff' });
  await prisma.dailyRate.create({ data: { staffId: ana.id, dailyRate: RATE, effectiveFrom: '2026-01-01' } });
});
afterEach(() => {
  vi.useRealTimers();
});
afterAll(() => prisma.$disconnect());

const api = (method: 'get' | 'post' | 'put' | 'delete', path: string, body?: object, token = owner) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${token}`).send(body);
const shift = (start: string, end: string, staffId = ana.id) =>
  prisma.shift.create({ data: { staffId, start: at(start), end: at(end) } });
const entry = (start: string, end: string | null, over: object = {}) =>
  prisma.timeEntry.create({ data: { userId: ana.id, clockIn: at(start), clockOut: end && at(end), ...over } });
/** An 08:00 to 17:00 shift on a day in December, and one entry. */
async function day(d: string, clockIn = '08:00', clockOut = '17:00') {
  await shift(`12-${d} 08:00`, `12-${d} 17:00`);
  return entry(`12-${d} ${clockIn}`, `12-${d} ${clockOut}`);
}
const settings = (over: object) => api('put', '/pay-settings', { ...DEFAULTS, ...over }).expect(200);
const holiday = (date: string, type: string) => api('post', '/holidays', { date, name: 'Feast', type }).expect(201);
const decide = (date: string, deduct: number, staffId = ana.id) =>
  api('post', '/payroll/short-decisions', { staffId, date, deduct });
const RANGE = 'from=2026-12-01&to=2026-12-15';
async function report(range = RANGE) {
  const res = await api('get', `/payroll?${range}`).expect(200);
  const person = res.body.staff.find((s: any) => s.staffId === ana.id);
  return {
    ...res.body,
    person,
    totals: person?.totals,
    on: (d: string) => person.days.find((x: any) => x.date === `2026-12-${d}`),
  };
}
function expectError(res: { status: number; body: any }, status: number, code: string) {
  expect([res.status, res.body.error?.code]).toEqual([status, code]);
}

describe('settings, holidays and rates', () => {
  it('are for the owner only', async () => {
    const staff = await loginToken('ana@test.com');
    for (const [method, path] of [
      ['get', '/pay-settings'], ['put', '/pay-settings'], ['get', '/holidays'], ['post', '/holidays'],
      ['delete', '/holidays/x'], ['put', `/staff/${ana.id}/rate`], ['get', `/staff/${ana.id}/rates`],
      ['get', `/payroll?${RANGE}`], ['get', `/payroll/export?${RANGE}`], ['post', '/payroll/short-decisions'],
      ['post', '/payroll/rest-day-decisions'],
    ] as const) {
      expectError(await api(method, path, {}, staff), 403, 'FORBIDDEN');
      expect((await request(app)[method](`/api${path}`)).status).toBe(401);
    }
  });

  it('starts with the defaults, saves all settings and keeps earlier ones', async () => {
    expect((await api('get', '/pay-settings')).body).toEqual(DEFAULTS);
    await settings({ overtimePay: 7000 });
    const changed = { ...DEFAULTS, cutoffDay: 10 };
    expect((await settings({ cutoffDay: 10 })).body).toEqual(changed);
    expect((await api('get', '/pay-settings')).body).toEqual(changed);
    expect(await prisma.paySettings.count()).toBe(2);
  });

  it.each([
    { cutoffDay: 0 }, { cutoffDay: 28 }, { overtimeMinimum: 0 }, { roundingStep: 0 }, { overtimePay: 10.5 },
    { overtimePay: -1 }, { nightStart: '24:00' }, { nightEnd: '22:00' }, { restDayPercent: -5 }, { nightPayPerHour: undefined },
  ])('refuses %o', async (bad) => {
    expectError(await api('put', '/pay-settings', { ...DEFAULTS, ...bad }), 400, 'VALIDATION_ERROR');
  });

  it('uses the saved cutoff day, also for corrections', async () => {
    await settings({ cutoffDay: 20 });
    await report('from=2026-12-01&to=2026-12-20');
    await report('from=2026-12-21&to=2026-12-31');
    await prisma.user.update({ where: { id: ana.id }, data: { pinHash: await hashPassword('4821') } });
    await prisma.device.create({ data: { name: 'T', tokenHash: sha256('dev') } });
    const file = () =>
      request(app).post('/api/kiosk/corrections').set('X-Device-Token', 'dev').send({
        staffId: ana.id, pin: '4821', date: '2026-12-02', clockIn: at('12-02 08:00'), clockOut: at('12-02 17:00'), reason: 'x',
      });
    expect((await file()).status).toBe(201);
    await settings({ cutoffDay: 15 });
    expectError(await file(), 400, 'OUTSIDE_CUTOFF');
  });

  it('adds, lists by year and deletes holidays, one per date', async () => {
    const { body } = await holiday('2026-12-25', 'regular');
    expect(body).toEqual({ id: expect.any(String), date: '2026-12-25', name: 'Feast', type: 'regular' });
    await holiday('2027-01-01', 'regular');
    expect((await api('get', '/holidays?year=2026')).body).toEqual([body]);
    expect((await api('get', '/holidays')).body).toHaveLength(2);
    expectError(await api('get', '/holidays?year=26'), 400, 'VALIDATION_ERROR');
    for (const bad of [{ date: '2026-12-25' }, { date: '2026-02-30' }, { type: 'other' }, { name: ' ' }]) {
      const res = await api('post', '/holidays', { date: '2026-12-26', name: 'x', type: 'special', ...bad });
      expectError(res, 400, 'VALIDATION_ERROR');
    }
    await api('delete', `/holidays/${body.id}`).expect(204);
    expectError(await api('delete', `/holidays/${body.id}`), 404, 'NOT_FOUND');
  });

  it('keeps every rate and checks new ones', async () => {
    const put = (body: object, id = ana.id) => api('put', `/staff/${id}/rate`, body);
    const saved = await put({ dailyRate: 65_000, effectiveFrom: '2026-12-08' }).expect(200);
    expect(saved.body).toEqual({ id: expect.any(Number), staffId: ana.id, dailyRate: 65_000, effectiveFrom: '2026-12-08' });
    const { body } = await api('get', `/staff/${ana.id}/rates`).expect(200);
    expect(body.map((r: any) => r.dailyRate)).toEqual([RATE, 65_000]);
    for (const bad of [{ dailyRate: 0 }, { dailyRate: 1.5 }, { effectiveFrom: '12/08/2026' }]) {
      expectError(await put({ dailyRate: 1, effectiveFrom: '2026-12-08', ...bad }), 400, 'VALIDATION_ERROR');
    }
    expectError(await put({ dailyRate: 1, effectiveFrom: '2026-12-08' }, 'nobody'), 404, 'NOT_FOUND');
    expectError(await api('get', '/staff/nobody/rates'), 404, 'NOT_FOUND');
  });
});

describe('cutoffs', () => {
  it('run from day 1 to the cutoff day, and from the next day to month end', () => {
    expect(cutoffOf('2026-12-15', 15)).toEqual({ from: '2026-12-01', to: '2026-12-15' });
    expect(cutoffOf('2026-12-16', 15)).toEqual({ from: '2026-12-16', to: '2026-12-31' });
    expect(cutoffOf('2027-02-28', 27)).toEqual({ from: '2027-02-28', to: '2027-02-28' });
    expect(cutoffOf('2028-02-20', 15).to).toBe('2028-02-29');
  });

  it.each(['', 'from=2026-12-01', 'from=2026-12-01&to=2026-12-14', 'from=2026-12-02&to=2026-12-15', 'from=2026-12-01&to=2026-12-31', 'from=2026-12-16&to=2026-12-15', 'from=2026-12-01T00:00:00Z&to=2026-12-15'])(
    'refuses "%s"', async (q) => {
      expectError(await api('get', `/payroll?${q}`), 400, 'VALIDATION_ERROR');
      expectError(await api('get', `/payroll/export?${q}`), 400, 'VALIDATION_ERROR');
    });
});

describe('day rules', () => {
  it('pays a normal day, and not for coming early; has every date and the contract shape', async () => {
    await day('01', '07:10');
    const r = await report();
    expect(r).toMatchObject({ from: '2026-12-01', to: '2026-12-15', unsyncedWarning: false });
    expect(r.person.days).toHaveLength(15);
    expect(r.on('01')).toEqual({
      date: '2026-12-01',
      shift: { id: expect.any(String), staffId: ana.id, start: at('12-01 08:00').toISOString(), end: at('12-01 17:00').toISOString(), note: null },
      entries: [expect.objectContaining({ userId: ana.id, clockIn: at('12-01 07:10').toISOString(), lateMinutes: null })],
      workedMinutes: 540, shortMinutes: 0, offsetMinutes: 0, overtimeMinutes: 0, leave: false, holiday: null, pay: RATE, flags: [],
    });
    expect(r.on('02')).toMatchObject({ shift: null, entries: [], pay: 0, flags: [] });
    expect(r.totals).toEqual({
      workedMinutes: 540, shortMinutes: 0, offsetMinutes: 0, overtimeMinutes: 0, nightMinutes: 0, restDayMinutes: 0,
      regularHolidayMinutes: 0, specialHolidayMinutes: 0, pay: RATE, pending: false,
    });
  });

  it.each([['17:59', 0, 540, 0], ['18:00', 60, 600, 5000], ['18:29', 60, 600, 5000], ['18:30', 90, 630, 5000], ['21:00', 240, 780, 5000]])(
    'overtime until %s counts %i minutes', async (out, overtimeMinutes, workedMinutes, extra) => {
      await day('01', '08:00', out);
      expect((await report()).on('01')).toMatchObject({ overtimeMinutes, workedMinutes, pay: RATE + extra });
    });

  it.each([['08:29', '17:00', 0], ['08:30', '17:00', 30], ['08:59', '17:00', 30], ['08:15', '16:45', 30], ['08:14', '16:46', 0], ['08:40', '16:35', 60]])(
    'in at %s and out at %s is %i minutes short', async (clockIn, out, shortMinutes) => {
      await day('01', clockIn, out);
      const d = (await report()).on('01');
      expect(d).toMatchObject({ shortMinutes, pay: shortMinutes ? null : RATE, flags: shortMinutes ? ['SHORT_UNDECIDED'] : [] });
    });

  it('counts neither a gap during the shift as short, nor time away after it as overtime', async () => {
    await shift('12-01 08:00', '12-01 17:00');
    await entry('12-01 08:00', '12-01 12:00');
    await entry('12-01 13:00', '12-01 17:30');
    await entry('12-01 19:00', '12-01 19:30');
    expect((await report()).on('01')).toMatchObject({ shortMinutes: 0, workedMinutes: 540, overtimeMinutes: 60, pay: RATE + 5000 });
  });

  it('is short for the whole shift when the only work was outside it', async () => {
    await day('01', '18:00', '18:30');
    expect((await report()).on('01')).toMatchObject({ shortMinutes: 540, workedMinutes: 0, flags: ['SHORT_UNDECIDED'] });
  });

  it('does not pay or offset a missed day', async () => {
    await shift('12-01 08:00', '12-01 17:00');
    await day('02', '08:00', '19:00');
    const r = await report();
    expect(r.on('01')).toMatchObject({ shortMinutes: 0, offsetMinutes: 0, pay: 0, flags: [] });
    expect(r.on('02')).toMatchObject({ overtimeMinutes: 120, pay: RATE + 5000 });
  });

  it('puts overnight work on the date its shift starts, across the ends of the cutoff', async () => {
    await shift('12-15 22:00', '12-16 06:00');
    await entry('12-15 21:50', '12-16 07:00');
    await shift('12-01 00:30', '12-01 08:00');
    await entry('11-30 23:50', '12-01 08:00');
    const r = await report();
    expect(r.on('15')).toMatchObject({ workedMinutes: 540, overtimeMinutes: 60, pay: RATE + 5000 });
    expect(r.on('01')).toMatchObject({ workedMinutes: 450, pay: RATE });
    const next = await report('from=2026-12-16&to=2026-12-31');
    expect(next.on('16')).toMatchObject({ entries: [], workedMinutes: 0, pay: 0 });
  });

  it('counts night hours of counted time only, and pays them per hour', async () => {
    await settings({ nightPayPerHour: 1000 });
    await shift('12-01 20:00', '12-02 04:00');
    await entry('12-01 19:00', '12-02 06:10'); // 130 minutes of overtime, 120 counted
    await shift('12-03 14:00', '12-03 22:00');
    await entry('12-03 14:00', '12-03 22:59');
    await shift('12-04 03:00', '12-04 11:00');
    await entry('12-04 02:00', '12-04 11:00');
    const r = await report();
    expect(r.totals.nightMinutes).toBe(420 + 0 + 120);
    expect(r.on('01').pay).toBe(RATE + 5000 + 7000);
    expect(r.on('03').pay).toBe(RATE);
    expect(r.on('04').pay).toBe(RATE + 2000);
  });

  it('counts time from the next shift on for that shift only', async () => {
    await shift('12-01 22:00', '12-02 06:00');
    await shift('12-02 08:00', '12-02 17:00');
    await entry('12-01 22:00', '12-02 17:00');
    const r = await report();
    expect(r.on('01')).toMatchObject({ workedMinutes: 600, overtimeMinutes: 120 });
    expect(r.on('02')).toMatchObject({ workedMinutes: 540, shortMinutes: 0, pay: RATE });
  });

  it('uses the rate of each date, and the last saved one for the same date', async () => {
    for (const dailyRate of [1, 70_000]) await api('put', `/staff/${ana.id}/rate`, { dailyRate, effectiveFrom: '2026-12-08' });
    await day('07');
    await day('08');
    const r = await report();
    expect([r.on('07').pay, r.on('08').pay, r.totals.pay]).toEqual([RATE, 70_000, RATE + 70_000]);
  });

  it('has no pay without a rate, but knows that a missed day pays nothing', async () => {
    await prisma.dailyRate.deleteMany();
    await day('01');
    await shift('12-02 08:00', '12-02 17:00');
    const r = await report();
    expect([r.on('01').pay, r.on('02').pay]).toEqual([null, 0]);
    expect(r.totals).toMatchObject({ pay: 0, pending: true, workedMinutes: 540 });
  });

  it('has no pay for days that are not over', async () => {
    await day('10');
    await shift('12-11 08:00', '12-11 17:00');
    await entry('12-11 08:00', '12-11 12:00');
    await shift('12-12 08:00', '12-12 17:00');
    setNow('12-11 13:00');
    const r = await report();
    expect(r.on('10').pay).toBe(RATE);
    for (const d of ['11', '12', '13']) expect(r.on(d)).toMatchObject({ shortMinutes: 0, pay: null, flags: [] });
    setNow('12-11 17:00');
    expect((await report()).on('11').flags).toEqual(['SHORT_UNDECIDED']);
  });
});

describe('rest days, holidays and leave', () => {
  const percents = { restDayPercent: 30, regularHolidayWorkedPercent: 100, specialHolidayWorkedPercent: 50 };

  it('pays the daily rate plus the matching percent', async () => {
    await settings({ ...percents, regularHolidayOffPercent: 40 });
    await entry('12-01 08:00', '12-01 16:00'); // rest day
    await holiday('2026-12-02', 'regular');
    await day('02');
    await holiday('2026-12-03', 'special');
    await day('03');
    await holiday('2026-12-04', 'regular'); // off
    await holiday('2026-12-05', 'special'); // off
    await holiday('2026-12-06', 'regular'); // missed
    await shift('12-06 08:00', '12-06 17:00');
    const r = await report();
    expect(['01', '02', '03', '04', '05', '06'].map((d) => r.on(d).pay)).toEqual([78_000, 120_000, 90_000, 24_000, 0, 0]);
    expect(r.on('02').holiday).toMatchObject({ date: '2026-12-02', name: 'Feast', type: 'regular' });
    expect(r.totals).toMatchObject({ restDayMinutes: 480, regularHolidayMinutes: 540, specialHolidayMinutes: 540, overtimeMinutes: 0 });
  });

  it('lists a holiday on a rest day in both, and adds both percents', async () => {
    await holiday('2026-12-02', 'regular');
    await entry('12-02 08:00', '12-02 16:00');
    await holiday('2026-12-03', 'special');
    await entry('12-03 08:00', '12-03 12:00');
    let r = await report();
    expect([r.on('02').pay, r.on('03').pay]).toEqual([RATE, RATE / 2]);
    expect(r.totals).toMatchObject({ restDayMinutes: 720, regularHolidayMinutes: 480, specialHolidayMinutes: 240 });
    await settings({ regularHolidayWorkedPercent: 100 });
    expect((await report()).on('02').pay).toBe(2 * RATE);
    await settings(percents);
    r = await report();
    expect(r.on('02')).toMatchObject({ pay: 138_000, flags: [] }); // 100 + 100 + 30 percent
    expect(r.on('03')).toMatchObject({ pay: 54_000, flags: [] }); // half of 100 + 50 + 30 percent
  });

  it('does not pay approved leave or count it as short; work on it needs checking', async () => {
    const leave = (fromDate: string, toDate: string, status: string) =>
      prisma.leaveRequest.create({ data: { staffId: ana.id, deviceId: 'd', fromDate, toDate, reason: 'x', status, createdAt: new Date() } });
    await leave('2026-11-28', '2026-12-02', 'approved');
    await leave('2026-12-03', '2026-12-03', 'open');
    await shift('12-01 08:00', '12-01 17:00');
    await day('02');
    await day('03');
    const r = await report();
    expect(r.on('01')).toMatchObject({ leave: true, shortMinutes: 0, pay: 0, flags: [] });
    expect(r.on('02')).toMatchObject({ leave: true, pay: null, flags: ['NEEDS_CHECKING'] });
    expect(r.on('03')).toMatchObject({ leave: false, pay: RATE });
  });
});

describe('offsets', () => {
  it('fills short days in order from the earliest overtime, before or after them', async () => {
    await day('01', '09:30'); // 90 short
    await day('02', '08:00', '18:00'); // 60 over
    await day('03', '08:00', '19:30'); // 150 over
    await day('04', '08:00', '16:00'); // 60 short
    await day('05', '08:00', '18:00'); // 60 over
    const r = await report();
    expect(['01', '02', '03', '04', '05'].map((d) => r.on(d).offsetMinutes)).toEqual([90, 0, 0, 60, 0]);
    // 02 is used up; 03 has 150 - 30 - 60 = 60 left, still enough; 05 is untouched.
    expect(['01', '02', '03', '04', '05'].map((d) => r.on(d).pay)).toEqual([RATE, RATE, RATE + 5000, RATE, RATE + 5000]);
    expect(r.totals).toMatchObject({ shortMinutes: 150, offsetMinutes: 150, overtimeMinutes: 270, pending: false });
  });

  it('pays no overtime for a day left with less than the minimum', async () => {
    await day('01', '08:30');
    await day('02', '08:00', '18:00');
    expect((await report()).on('02')).toMatchObject({ overtimeMinutes: 60, pay: RATE });
  });

  it('fills part of the short time, also on the same day, and flags the rest', async () => {
    await day('01', '10:00', '18:00');
    expect((await report()).on('01')).toMatchObject({ shortMinutes: 120, offsetMinutes: 60, pay: null, flags: ['SHORT_UNDECIDED'] });
  });

  it('does not reach into another cutoff or use a day that needs checking', async () => {
    await day('14', '09:00');
    await day('16', '08:00', '19:00');
    await shift('12-13 08:00', '12-13 17:00');
    await entry('12-13 08:00', '12-14 00:00', { autoClosed: true });
    const r = await report();
    expect(r.on('14')).toMatchObject({ offsetMinutes: 0, flags: ['SHORT_UNDECIDED'] });
    expect(r.on('13')).toMatchObject({ overtimeMinutes: 0, workedMinutes: 540, pay: null, flags: ['NEEDS_CHECKING'] });
  });
});

describe('days that need checking', () => {
  const punch = (when: string, status = 'open') =>
    prisma.device.create({ data: { name: 'T', tokenHash: `${when}${status}` } }).then((d) =>
      prisma.kioskPunch.create({
        data: { id: `${when}${status}`, staffId: ana.id, action: 'out', punchedAt: at(when), receivedAt: at(when), deviceId: d.id, status, reason: 'WRONG_PIN' },
      }));

  it('are those with an open entry or an unreviewed punch, until it is reviewed', async () => {
    await day('01');
    const p = await punch('12-01 17:05');
    await punch('12-02 17:05', 'rejected');
    await day('02');
    await shift('12-03 08:00', '12-03 17:00');
    await entry('12-03 08:00', null);
    let r = await report();
    expect(['01', '02', '03'].map((d) => r.on(d).flags)).toEqual([['NEEDS_CHECKING'], [], ['NEEDS_CHECKING']]);
    expect(r.totals).toMatchObject({ pay: RATE, pending: true });
    await prisma.kioskPunch.update({ where: { id: p.id }, data: { status: 'rejected' } });
    expect((await report()).on('01').pay).toBe(RATE);
  });

  it('include the shift of a punch on another calendar day', async () => {
    await shift('12-15 22:00', '12-16 06:00');
    await punch('12-16 06:10');
    expect((await report()).on('15')).toMatchObject({ pay: null, flags: ['NEEDS_CHECKING'] });
  });

  it('include days with two shifts, or a shift that overlaps the next one', async () => {
    await shift('12-01 08:00', '12-01 12:00');
    await shift('12-01 17:00', '12-01 21:00');
    await entry('12-01 08:00', '12-01 21:00');
    await shift('12-03 22:00', '12-04 06:00');
    await shift('12-04 05:00', '12-04 13:00');
    await entry('12-03 22:00', '12-04 13:00');
    const r = await report();
    for (const d of ['01', '03']) expect(r.on(d)).toMatchObject({ pay: null, flags: ['NEEDS_CHECKING'] });
  });
});

describe('short time decisions', () => {
  it('pay the full day or deduct the amount, and the last one counts', async () => {
    await day('01', '09:00');
    await decide('2026-12-01', 0).expect(204);
    expect((await report()).on('01')).toMatchObject({ shortMinutes: 60, pay: RATE, flags: [] });
    await decide('2026-12-01', 7500).expect(204);
    expect((await report()).on('01').pay).toBe(RATE - 7500);
    expect(await prisma.shortDecision.count()).toBe(2);
  });

  it('no longer count when the short time changes', async () => {
    const e = await day('01', '09:00');
    await decide('2026-12-01', 7500).expect(204);
    await prisma.timeEntry.update({ where: { id: e.id }, data: { clockIn: at('12-01 10:00') } });
    expect((await report()).on('01')).toMatchObject({ pay: null, flags: ['SHORT_UNDECIDED'] });
    await prisma.timeEntry.update({ where: { id: e.id }, data: { clockIn: at('12-01 08:00') } });
    expect((await report()).on('01').pay).toBe(RATE);
  });

  it('are refused when there is nothing to decide or the amount is wrong', async () => {
    await day('01', '09:00');
    await day('02', '08:00', '16:59');
    for (const [date, deduct] of [['2026-12-02', 0], ['2026-12-01', -1], ['2026-12-01', 0.5], ['2026-12-01', RATE + 1]] as const) {
      expectError(await decide(date, deduct), 400, 'VALIDATION_ERROR');
    }
    await decide('2026-12-01', RATE).expect(204);
    expect((await report()).on('01').pay).toBe(0);
    expectError(await decide('2026-12-01', 0, 'nobody'), 404, 'NOT_FOUND');
    await prisma.dailyRate.deleteMany();
    expectError(await decide('2026-12-01', 0), 400, 'VALIDATION_ERROR');
  });
});

describe('rest day pay', () => {
  const decideRest = (pay: unknown, date = '2026-12-01', staffId = ana.id) =>
    api('post', '/payroll/rest-day-decisions', { staffId, date, pay });
  /** Work on December 1, which has no shift, from 08:00. */
  const work = (minutes: number, seconds = 0) => {
    const clockIn = at('12-01 08:00');
    const clockOut = new Date(clockIn.getTime() + (minutes * 60 + seconds) * 1000);
    return prisma.timeEntry.create({ data: { userId: ana.id, clockIn, clockOut } });
  };
  const undecided = { pay: null, flags: ['REST_DAY_UNDECIDED'] };

  it.each([
    [0, 0, 0], [1, null, null], [239, null, null], [240, 30_000, 39_000], [479, 30_000, 39_000],
    [480, 60_000, 78_000], [700, 60_000, 78_000],
  ])('for %i minutes is %s, and %s with 30 percent', async (minutes, pay, withPercent) => {
    await work(minutes, 59); // seconds do not make a minute
    const flags = pay === null ? ['REST_DAY_UNDECIDED'] : [];
    const r = await report();
    expect(r.on('01')).toMatchObject({ workedMinutes: minutes, shortMinutes: 0, overtimeMinutes: 0, pay, flags });
    expect(r.totals).toMatchObject({ restDayMinutes: minutes, pending: pay === null });
    await settings({ restDayPercent: 30 });
    expect((await report()).on('01')).toMatchObject({ pay: withPercent, flags });
  });

  it("goes by the day's total", async () => {
    await entry('12-01 08:00', '12-01 10:00');
    await entry('12-01 13:00', '12-01 14:59');
    expect((await report()).on('01')).toMatchObject({ workedMinutes: 239, ...undecided });
    await entry('12-01 18:00', '12-01 18:01');
    expect((await report()).on('01')).toMatchObject({ workedMinutes: 240, pay: 30_000, flags: [] });
  });

  it('rounds half a rate with a percent once, to the centavo', async () => {
    await settings({ restDayPercent: 30 });
    await api('put', `/staff/${ana.id}/rate`, { dailyRate: 60_001, effectiveFrom: '2026-12-01' });
    await work(240);
    expect((await report()).on('01').pay).toBe(39_001); // 39000.65
  });

  it('adds night pay to the full, half and decided amount', async () => {
    await settings({ nightPayPerHour: 1000, restDayPercent: 30 });
    await entry('12-01 15:00', '12-01 23:00'); // 480 minutes, 60 at night
    await entry('12-02 19:00', '12-02 23:00'); // 240, 60
    await entry('12-03 21:00', '12-03 23:30'); // 150, 90
    let r = await report();
    expect([r.on('01').pay, r.on('02').pay]).toEqual([79_000, 40_000]);
    expect(r.on('03')).toMatchObject(undecided);
    expectError(await decideRest(78_001, '2026-12-03'), 400, 'VALIDATION_ERROR');
    await decideRest(20_000, '2026-12-03').expect(204);
    r = await report();
    expect(r.on('03')).toMatchObject({ pay: 21_500, flags: [] });
    expect(r.totals).toMatchObject({ pay: 140_500, pending: false });
  });

  it('can be decided from 0 up to the full rate plus percents, and the last decision counts', async () => {
    await settings({ restDayPercent: 30, specialHolidayWorkedPercent: 50 });
    await holiday('2026-12-01', 'special');
    await work(239);
    for (const bad of [-1, 0.5, '100', undefined, 108_001]) expectError(await decideRest(bad), 400, 'VALIDATION_ERROR');
    expect((await report()).on('01')).toMatchObject(undecided);
    for (const pay of [108_000, 0, 12_345]) {
      await decideRest(pay).expect(204);
      expect((await report()).on('01')).toMatchObject({ pay, flags: [] });
    }
    expect(await prisma.restDayDecision.findMany({ orderBy: { id: 'asc' }, select: { pay: true, workedMinutes: true } })).toEqual(
      [108_000, 0, 12_345].map((pay) => ({ pay, workedMinutes: 239 })),
    );
  });

  it('is asked again when the worked minutes change', async () => {
    const e = await work(100);
    const workUntil = (out: string) => prisma.timeEntry.update({ where: { id: e.id }, data: { clockOut: at(`12-01 ${out}`) } });
    await decideRest(10_000).expect(204);
    await workUntil('09:41');
    expect((await report()).on('01')).toMatchObject({ workedMinutes: 101, ...undecided });
    await decideRest(11_000).expect(204);
    expect((await report()).on('01')).toMatchObject({ pay: 11_000, flags: [] });
    await workUntil('12:00');
    expect((await report()).on('01')).toMatchObject({ pay: 30_000, flags: [] });
  });

  it('is asked again when the decision is above a lowered limit', async () => {
    await work(100);
    await decideRest(RATE).expect(204);
    await api('put', `/staff/${ana.id}/rate`, { dailyRate: RATE - 1, effectiveFrom: '2026-12-01' });
    expect((await report()).on('01')).toMatchObject(undecided);
  });

  it('cannot be decided when there is nothing to decide', async () => {
    await work(240);
    await day('02', '09:00'); // has a shift
    await entry('12-04 08:00', '12-04 09:00', { autoClosed: true });
    await entry('12-20 08:00', '12-20 09:00'); // today, not over yet
    for (const date of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-20', '2026-02-30']) {
      expectError(await decideRest(0, date), 400, 'VALIDATION_ERROR');
    }
    expectError(await decideRest(0, '2026-12-01', 'nobody'), 404, 'NOT_FOUND');
    expect(await prisma.restDayDecision.count()).toBe(0);
  });

  it('stays open without a daily rate', async () => {
    await prisma.dailyRate.deleteMany();
    await work(100);
    expect((await report()).on('01')).toMatchObject(undecided);
    expectError(await decideRest(0), 400, 'VALIDATION_ERROR');
  });

  it('does not change days with a shift', async () => {
    await settings({ restDayPercent: 30 });
    await day('01', '08:00', '10:00');
    expect((await report()).on('01')).toMatchObject({ workedMinutes: 120, pay: null, flags: ['SHORT_UNDECIDED'] });
    await decide('2026-12-01', 0).expect(204);
    expect((await report()).on('01').pay).toBe(RATE);
  });
});

describe('the report', () => {
  it('lists active staff, and inactive ones with records in the cutoff', async () => {
    const [ben, cy] = await Promise.all(['ben', 'cy'].map((n) => createUser({ email: `${n}@test.com`, role: 'staff', active: false })));
    await shift('12-01 08:00', '12-01 17:00', ben.id);
    await shift('12-16 08:00', '12-16 17:00', cy.id);
    expect((await report()).staff.map((s: any) => s.name)).toEqual(['ana', 'ben']);
  });

  it('warns while a tablet may still hold punches', async () => {
    const warning = async () => (await report()).unsyncedWarning;
    const device = await prisma.device.create({ data: { name: 'T', tokenHash: 'x' } });
    const set = (data: object) => prisma.device.update({ where: { id: device.id }, data });
    expect(await warning()).toBe(true);
    await set({ lastSyncAt: at('12-15 23:59') });
    expect(await warning()).toBe(true);
    await set({ lastSyncAt: at('12-16 00:00') });
    expect(await warning()).toBe(false);
    await set({ pendingCount: 1 });
    expect(await warning()).toBe(true);
    await set({ revokedAt: at('12-10 00:00') });
    expect(await warning()).toBe(true);
    await set({ revokedAt: at('11-30 00:00') });
    expect(await warning()).toBe(false);
  });
});

describe('the CSV', () => {
  it('has one row per person with hours and no money', async () => {
    await day('01', '08:00', '18:30');
    await entry('12-02 08:00', '12-02 08:20');
    await prisma.user.update({ where: { id: ana.id }, data: { name: '=HYPERLINK("http://x","Niño")' } });
    const res = await api('get', `/payroll/export?${RANGE}`).expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toBe('attachment; filename="hours-2026-12-01-to-2026-12-15.csv"');
    expect(res.text.replace('\uFEFF', '').split('\r\n')).toEqual([
      'Name,Worked hours,Short hours,Offset hours,Overtime hours,Night hours,Rest day hours,Regular holiday hours,Special holiday hours',
      `"'=HYPERLINK(""http://x"",""Niño"")",10.83,0.00,0.00,1.50,0.00,0.33,0.00,0.00`,
      '',
    ]);
  });

  it('makes formulas in names harmless', () => {
    for (const name of ['=1+1', '+1', '-1', '@SUM(A1)', ' =1', '\t=1', '\tx', '\u200B=1', '＝1']) {
      expect(csvText(name)).toBe(`"'${name}"`);
    }
    expect(csvText('Ana-Lou "Al", Cruz')).toBe('"Ana-Lou ""Al"", Cruz"');
  });
});
