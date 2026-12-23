import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import type { User } from '@prisma/client';
import { app, createUser, loginToken, resetDb } from './helpers';
import { prisma } from '../src/db';

let ana: User, ben: User, off: User;
let ownerToken: string, anaToken: string;

/** Manila wall-clock time, e.g. at('12-01 22:00'). */
const at = (s: string) => new Date(`2026-${s.replace(' ', 'T')}:00+08:00`);
const iso = (s: string) => at(s).toISOString();

beforeEach(async () => {
  // Wednesday 9 December 01:00 in Manila, which is still Tuesday in UTC.
  vi.useFakeTimers({ toFake: ['Date'], now: at('12-09 01:00') });
  await resetDb();
  await createUser({ email: 'owner@test.com', role: 'owner' });
  ana = await createUser({ email: 'ana@test.com', role: 'staff' });
  ben = await createUser({ email: 'ben@test.com', role: 'staff' });
  off = await createUser({ email: 'off@test.com', role: 'staff', active: false });
  ownerToken = await loginToken('owner@test.com');
  anaToken = await loginToken('ana@test.com');
});
afterEach(async () => {
  vi.useRealTimers();
  await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS fail_save');
});
afterAll(() => prisma.$disconnect());

const post = (path: string, body: object, token = ownerToken) =>
  request(app).post(`/api/shifts/${path}`).set('Authorization', `Bearer ${token}`).send(body);
const addShift = (staff: User, start: string, end: string, note: string | null = null) =>
  prisma.shift.create({ data: { staffId: staff.id, start: at(start), end: at(end), note } });
const stored = async () =>
  (await prisma.shift.findMany({ orderBy: [{ start: 'asc' }, { end: 'asc' }] })).map((s) => ({
    staffId: s.staffId,
    start: s.start.toISOString(),
    end: s.end.toISOString(),
    note: s.note,
  }));
const shape = (staff: User, start: string, end: string, note: string | null = null) => ({
  staffId: staff.id, start: iso(start), end: iso(end), note,
});
const skip = (staff: User, start: string, end: string, reason: string) => ({
  staffId: staff.id, start: iso(start), end: iso(end), reason,
});

const bulk = (o: object = {}) => ({
  staffId: ana.id, fromDate: '2026-12-07', toDate: '2026-12-13', weekdays: [1, 2, 3, 4, 5, 6, 7],
  startTime: '09:00', endTime: '17:00', preview: false, ...o,
});
const copy = (o: object = {}) => ({
  sourceWeekStart: '2026-11-30', targetFromDate: '2026-12-07', targetToDate: '2026-12-13', preview: false, ...o,
});
const update = (o: object = {}) => ({
  staffId: ana.id, fromDate: '2026-12-01', toDate: '2026-12-31', startTime: '10:00', endTime: '18:00', preview: false, ...o,
});
const del = (o: object = {}) => ({
  staffId: ana.id, fromDate: '2026-12-01', toDate: '2026-12-31', preview: false, ...o,
});

/** The preview must save nothing and match what the save then does. */
async function previewThenSave(path: string, body: object) {
  const before = await stored();
  const preview = await post(path, { ...body, preview: true });
  expect(preview.status).toBe(200);
  expect(preview.body.preview).toBe(true);
  expect(await stored()).toEqual(before);
  const saved = await post(path, { ...body, preview: false });
  expect(saved.status).toBe(200);
  expect(saved.body).toEqual({ ...preview.body, preview: false });
  return saved.body;
}

describe('POST /api/shifts/bulk', () => {
  it('creates on Manila weekdays from today on, both ends included', async () => {
    // Monday 7 to Wednesday 16, Mondays and Wednesdays: the 7th is past, today (9th) counts.
    const res = await previewThenSave('bulk', bulk({ toDate: '2026-12-16', weekdays: [1, 3], startTime: '00:30', note: ' Bar ' }));
    const expected = ['12-09', '12-14', '12-16'].map((d) => shape(ana, `${d} 00:30`, `${d} 17:00`, 'Bar'));
    expect(res).toEqual({ preview: false, shifts: expected, skipped: [] });
    expect(await stored()).toEqual(expected);
  });

  it('treats weekday 7 as Sunday', async () => {
    const res = await previewThenSave('bulk', bulk({ weekdays: [7] }));
    expect(res.shifts).toEqual([shape(ana, '12-13 09:00', '12-13 17:00')]);
  });

  it('ends overnight shifts on the next day', async () => {
    const res = await previewThenSave('bulk', bulk({ weekdays: [4], startTime: '22:00', endTime: '06:00' }));
    expect(res.shifts).toEqual([shape(ana, '12-10 22:00', '12-11 06:00')]);
  });

  it('skips exact duplicates only', async () => {
    await addShift(ana, '12-10 09:00', '12-10 17:00', 'other note');
    await addShift(ana, '12-11 09:00', '12-11 16:00');
    await addShift(ben, '12-12 09:00', '12-12 17:00');
    const res = await previewThenSave('bulk', bulk({ weekdays: [4, 5, 6] }));
    expect(res.shifts.map((s: any) => s.start)).toEqual([iso('12-11 09:00'), iso('12-12 09:00')]);
    expect(res.skipped).toEqual([skip(ana, '12-10 09:00', '12-10 17:00', 'DUPLICATE')]);
    expect(await prisma.shift.count()).toBe(5);
  });

  it('identical requests sent together create the shifts once', async () => {
    await Promise.all([post('bulk', bulk()), post('bulk', bulk())]);
    expect(await prisma.shift.count()).toBe(5);
  });

  it('allows 184 days, not 185', async () => {
    const ok = await post('bulk', bulk({ fromDate: '2027-01-01', toDate: '2027-07-03', preview: true }));
    expect(ok.body.shifts).toHaveLength(184);
    const tooLong = await post('bulk', bulk({ fromDate: '2027-01-01', toDate: '2027-07-04', preview: true }));
    expect([tooLong.status, tooLong.body.error.code]).toEqual([400, 'VALIDATION_ERROR']);
  });

  it('rejects invalid input', async () => {
    const bad = [
      { preview: undefined }, { preview: 'true' }, { staffId: 'nope' }, { staffId: off.id },
      { weekdays: [] }, { weekdays: [0] }, { weekdays: [8] }, { startTime: '9:00' }, { endTime: '24:00' },
      { endTime: '09:00' }, { fromDate: '2026-02-30' }, { fromDate: '2026-12-14' }, { toDate: '2026-12-13T00:00:00Z' },
    ];
    for (const o of bad) {
      const res = await post('bulk', bulk(o));
      expect([o, res.status, res.body.error?.code]).toEqual([o, 400, 'VALIDATION_ERROR']);
    }
    expect(await prisma.shift.count()).toBe(0);
  });
});

describe('POST /api/shifts/copy-week', () => {
  it('copies a past week to each target week, keeping existing shifts', async () => {
    await addShift(ana, '11-30 09:00', '11-30 17:00', 'Mon');
    await addShift(ben, '12-06 22:00', '12-07 06:00', 'Sun night');
    await addShift(ana, '12-07 00:00', '12-07 08:00'); // the week after the source
    await addShift(ana, '12-14 12:00', '12-14 20:00');
    const res = await previewThenSave('copy-week', copy({ targetToDate: '2026-12-20' }));
    // Monday the 7th is past, so only that Sunday and the whole second week are created.
    expect(res.shifts).toEqual([
      shape(ben, '12-13 22:00', '12-14 06:00', 'Sun night'),
      shape(ana, '12-14 09:00', '12-14 17:00', 'Mon'),
      shape(ben, '12-20 22:00', '12-21 06:00', 'Sun night'),
    ]);
    expect(res.skipped).toEqual([]);
    expect(await prisma.shift.count()).toBe(7);
  });

  it('skips inactive staff and duplicates, and can copy one person', async () => {
    for (const s of [ana, ben, off]) await addShift(s, '12-04 09:00', '12-04 17:00');
    await addShift(off, '11-30 09:00', '11-30 17:00'); // would land before today: not listed
    await addShift(ana, '12-11 09:00', '12-11 17:00');
    const one = await post('copy-week', copy({ staffId: ben.id, preview: true }));
    expect(one.body).toMatchObject({ shifts: [shape(ben, '12-11 09:00', '12-11 17:00')], skipped: [] });
    const all = await previewThenSave('copy-week', copy());
    expect(all.shifts).toEqual([shape(ben, '12-11 09:00', '12-11 17:00')]);
    expect(all.skipped).toHaveLength(2);
    expect(all.skipped).toEqual(expect.arrayContaining([
      skip(ana, '12-11 09:00', '12-11 17:00', 'DUPLICATE'),
      skip(off, '12-11 09:00', '12-11 17:00', 'STAFF_INACTIVE'),
    ]));
  });

  it('rejects wrong weekdays, long ranges and unknown staff', async () => {
    const bad = [
      { sourceWeekStart: '2026-12-01' }, { targetFromDate: '2026-12-08' }, { targetToDate: '2026-12-14' },
      { targetToDate: '2026-12-06' }, { targetToDate: '2027-06-13' }, { staffId: 'nope' }, { preview: undefined },
    ];
    for (const o of bad) {
      const res = await post('copy-week', copy(o));
      expect([o, res.status, res.body.error?.code]).toEqual([o, 400, 'VALIDATION_ERROR']);
    }
    expect((await post('copy-week', copy({ targetToDate: '2027-06-06' }))).status).toBe(200); // 26 weeks
  });
});

describe('POST /api/shifts/bulk-update', () => {
  it('changes times on the same start date, from today on', async () => {
    await addShift(ana, '12-08 09:00', '12-08 17:00');
    await addShift(ana, '12-09 00:15', '12-09 08:00', 'keep'); // today, already started
    await addShift(ana, '12-10 22:00', '12-11 06:00');
    await addShift(ben, '12-10 09:00', '12-10 17:00');
    const res = await previewThenSave('bulk-update', update({ startTime: '20:00', endTime: '02:00' }));
    expect(res).toEqual({
      preview: false,
      shifts: [shape(ana, '12-09 20:00', '12-10 02:00', 'keep'), shape(ana, '12-10 20:00', '12-11 02:00')],
      skipped: [],
    });
    expect(await stored()).toEqual([
      shape(ana, '12-08 09:00', '12-08 17:00'),
      shape(ana, '12-09 20:00', '12-10 02:00', 'keep'),
      shape(ben, '12-10 09:00', '12-10 17:00'),
      shape(ana, '12-10 20:00', '12-11 02:00'),
    ]);
  });

  it('skips changes that would make a duplicate, in either order', async () => {
    await addShift(ana, '12-10 08:00', '12-10 12:00');
    await addShift(ana, '12-10 10:00', '12-10 18:00'); // already at the new times
    await addShift(ana, '12-11 08:00', '12-11 12:00');
    await addShift(ana, '12-11 13:00', '12-11 17:00');
    const res = await previewThenSave('bulk-update', update());
    expect(res.shifts).toEqual([shape(ana, '12-11 10:00', '12-11 18:00')]);
    expect(res.skipped).toEqual([
      skip(ana, '12-10 10:00', '12-10 18:00', 'DUPLICATE'),
      skip(ana, '12-11 10:00', '12-11 18:00', 'DUPLICATE'),
    ]);
  });
});

describe('POST /api/shifts/bulk-delete', () => {
  it('deletes one person\'s shifts in the range, from today on', async () => {
    await addShift(ana, '12-08 23:59', '12-09 08:00');
    await addShift(ana, '12-09 00:00', '12-09 08:00', 'today');
    await addShift(ana, '12-31 23:59', '12-31 23:59');
    await prisma.shift.create({
      data: { staffId: ana.id, start: new Date('2027-01-01T00:00:00+08:00'), end: new Date('2027-01-01T08:00:00+08:00') },
    });
    await addShift(ben, '12-10 09:00', '12-10 17:00');
    const res = await previewThenSave('bulk-delete', del());
    expect(res).toEqual({
      preview: false,
      shifts: [shape(ana, '12-09 00:00', '12-09 08:00', 'today'), shape(ana, '12-31 23:59', '12-31 23:59')],
      skipped: [],
    });
    expect((await stored()).map((s) => s.start)).toEqual([
      iso('12-08 23:59'), iso('12-10 09:00'), '2026-12-31T16:00:00.000Z',
    ]);
  });
});

describe('all routes', () => {
  it('update and delete validate the range and work for inactive staff', async () => {
    for (const [path, make] of [['bulk-update', update], ['bulk-delete', del]] as const) {
      for (const o of [{ staffId: 'nope' }, { toDate: '2026-11-30' }, { toDate: '2027-06-03' }, { preview: undefined }]) {
        const res = await post(path, make(o));
        expect([path, o, res.status, res.body.error?.code]).toEqual([path, o, 400, 'VALIDATION_ERROR']);
      }
      expect((await post(path, make({ toDate: '2027-06-02' }))).status).toBe(200); // 184 days
      expect((await post(path, make({ staffId: off.id }))).status).toBe(200);
    }
    expect((await post('bulk-update', update({ endTime: '10:00' }))).status).toBe(400);
  });

  it('reject impossible and malformed dates', async () => {
    for (const bad of ['2026-02-30', '2026-12-7', 'soon', '', null, 5]) {
      const bodies = [
        ['bulk', bulk({ fromDate: bad })], ['bulk', bulk({ toDate: bad })],
        ['copy-week', copy({ sourceWeekStart: bad })], ['copy-week', copy({ targetFromDate: bad })],
        ['copy-week', copy({ targetToDate: bad })],
        ['bulk-update', update({ fromDate: bad })], ['bulk-delete', del({ toDate: bad })],
      ] as const;
      for (const [path, body] of bodies) {
        const res = await post(path, body);
        expect([path, bad, res.status, res.body.error?.code]).toEqual([path, bad, 400, 'VALIDATION_ERROR']);
      }
    }
  });

  it('are owner only', async () => {
    const calls = [['bulk', bulk()], ['copy-week', copy()], ['bulk-update', update()], ['bulk-delete', del()]] as const;
    for (const [path, body] of calls) {
      const res = await post(path, body, anaToken);
      expect([path, res.status, res.body.error.code]).toEqual([path, 403, 'FORBIDDEN']);
      expect((await request(app).post(`/api/shifts/${path}`).send(body)).status).toBe(401);
    }
  });

  it('roll back completely when a save fails partway', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await addShift(ana, '12-03 09:00', '12-03 17:00'); // source for copy-week
    await addShift(ana, '12-04 09:00', '12-04 17:00');
    await addShift(ana, '12-10 08:00', '12-10 12:00');
    await addShift(ana, '12-11 08:00', '12-11 12:00');
    const before = await stored();
    const cases = [
      ['bulk', bulk(), 'BEFORE INSERT ON shifts WHEN (SELECT COUNT(*) FROM shifts) >= 5'],
      ['copy-week', copy(), 'BEFORE INSERT ON shifts WHEN (SELECT COUNT(*) FROM shifts) >= 5'],
      ['bulk-update', update(), `BEFORE UPDATE ON shifts WHEN OLD.start = ${at('12-11 08:00').getTime()}`],
      ['bulk-delete', del(), 'BEFORE DELETE ON shifts WHEN (SELECT COUNT(*) FROM shifts) <= 3'],
    ] as const;
    for (const [path, body, when] of cases) {
      await prisma.$executeRawUnsafe(`CREATE TRIGGER fail_save ${when} BEGIN SELECT RAISE(ABORT, 'forced'); END`);
      const res = await post(path, body);
      expect([path, res.status]).toEqual([path, 500]);
      expect(await stored()).toEqual(before);
      await prisma.$executeRawUnsafe('DROP TRIGGER fail_save');
      const retry = await post(path, { ...body, preview: true });
      expect([path, retry.body.shifts.length >= 2]).toEqual([path, true]);
    }
    quiet.mockRestore();
  });
});
