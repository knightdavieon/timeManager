import { publicEncrypt, randomUUID, constants } from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import type { User } from '@prisma/client';
import { app, createUser, loginToken, png, resetDb } from './helpers';
import { prisma } from '../src/db';
import { hashPassword } from '../src/auth';
import { sha256 } from '../src/tokens';

const PIN = '482915';
/** Manila time in December 2026, e.g. at('10 08:00'). */
const at = (s: string) => new Date(`2026-12-${s.replace(' ', 'T')}:00+08:00`);
const setNow = (s: string) => vi.setSystemTime(at(s));

let ben: User;
let owner: string;
let key: { id: string; publicKey: string };
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  setNow('09 09:00');
  await resetDb();
  await createUser({ email: 'owner@test.com', role: 'owner' });
  const user = await createUser({ email: 'ben@test.com', role: 'staff' });
  ben = await prisma.user.update({ where: { id: user.id }, data: { pinHash: await hashPassword(PIN) } });
  owner = (await prisma.user.findFirstOrThrow({ where: { role: 'owner' } })).id;
  await prisma.device.create({ data: { name: 'Tablet', tokenHash: sha256('dev') } });
  key = (await device('get', '/kiosk/config')).body.pinKey;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

const device = (method: 'get' | 'post', path: string) => request(app)[method](`/api${path}`).set('X-Device-Token', 'dev');
/** Logs in each time, as sessions end while the clock moves. */
async function as(email: string, method: 'get' | 'post' | 'put', path: string, body?: object) {
  return request(app)[method](`/api${path}`).set('Authorization', `Bearer ${await loginToken(email)}`).send(body);
}
const asOwner = (method: 'get' | 'post' | 'put', path: string, body?: object) => as('owner@test.com', method, path, body);
async function publish(type: string, requireResign = false) {
  const res = await asOwner('put', `/documents/${type}`, { title: 'T', text: 'For {{name}}', requireResign });
  expect(res.status).toBe(200);
}
async function publishBoth() {
  await publish('contract');
  await publish('nda');
}
async function sign(...types: string[]) {
  const docs = (await as('ben@test.com', 'get', '/me/documents')).body as any[];
  for (const type of types.length ? types : ['contract', 'nda']) {
    const { version, revision } = docs.find((d) => d.type === type);
    const body = { version, revision, fullName: 'Ben Reyes', address: '9 Rizal Ave', signature: png().toString('base64') };
    expect((await as('ben@test.com', 'post', `/me/documents/${type}/sign`, body)).status).toBe(204);
  }
}
const punch = (body: object = {}) => device('post', '/kiosk/punch').send({ staffId: ben.id, pin: PIN, ...body });
/** Punches at a time; the action, or the error code. */
async function punchAt(time: string, body?: object): Promise<string> {
  setNow(time);
  const res = await punch(body);
  return res.body.action ?? res.body.error.code;
}
function encrypt(pin: string) {
  const pem = { key: Buffer.from(key.publicKey, 'base64'), format: 'der', type: 'spki' } as const;
  return publicEncrypt({ ...pem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(pin)).toString('base64');
}
const saved = (action: string, time: string, pin = PIN) => ({
  id: randomUUID() as string, staffId: ben.id, action, punchedAt: at(time).toISOString(), pinKeyId: key.id, encryptedPin: encrypt(pin),
});
async function sync(...punches: ReturnType<typeof saved>[]) {
  const res = await device('post', '/kiosk/punches/sync').send({ sentAt: new Date().toISOString(), pendingCount: 0, punches });
  expect([res.status, [...res.body.received].sort()]).toEqual([200, punches.map((p) => p.id).sort()]);
}
const issues = async () =>
  (await prisma.kioskPunch.findMany({ where: { status: { not: 'applied' } }, orderBy: { punchedAt: 'asc' } }));
const held = async () => (await issues()).map((i) => [i.action, i.punchedAt, i.reason, i.status]);
const approve = (id: string) => asOwner('post', `/punch-issues/${id}/approve`);
const spans = async () => (await prisma.timeEntry.findMany({ orderBy: { clockIn: 'asc' } })).map((e) => [e.clockIn, e.clockOut]);
const minutes = async () => (await asOwner('get', `/timesheet?staffId=${ben.id}`)).body[0].totalMinutes;

describe('clocking in online (SIGN-4)', () => {
  it('works as before until both documents are published', async () => {
    expect(await punchAt('10 08:00')).toBe('in');
    await publish('nda');
    expect(await punchAt('10 09:00')).toBe('out');
    expect(await punchAt('10 10:00')).toBe('in');
    await publish('contract');
    expect(await punchAt('10 12:00')).toBe('out'); // clocking out needs no signature
    expect(await punchAt('10 13:00')).toBe('SIGNATURE_REQUIRED');
  });

  it('needs both signatures, then works at once; a refused try leaves nothing', async () => {
    await publishBoth();
    await prisma.shift.create({ data: { staffId: ben.id, start: at('10 08:00'), end: at('10 17:00') } });
    setNow('10 08:00');
    const id = randomUUID();
    const res = await punch({ id });
    expect([res.status, res.body.error.code]).toEqual([403, 'SIGNATURE_REQUIRED']);
    expect((await punch({ pin: '1111' })).body.error.code).toBe('INVALID_PIN');
    await sign('contract');
    expect((await punch({ id })).body.error.code).toBe('SIGNATURE_REQUIRED');
    expect([await spans(), await prisma.kioskPunch.count()]).toEqual([[], 0]);
    await sign('nda');
    expect(await punchAt('10 08:20', { id })).toBe('in');
    const [entry] = (await asOwner('get', `/timesheet?staffId=${ben.id}`)).body[0].entries;
    expect(entry).toMatchObject({ clockIn: at('10 08:20').toISOString(), lateMinutes: 20 });
  });

  it('a new version blocks the next clock-in only with the tick', async () => {
    await publishBoth();
    await sign();
    await publish('nda');
    expect(await punchAt('10 08:00')).toBe('in');
    await publish('nda', true);
    expect(await punchAt('10 12:00')).toBe('out');
    expect(await punchAt('10 13:00')).toBe('SIGNATURE_REQUIRED');
    await sign('nda');
    expect(await punchAt('10 13:05')).toBe('in');
  });
});

describe('the punch after a held clock-in (SIGN-4)', () => {
  beforeEach(publishBoth);
  /** Ben's offline clock-in, received a minute later. */
  async function heldIn(time: string) {
    const p = saved('in', time);
    setNow(time);
    vi.setSystemTime(Date.now() + 60_000);
    await sync(p);
    return p;
  }

  it('is saved as a clock-out, and both count once approved', async () => {
    const p = await heldIn('10 08:00');
    setNow('10 17:00');
    const id = randomUUID();
    for (let i = 0; i < 2; i++) {
      const res = await punch({ id }); // a repeat gets the same answer
      expect([res.status, res.body.error]).toEqual([
        409, { code: 'PUNCH_HELD', message: 'Saved for an owner to review. You are not clocked in.' },
      ]);
    }
    expect(await held()).toEqual([
      ['in', at('10 08:00'), 'NOT_SIGNED', 'open'], ['out', at('10 17:00'), 'NOT_SIGNED', 'open'],
    ]);
    expect(await minutes()).toBe(0);
    expect((await approve(p.id)).status).toBe(204);
    expect((await approve(id)).status).toBe(204);
    expect(await minutes()).toBe(540);
    expect((await punch({ id })).body).toMatchObject({ action: 'out', at: at('10 17:00').toISOString() });
    expect(await punchAt('10 18:00')).toBe('SIGNATURE_REQUIRED');
  });

  it('also when he has signed since, and from a tablet that sends no id', async () => {
    await heldIn('10 08:00');
    setNow('10 08:30');
    await sign();
    expect(await punchAt('10 17:00', { pin: '1111' })).toBe('INVALID_PIN'); // does not use up the rule
    expect(await punchAt('10 17:00')).toBe('PUNCH_HELD');
    expect(await held()).toHaveLength(2);
    expect(await spans()).toEqual([]);
  });

  it('only that one: after lunch he clocks in and out as normal', async () => {
    const p = await heldIn('10 08:00');
    expect(await punchAt('10 12:00')).toBe('PUNCH_HELD');
    expect(await punchAt('10 12:30')).toBe('SIGNATURE_REQUIRED');
    await sign();
    expect(await punchAt('10 13:00')).toBe('in');
    expect(await punchAt('10 17:00')).toBe('out');
    expect(await minutes()).toBe(240);
    expect((await approve(p.id)).status).toBe(204); // with its clock-out
    expect(await spans()).toEqual([[at('10 08:00'), at('10 12:00')], [at('10 13:00'), at('10 17:00')]]);
    expect(await minutes()).toBe(480);
  });

  it('ends at midnight', async () => {
    await heldIn('10 08:00');
    expect(await punchAt('11 08:00')).toBe('SIGNATURE_REQUIRED');
    await sign();
    expect(await punchAt('11 08:00')).toBe('in');
    expect(await held()).toHaveLength(1);
  });

  it.each([['11 06:10', 'PUNCH_HELD'], ['11 06:59', 'PUNCH_HELD'], ['11 07:00', 'in'], ['11 07:30', 'in']])(
    'overnight it ends 60 minutes after the shift: %s is %s',
    async (time, expected) => {
      await prisma.shift.create({ data: { staffId: ben.id, start: at('10 22:00'), end: at('11 06:00') } });
      await heldIn('10 22:00');
      await sign();
      expect(await punchAt(time)).toBe(expected);
    },
  );

  it('ends when the owner decides on the clock-in', async () => {
    const a = await heldIn('10 08:00');
    await asOwner('post', `/punch-issues/${a.id}/reject`);
    expect(await punchAt('10 09:00')).toBe('SIGNATURE_REQUIRED');
    const b = await heldIn('10 10:00');
    expect((await approve(b.id)).status).toBe(204);
    expect(await punchAt('10 17:00')).toBe('out');
    expect((await held()).map((h) => h[3])).toEqual(['rejected', 'approved']);
  });

  it('never holds a clock-out of someone who really is clocked in', async () => {
    await prisma.timeEntry.create({ data: { userId: ben.id, clockIn: at('10 07:00'), clockInReceivedAt: at('10 07:00') } });
    await heldIn('10 08:00');
    const out = saved('out', '10 12:00');
    setNow('10 12:01');
    await sync(out);
    expect(await spans()).toEqual([[at('10 07:00'), at('10 12:00')]]);
    await sign();
    expect(await punchAt('10 13:00')).toBe('in'); // the clock-out was the one punch after it
  });

  it('a saved clock-out waits too, and a saved clock-in keeps its own action', async () => {
    const [i, o] = [await heldIn('10 08:00'), saved('out', '10 17:00')];
    setNow('10 18:00');
    await sync(o);
    expect((await held()).map((h) => [h[0], h[2]])).toEqual([['in', 'NOT_SIGNED'], ['out', 'NOT_SIGNED']]);
    expect((await approve(i.id)).status).toBe(204);
    expect((await approve(o.id)).status).toBe(204);
    expect(await minutes()).toBe(540);

    await heldIn('11 08:00');
    await sign();
    const again = saved('in', '11 13:00');
    setNow('11 13:01');
    await sync(again); // the next punch, so held although he has signed
    expect((await held()).slice(2).map((h) => [h[0], h[2]])).toEqual([['in', 'NOT_SIGNED'], ['in', 'NOT_SIGNED']]);
    expect(await punchAt('11 17:00')).toBe('PUNCH_HELD'); // going home, after that clock-in
    expect(await punchAt('11 17:05')).toBe('in');
  });

  it('a saved clock-in held only for following a held one holds the punch after it, and no more', async () => {
    await heldIn('10 08:00');
    setNow('10 08:30');
    await sign();
    const again = saved('in', '10 13:00');
    setNow('10 13:01');
    await sync(again);
    expect(await punchAt('10 17:00')).toBe('PUNCH_HELD');
    expect(await held()).toEqual([
      ['in', at('10 08:00'), 'NOT_SIGNED', 'open'],
      ['in', at('10 13:00'), 'NOT_SIGNED', 'open'],
      ['out', at('10 17:00'), 'NOT_SIGNED', 'open'],
    ]);
    expect(await spans()).toEqual([]);
    expect(await punchAt('10 18:00')).toBe('in');
  });

  it('the same when all of them were saved offline', async () => {
    setNow('10 08:30');
    await sign();
    setNow('10 19:00');
    await sync(saved('in', '10 08:00'), saved('in', '10 13:00'), saved('out', '10 17:00'), saved('in', '10 18:00'));
    expect((await held()).map((h) => [h[0], h[2]])).toEqual([
      ['in', 'NOT_SIGNED'], ['in', 'NOT_SIGNED'], ['out', 'NOT_SIGNED'],
    ]);
    expect(await spans()).toEqual([[at('10 18:00'), null]]);
  });
});

describe('the punch after an unanswered one (SIGN-4)', () => {
  beforeEach(publishBoth);
  /** Ben's punch without an answer, received a minute later. */
  async function unanswered(time: string, pin = PIN) {
    const p = saved('unknown', time, pin);
    setNow(time);
    vi.setSystemTime(Date.now() + 60_000);
    await sync(p);
    return p;
  }
  const answer = (id: string, action: string) => asOwner('post', `/punch-issues/${id}/approve`, { action });

  it.each([false, true])('is held as a clock-out, and both count once approved (signed since: %s)', async (signs) => {
    const p = await unanswered('10 08:00');
    setNow('10 08:30');
    if (signs) await sign();
    expect(await punchAt('10 12:00', { pin: '1111' })).toBe('INVALID_PIN'); // does not use up the rule
    const id = randomUUID();
    expect(await punchAt('10 17:00', { id })).toBe('PUNCH_HELD');
    expect(await held()).toEqual([
      ['unknown', at('10 08:00'), 'NO_ACTION', 'open'], ['out', at('10 17:00'), 'NOT_SIGNED', 'open'],
    ]);
    expect(await spans()).toEqual([]);
    expect(await punchAt('10 17:05')).toBe(signs ? 'in' : 'SIGNATURE_REQUIRED'); // only that one
    if (signs) return;
    expect((await answer(p.id, 'in')).status).toBe(204);
    expect((await approve(id)).status).toBe(204);
    expect(await minutes()).toBe(540);
  });

  it.each(['in', 'out'])('is held when it is a saved "%s", also in the same request', async (action) => {
    setNow('10 08:30');
    await sign();
    setNow('10 18:00');
    await sync(saved('unknown', '10 08:00'), saved(action, '10 17:00'));
    expect((await held()).map((h) => [h[0], h[2]])).toEqual([['unknown', 'NO_ACTION'], [action, 'NOT_SIGNED']]);
    expect(await spans()).toEqual([]);
  });

  it('is normal if he had signed before the unanswered one', async () => {
    setNow('10 07:00');
    await sign();
    await unanswered('10 08:00');
    expect(await punchAt('10 17:00')).toBe('in');
  });

  it('is normal if the documents were published after the unanswered one', async () => {
    await prisma.documentVersion.updateMany({ where: { type: 'nda' }, data: { publishedAt: at('10 09:00') } });
    await unanswered('10 08:00');
    setNow('10 10:00');
    await sign();
    expect(await punchAt('10 17:00')).toBe('in');
  });

  it('is normal after one with a wrong PIN', async () => {
    await unanswered('10 08:00', '1111');
    setNow('10 08:30');
    await sign();
    expect(await punchAt('10 17:00')).toBe('in');
  });

  it('is normal from midnight', async () => {
    await unanswered('10 08:00');
    setNow('10 08:30');
    await sign();
    expect(await punchAt('11 00:00')).toBe('in');
  });

  it('is held until midnight', async () => {
    await unanswered('10 08:00');
    setNow('10 08:30');
    await sign();
    expect(await punchAt('10 23:59')).toBe('PUNCH_HELD');
  });

  it('is normal once the owner has decided', async () => {
    const a = await unanswered('10 08:00');
    await asOwner('post', `/punch-issues/${a.id}/reject`);
    expect(await punchAt('10 09:00')).toBe('SIGNATURE_REQUIRED');
    const b = await unanswered('10 10:00');
    expect((await answer(b.id, 'in')).status).toBe(204);
    expect(await punchAt('10 17:00')).toBe('out');
  });

  it('is normal once the owner answered "out", although that did not fit', async () => {
    const p = await unanswered('10 08:00');
    setNow('10 08:30');
    await sign();
    expect((await answer(p.id, 'out')).body.error.code).toBe('PUNCH_CONFLICT');
    expect(await punchAt('10 17:00')).toBe('in');
  });

  it('never holds the clock-out of someone who really is clocked in', async () => {
    await prisma.timeEntry.create({ data: { userId: ben.id, clockIn: at('10 07:00'), clockInReceivedAt: at('10 07:00') } });
    await unanswered('10 08:00');
    expect(await punchAt('10 12:00')).toBe('out');
    expect(await spans()).toEqual([[at('10 07:00'), at('10 12:00')]]);
  });
});

describe('unanswered punches after a held clock-in (PUNCH-1)', () => {
  beforeEach(publishBoth);
  const reject = async (id: string) => expect((await asOwner('post', `/punch-issues/${id}/reject`)).status).toBe(204);
  const answer = (id: string, action: string) => asOwner('post', `/punch-issues/${id}/approve`, { action });
  /** A saved punch, received a minute later. */
  async function offline(action: string, time: string, pin = PIN) {
    const p = saved(action, time, pin);
    setNow(time);
    vi.setSystemTime(Date.now() + 60_000);
    await sync(p);
    return p;
  }
  async function signAt(time: string) {
    setNow(time);
    await sign();
  }
  /** Held clock-in at 08:00, signed at 08:30. */
  async function morning() {
    const p = await offline('in', '10 08:00');
    await signAt('10 08:30');
    return p;
  }
  /** The same with an unanswered punch at 13:00. */
  async function day() {
    return [await morning(), await offline('unknown', '10 13:00')];
  }
  const nightShift = () => prisma.shift.create({ data: { staffId: ben.id, start: at('10 22:00'), end: at('11 06:00') } });

  it('1, 2, 4, 5: holds the next punch as a clock-out; approving pays the day; then normal rules', async () => {
    await asOwner('put', `/staff/${ben.id}/rate`, { dailyRate: 65000, effectiveFrom: '2026-12-01' });
    await prisma.shift.create({ data: { staffId: ben.id, start: at('10 08:00'), end: at('10 17:00') } });
    const [i, u] = await day();
    setNow('10 17:00');
    const id = randomUUID();
    for (let n = 0; n < 2; n++) {
      const res = await punch({ id }); // a repeat gets the same answer
      expect([res.status, res.body.error]).toEqual([
        409, { code: 'PUNCH_HELD', message: 'Saved for an owner to review. You are not clocked in.' },
      ]);
    }
    expect(await held()).toEqual([
      ['in', at('10 08:00'), 'NOT_SIGNED', 'open'],
      ['unknown', at('10 13:00'), 'NO_ACTION', 'open'],
      ['out', at('10 17:00'), 'NOT_SIGNED', 'open'],
    ]);
    const pay = async () =>
      (await asOwner('get', '/payroll?from=2026-12-01&to=2026-12-15')).body.staff[0].days.find((d: any) => d.date === '2026-12-10');
    setNow('10 18:00');
    expect(await pay()).toMatchObject({ pay: null, flags: ['NEEDS_CHECKING'] });
    expect((await approve(i.id)).status).toBe(204);
    expect((await approve(id)).status).toBe(204);
    await reject(u.id);
    expect(await spans()).toEqual([[at('10 08:00'), at('10 17:00')]]);
    expect(await pay()).toMatchObject({ pay: 65000, flags: [] });
  });

  it('5: on the next day he is clocked in, with nothing decided yet', async () => {
    await day();
    expect(await punchAt('10 17:00')).toBe('PUNCH_HELD');
    expect(await punchAt('11 08:00')).toBe('in');
  });

  it.each(['in', 'out'])('6: holds a saved "%s", which appears once when sent twice', async (action) => {
    await day();
    const next = saved(action, '10 17:00');
    setNow('10 18:00');
    await sync(next);
    await sync(next);
    expect((await held()).slice(2)).toEqual([[action, at('10 17:00'), 'NOT_SIGNED', 'open']]);
    expect(await spans()).toEqual([]);
  });

  it('6: the same when all of them arrive in one request', async () => {
    await signAt('10 08:30');
    setNow('10 19:00');
    await sync(
      saved('in', '10 08:00'), saved('unknown', '10 12:00'), saved('unknown', '10 13:00'), saved('out', '10 17:00'),
      saved('in', '10 18:00'),
    );
    expect((await held()).map((h) => h[2])).toEqual(['NOT_SIGNED', 'NO_ACTION', 'NO_ACTION', 'NOT_SIGNED']);
    expect(await spans()).toEqual([[at('10 18:00'), null]]);
  });

  it.each([['10 23:59', 'PUNCH_HELD'], ['11 00:00', 'in'], ['11 08:00', 'in']])(
    '7: ends at midnight: %s is %s',
    async (time, expected) => {
      await day();
      expect(await punchAt(time)).toBe(expected);
    },
  );

  it.each([['11 06:10', 'PUNCH_HELD'], ['11 06:59', 'PUNCH_HELD'], ['11 07:00', 'in'], ['11 07:30', 'in']])(
    '7: overnight it ends 60 minutes after the shift: %s is %s',
    async (time, expected) => {
      await nightShift();
      await offline('in', '10 22:00');
      await signAt('10 22:30');
      await offline('unknown', '11 02:00');
      expect(await punchAt(time)).toBe(expected);
    },
  );

  it('8: once the clock-in is approved, the next punch closes it as normal', async () => {
    const [i] = await day();
    setNow('10 15:00');
    expect((await approve(i.id)).status).toBe(204);
    expect(await punchAt('10 17:00')).toBe('out');
    expect(await spans()).toEqual([[at('10 08:00'), at('10 17:00')]]);
  });

  it('8: the same for a saved clock-out', async () => {
    const [i] = await day();
    setNow('10 15:00');
    expect((await approve(i.id)).status).toBe(204);
    await offline('out', '10 17:00');
    expect(await spans()).toEqual([[at('10 08:00'), at('10 17:00')]]);
  });

  it('9: is normal once the owner answered "out", although that did not fit', async () => {
    const [, u] = await day();
    expect((await answer(u.id, 'out')).body.error.code).toBe('PUNCH_CONFLICT');
    expect((await held())[1]).toEqual(['out', at('10 13:00'), 'NO_ACTION', 'open']);
    expect(await punchAt('10 17:00')).toBe('in');
  });

  it('9: an "out" answer in the middle also ends it for the unanswered one after it', async () => {
    await morning();
    const first = await offline('unknown', '10 12:00');
    await offline('unknown', '10 13:00');
    expect((await answer(first.id, 'out')).body.error.code).toBe('PUNCH_CONFLICT');
    expect(await punchAt('10 17:00')).toBe('in');
  });

  it('10: one with a wrong PIN is not his punch', async () => {
    await morning();
    await offline('unknown', '10 12:00');
    await offline('unknown', '10 13:00', '1111');
    expect((await held())[2][2]).toBe('WRONG_PIN');
    expect(await punchAt('10 17:00')).toBe('PUNCH_HELD');
    expect(await punchAt('10 17:05')).toBe('in');
  });

  it('10: nor is it when it is the only one after the clock-in', async () => {
    await morning();
    await offline('unknown', '10 13:00', '1111');
    expect(await punchAt('10 17:00')).toBe('PUNCH_HELD');
  });

  it('11: only one punch is held, so a second try clocks him in', async () => {
    await morning();
    await offline('unknown', '10 12:00');
    expect(await punchAt('10 13:00')).toBe('PUNCH_HELD');
    expect(await punchAt('10 13:01')).toBe('in');
  });

  it('12: is normal without a held clock-in, and after a held clock-out', async () => {
    await signAt('10 07:00');
    await offline('unknown', '10 08:00');
    await offline('unknown', '10 09:00');
    expect(await punchAt('10 12:00')).toBe('in');
    expect(await punchAt('10 13:00')).toBe('out');
    await offline('unknown', '10 14:00');
    expect(await punchAt('10 17:00')).toBe('in');
  });

  it('12: an unanswered punch after the held clock-out starts nothing', async () => {
    await morning();
    expect(await punchAt('10 12:00')).toBe('PUNCH_HELD');
    await offline('unknown', '10 13:00');
    expect(await punchAt('10 17:00')).toBe('in');
  });

  it('12: a real clock-in and out in between end it, also without an id', async () => {
    await morning();
    expect(await punchAt('10 09:00')).toBe('PUNCH_HELD');
    expect(await punchAt('10 10:00')).toBe('in');
    expect(await punchAt('10 11:00')).toBe('out');
    await offline('unknown', '10 13:00');
    expect(await punchAt('10 17:00')).toBe('in');
  });

  it('13: each unanswered one passes it on, until the clock-out', async () => {
    await morning();
    await offline('unknown', '10 12:00');
    await offline('unknown', '10 13:00');
    expect(await punchAt('10 17:00')).toBe('PUNCH_HELD');
    expect((await held()).map((h) => h[0])).toEqual(['in', 'unknown', 'unknown', 'out']);
    expect(await punchAt('10 17:05')).toBe('in');
  });

  it('13: starts from an unanswered one of someone unsigned too', async () => {
    await offline('unknown', '10 08:00');
    await signAt('10 08:30');
    await offline('unknown', '10 13:00');
    expect(await punchAt('10 17:00')).toBe('PUNCH_HELD');
  });

  it.each([
    ['11 06:50', true, 'PUNCH_HELD'], ['11 07:30', true, 'in'],
    ['11 06:50', false, 'PUNCH_HELD'], ['11 07:30', false, 'SIGNATURE_REQUIRED'],
  ])('13: the time limit does not move: %s (signed: %s) is %s', async (time, signs, expected) => {
    await nightShift();
    await offline('in', '10 22:00');
    if (signs) await signAt('10 22:30');
    await offline('unknown', '11 02:00');
    await offline('unknown', '11 06:30');
    expect(await punchAt(time)).toBe(expected);
  });

  it('13: an unanswered one after the time limit starts nothing if he had signed', async () => {
    await day();
    await offline('unknown', '11 08:00');
    expect(await punchAt('11 12:00')).toBe('in');
  });

  it('14: still holds if the clock-in was rejected after the unanswered one', async () => {
    const [i] = await day();
    setNow('10 15:00');
    await reject(i.id);
    expect(await punchAt('10 17:00')).toBe('PUNCH_HELD');
    expect((await held())[2]).toEqual(['out', at('10 17:00'), 'NOT_SIGNED', 'open']);
    expect(await punchAt('10 17:01')).toBe('in');
  });

  it('14: the same for saved punches that arrive after the decision', async () => {
    const i = await morning();
    setNow('10 15:00');
    await reject(i.id);
    setNow('10 18:00');
    await sync(saved('unknown', '10 13:00'), saved('out', '10 17:00'));
    expect((await held()).slice(1).map((h) => h[2])).toEqual(['NO_ACTION', 'NOT_SIGNED']);
  });

  it('14: is normal if the clock-in was rejected before the unanswered one', async () => {
    const i = await morning();
    setNow('10 12:00');
    await reject(i.id);
    await offline('unknown', '10 13:00');
    expect(await punchAt('10 17:00')).toBe('in');
  });

  it('14: in a row, each one only needs the one before it to have been open then', async () => {
    const i = await morning();
    const first = await offline('unknown', '10 12:00');
    setNow('10 12:30');
    await reject(i.id);
    await offline('unknown', '10 13:00');
    setNow('10 15:00');
    await reject(first.id);
    expect(await punchAt('10 17:00')).toBe('PUNCH_HELD');
  });

  it('15: is normal if the unanswered one was rejected and the clock-in still waits', async () => {
    const [, u] = await day();
    setNow('10 15:00');
    await reject(u.id);
    expect(await punchAt('10 17:00')).toBe('in');
  });

  it('never holds the clock-out of someone who really is clocked in', async () => {
    await prisma.timeEntry.create({ data: { userId: ben.id, clockIn: at('10 07:00'), clockInReceivedAt: at('10 07:00') } });
    await day();
    expect(await punchAt('10 17:00')).toBe('out');
    expect(await spans()).toEqual([[at('10 07:00'), at('10 17:00')]]);
  });
});

describe('approved corrections after a held clock-in (FIX-2)', () => {
  const OVERNIGHT = { start: '10 21:00', end: '11 06:00' };
  const hold = async (...punches: ReturnType<typeof saved>[]) => {
    vi.setSystemTime(Date.parse(punches.at(-1)!.punchedAt) + 60_000);
    await sync(...punches);
  };
  /** Files a correction at `time` and approves it. */
  async function correct(time: string, clockIn: string, clockOut: string, replaceEntryIds: string[] = []) {
    setNow(time);
    const body = { staffId: ben.id, pin: PIN, date: at(clockIn).toISOString().slice(0, 10), clockIn: at(clockIn), clockOut: at(clockOut), reason: 'Forgot' };
    const filed = await device('post', '/kiosk/corrections').send(body);
    expect(filed.status).toBe(201);
    expect((await asOwner('post', `/corrections/${filed.body.id}/approve`, { replaceEntryIds })).status).toBe(204);
  }
  beforeEach(publishBoth);

  it.each([true, false])('1, 2: still holds the 5 PM punch (with an unanswered one at 1 PM: %s)', async (unanswered) => {
    await hold(saved('in', '10 08:00'));
    await sign();
    if (unanswered) await hold(saved('unknown', '10 13:00'));
    await correct('10 16:00', '10 14:00', '10 15:00');
    expect(await punchAt('10 17:00')).toBe('PUNCH_HELD');
    expect(await spans()).toEqual([[at('10 14:00'), at('10 15:00')]]);
    expect((await held()).at(-1)).toEqual(['out', at('10 17:00'), 'NOT_SIGNED', 'open']);
    expect(await punchAt('10 17:01')).toBe('in'); // 6: only that one
  });

  it.each(['in', 'out'])('2: the same for a saved "%s"', async (action) => {
    await hold(saved('in', '10 08:00'));
    await sign();
    await correct('10 16:00', '10 14:00', '10 15:00');
    await hold(saved(action, '10 17:00'));
    expect((await held()).map((h) => h[2])).toEqual(['NOT_SIGNED', 'NOT_SIGNED']);
  });

  it.each([['10 23:59', 'PUNCH_HELD'], ['11 00:00', 'in'], ['11 08:00', 'in']])('3: ends at midnight (%s: %s)', async (time, result) => {
    await hold(saved('in', '10 08:00'));
    await sign();
    await correct('10 16:00', '10 14:00', '10 15:00');
    expect(await punchAt(time)).toBe(result);
  });

  it.each([['11 06:59', 'PUNCH_HELD'], ['11 07:00', 'in']])('3: ends an hour after an overnight shift (%s: %s)', async (time, result) => {
    await prisma.shift.create({ data: { staffId: ben.id, start: at(OVERNIGHT.start), end: at(OVERNIGHT.end) } });
    await hold(saved('in', '10 21:00'));
    await sign();
    await correct('11 04:00', '10 22:00', '11 01:00');
    expect(await punchAt(time)).toBe(result);
  });

  it.each([false, true])('4: a real punch in between still ends it, also once corrected (without an id: %s)', async (corrected) => {
    await hold(saved('in', '10 08:00'));
    await sign();
    await prisma.timeEntry.create({
      data: {
        id: 'real', userId: ben.id, clockIn: at('10 14:00'), clockInReceivedAt: at('10 14:00'),
        clockOut: at('10 15:00'), clockOutReceivedAt: at('10 15:00'),
      },
    });
    if (corrected) await correct('10 16:00', '10 14:00', '10 15:30', ['real']);
    expect(await punchAt('10 17:00')).toBe('in');
  });
});

describe('saved clock-ins (SIGN-5)', () => {
  it('are judged by the time of the punch, not of the sync', async () => {
    setNow('10 07:00');
    await publishBoth();
    setNow('10 08:30');
    await sign();
    setNow('10 09:00');
    await sync(saved('in', '10 08:00'), saved('in', '10 08:45'));
    // 08:45 is after signing, but it is the one punch after a held clock-in.
    expect((await held()).map((h) => h[1])).toEqual([at('10 08:00'), at('10 08:45')]);

    setNow('11 08:30');
    await publish('contract', true);
    setNow('11 09:00');
    await sync(saved('in', '11 08:00'));
    expect((await spans()).at(-1)).toEqual([at('11 08:00'), null]);
    expect(await held()).toHaveLength(2);
  });

  it('from before both were published count as normal', async () => {
    setNow('10 07:00');
    await publish('contract');
    setNow('10 09:00');
    await publish('nda');
    setNow('10 10:00');
    await sync(saved('in', '10 08:00'));
    expect(await held()).toEqual([]);
    setNow('10 18:00');
    await sync(saved('out', '10 17:00')); // clocked in before he had to sign
    expect(await minutes()).toBe(540);
  });

  it('a whole offline day is held once, makes the pay pending, and can be approved unsigned', async () => {
    await publishBoth();
    await asOwner('put', `/staff/${ben.id}/rate`, { dailyRate: 65000, effectiveFrom: '2026-12-01' });
    await prisma.shift.create({ data: { staffId: ben.id, start: at('10 08:00'), end: at('10 17:00') } });
    const [i, o] = [saved('in', '10 08:00'), saved('out', '10 17:00')];
    setNow('11 09:00');
    await sync(i, o);
    await sync(i, o);
    expect((await asOwner('get', '/punch-issues')).body).toMatchObject([
      { id: i.id, action: 'in', reason: 'NOT_SIGNED', status: 'open' }, { id: o.id, action: 'out', reason: 'NOT_SIGNED', status: 'open' },
    ]);
    const day = async () =>
      (await asOwner('get', '/payroll?from=2026-12-01&to=2026-12-15')).body.staff[0].days.find((d: any) => d.date === '2026-12-10');
    expect(await day()).toMatchObject({ pay: null, flags: ['NEEDS_CHECKING'] });
    expect((await approve(i.id)).status).toBe(204);
    expect((await approve(o.id)).status).toBe(204);
    expect(await spans()).toEqual([[at('10 08:00'), at('10 17:00')]]);
    expect(await day()).toMatchObject({ pay: 65000, flags: [] });
    expect(await punchAt('11 10:00')).toBe('SIGNATURE_REQUIRED');
  });

  it('an earlier in and out next to existing work are held as a pair', async () => {
    setNow('10 07:00');
    await prisma.timeEntry.create({ data: { userId: ben.id, clockIn: at('10 13:00'), clockOut: at('10 17:00') } });
    await publishBoth();
    setNow('10 18:00');
    const i = saved('in', '10 08:00');
    await sync(i, saved('out', '10 12:00'));
    expect((await held()).map((h) => h[2])).toEqual(['NOT_SIGNED', 'NOT_SIGNED']);
    expect((await approve(i.id)).status).toBe(204);
    expect(await minutes()).toBe(480);
  });

  it('other reasons stay as they are, and approving and corrections need no signature', async () => {
    await publishBoth();
    setNow('10 09:00');
    const wrong = saved('in', '10 08:00', '1111');
    await sync(wrong, saved('unknown', '10 08:30'));
    expect((await held()).map((h) => h[2])).toEqual(['WRONG_PIN', 'NO_ACTION']);
    expect((await approve(wrong.id)).status).toBe(204);
    const filed = await device('post', '/kiosk/corrections').send({
      staffId: ben.id, pin: PIN, date: '2026-12-09', clockIn: at('09 08:00'), clockOut: at('09 12:00'), reason: 'Forgot',
    });
    expect(filed.status).toBe(201);
    expect((await asOwner('post', `/corrections/${filed.body.id}/approve`, { replaceEntryIds: [] })).status).toBe(204);
    expect(await spans()).toEqual([[at('09 08:00'), at('09 12:00')], [at('10 08:00'), null]]);
  });

  it('a rejected one adds no hours and is kept', async () => {
    await publishBoth();
    setNow('10 09:00');
    const p = saved('in', '10 08:00');
    await sync(p);
    expect((await asOwner('post', `/punch-issues/${p.id}/reject`)).status).toBe(204);
    expect([await spans(), (await held()).map((h) => h[3])]).toEqual([[], ['rejected']]);
    expect((await issues())[0].decidedById).toBe(owner);
  });
});

it('nothing in the logs shows a PIN, signature or address (SIGN-8)', async () => {
  const written: string[] = [];
  for (const m of ['error', 'log', 'warn', 'info', 'debug'] as const) {
    vi.spyOn(console, m).mockImplementation((...args) => void written.push(JSON.stringify(args)));
  }
  await publishBoth();
  const p = saved('in', '10 08:00');
  setNow('10 09:00');
  // Fails in the database while saving, which is logged.
  await prisma.$executeRawUnsafe(`CREATE TRIGGER fail_one BEFORE INSERT ON kiosk_punches BEGIN SELECT RAISE(ABORT, 'disk'); END`);
  try {
    const res = await device('post', '/kiosk/punches/sync').send({ sentAt: new Date().toISOString(), pendingCount: 0, punches: [p] });
    expect(res.body).toEqual({ received: [] }); // stays on the tablet
  } finally {
    await prisma.$executeRawUnsafe('DROP TRIGGER fail_one');
  }
  await prisma.$executeRawUnsafe(`CREATE TRIGGER fail_two BEFORE INSERT ON document_signatures BEGIN SELECT RAISE(ABORT, 'disk'); END`);
  try {
    const { version, revision } = (await as('ben@test.com', 'get', '/me/documents')).body[0];
    const body = { version, revision, fullName: 'Ben Reyes', address: '9 Rizal Ave', signature: png().toString('base64') };
    expect((await as('ben@test.com', 'post', '/me/documents/contract/sign', body)).status).toBe(500);
  } finally {
    await prisma.$executeRawUnsafe('DROP TRIGGER fail_two');
  }
  await sync(p);
  await sign();
  expect(written).toHaveLength(2);
  for (const secret of [PIN, p.encryptedPin, 'Rizal', 'Reyes', png().toString('base64').slice(0, 24)]) {
    expect(written.join()).not.toContain(secret);
  }
});
