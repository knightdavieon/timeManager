import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import type { User } from '@prisma/client';
import { app, call, createUser, loginToken, outcome, png, resetDb } from './helpers';
import { prisma } from '../src/db';
import { sha256 } from '../src/tokens';

const HOUR = 3600_000;
const start = Date.parse('2027-01-04T06:00:00Z');
const PERSONAL = { phone: '+63 917-123 4567', address: '12 Mabini St, Manila', emergencyName: 'Rosa Diaz', emergencyPhone: '02 8123 4567' };
const JOB = { position: 'Barista', startDate: '2027-01-16', employmentType: 'probationary', dailyRate: 60000 };
const DEVICE = { 'X-Device-Token': 'dev' };

let liza: User, ana: User;
let owner: string, marco: string, anaToken: string;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: start });
  await resetDb();
  liza = await createUser({ email: 'liza@test.com', role: 'owner' });
  await createUser({ email: 'marco@test.com', role: 'owner' });
  ana = await createUser({ email: 'ana@test.com', role: 'staff' });
  await prisma.device.create({ data: { name: 'Tablet', tokenHash: sha256('dev') } });
  [owner, marco, anaToken] = [await loginToken('liza@test.com'), await loginToken('marco@test.com'), await loginToken('ana@test.com')];
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

type Link = { id: string; token: string; expiresAt: string };
const newLink = async (label?: string): Promise<Link> => {
  const res = await call('post', '/employee-links', owner, { label });
  expect(res.status).toBe(201);
  return res.body;
};
const form = (link: Link, body: object = {}) => ({
  token: link.token, requestId: randomUUID(), name: 'Dina Diaz', email: 'dina@test.com', password: 'dinas-password', pin: '739164',
  ...PERSONAL, ...body,
});
const join = (link: Link, body: object = {}) => call('post', '/join', null, form(link, body));
const linkStatuses = async () =>
  Object.fromEntries((await call('get', '/employee-links', owner)).body.map((l: any) => [l.label, l.status]));
const check = (token: string, address = '203.0.113.1') =>
  request(app).post('/api/links/check').set('X-Forwarded-For', address).send({ token });
const login = (email: string, password: string) => request(app).post('/api/auth/login').send({ email, password });
/** An application that is waiting. Returns its id. */
async function applied(body: object = {}, label = 'Dina, barista') {
  const link = await newLink(label);
  expect((await join(link, body)).status).toBe(201);
  return (await prisma.employeeApplication.findUniqueOrThrow({ where: { linkId: link.id } })).id;
}
const approve = (id: string, body: object = {}, token = owner) =>
  call('post', `/applications/${id}/approve`, token, { ...JOB, ...body });
const reject = (id: string, token = owner) => call('post', `/applications/${id}/reject`, token);

describe('employee links (HIRE-1)', () => {
  it('shows each state, and the token only once', async () => {
    const link = await newLink('open');
    expect(link).toEqual({ id: expect.any(String), token: expect.stringMatching(/^[\w-]{43}$/), expiresAt: new Date(start + 72 * HOUR).toISOString() });
    await call('delete', `/employee-links/${(await newLink('cancelled')).id}`, owner);
    await applied({ email: 'w@test.com' }, 'waiting');
    await approve(await applied({ email: 'a@test.com' }, 'approved'));
    await reject(await applied({ email: 'r@test.com' }, 'rejected'));
    const res = await call('get', '/employee-links', marco);
    expect(Object.fromEntries(res.body.map((l: any) => [l.label, l.status]))).toEqual(
      Object.fromEntries(['open', 'cancelled', 'waiting', 'approved', 'rejected'].map((s) => [s, s])),
    );
    expect(res.body.find((l: any) => l.label === 'open')).toEqual({
      id: link.id, label: 'open', createdBy: 'liza', createdAt: new Date(start).toISOString(), expiresAt: link.expiresAt, status: 'open',
    });
    expect(JSON.stringify([res.body, await prisma.employeeLink.findMany()])).not.toContain(link.token);
    expect((await call('post', '/employee-links', owner)).status).toBe(201); // the label is optional
  });

  it('works for 72 hours, and sending late is refused', async () => {
    const link = await newLink('x');
    vi.setSystemTime(start + 72 * HOUR - 1);
    expect((await check(link.token)).status).toBe(204);
    vi.setSystemTime(start + 72 * HOUR);
    expect([outcome(await check(link.token)), outcome(await join(link))]).toEqual(['410 LINK_EXPIRED', '410 LINK_EXPIRED']);
    owner = await loginToken('liza@test.com');
    expect(await linkStatuses()).toEqual({ x: 'expired' });
  });

  it('cancelling stops it at once, unless the form was sent', async () => {
    const link = await newLink();
    for (let n = 0; n < 2; n++) expect((await call('delete', `/employee-links/${link.id}`, marco)).status).toBe(204);
    expect([outcome(await check(link.token)), outcome(await join(link))]).toEqual(['410 LINK_CANCELLED', '410 LINK_CANCELLED']);
    expect(await prisma.employeeApplication.count()).toBe(0);
    const sent = await newLink();
    await join(sent);
    expect(outcome(await call('delete', `/employee-links/${sent.id}`, owner))).toBe('409 ALREADY_DECIDED');
    expect(outcome(await call('delete', '/employee-links/nope', owner))).toBe('404 NOT_FOUND');
  });

  it('slows down guessing per address, never a real link', async () => {
    const link = await newLink();
    for (let i = 0; i < 20; i++) expect(outcome(await check(`guess-${i}`))).toBe('404 LINK_INVALID');
    expect(outcome(await check('guess'))).toBe('429 TOO_MANY_ATTEMPTS');
    expect((await check(link.token)).status).toBe(204);
    expect(outcome(await check('guess', '203.0.113.2'))).toBe('404 LINK_INVALID');
    vi.setSystemTime(start + HOUR / 4);
    expect(outcome(await check('guess'))).toBe('404 LINK_INVALID');
  });

  it('counts guesses on the join and accept routes too, and keeps the two kinds of link apart', async () => {
    const link = await newLink();
    const invitation = (await call('post', '/owner-invitations', owner, { name: 'N', email: 'n@test.com', password: 'password123' })).body;
    const accept = { email: 'n@test.com', code: invitation.code, password: 'long-password' };
    for (let i = 0; i < 10; i++) {
      expect(outcome(await join({ ...link, token: invitation.token }))).toBe('404 LINK_INVALID');
      expect(outcome(await call('post', '/owner-invitations/accept', null, { ...accept, token: link.token }))).toBe('404 LINK_INVALID');
    }
    expect(outcome(await join({ ...link, token: 'x' }))).toBe('429 TOO_MANY_ATTEMPTS');
    expect((await join(link)).status).toBe(201);
  });

  it('is for owners only, as are the applications', async () => {
    const id = await applied();
    const link = await newLink();
    for (const [method, path] of [
      ['post', '/employee-links'], ['get', '/employee-links'], ['delete', `/employee-links/${link.id}`],
      ['get', '/applications'], ['post', `/applications/${id}/approve`], ['post', `/applications/${id}/reject`],
    ] as const) {
      expect(outcome(await call(method, path, anaToken))).toBe('403 FORBIDDEN');
      expect(outcome(await call(method, path))).toBe('401 UNAUTHORIZED');
    }
  });
});

describe('the form (HIRE-2)', () => {
  it('is sent once, and makes nothing active', async () => {
    const link = await newLink('Dina, barista');
    const body = form(link, { email: ' Dina@Test.com', name: '<b>Dina</b>' });
    const res = await call('post', '/join', null, body);
    expect([res.status, res.text]).toEqual([201, '']);
    // Sent again after a lost answer, also at the same moment and after the 3 days.
    await Promise.all([1, 2].map(async () => expect((await call('post', '/join', null, body)).status).toBe(201)));
    expect(outcome(await join(link))).toBe('410 LINK_USED');
    expect(outcome(await check(link.token))).toBe('410 LINK_USED');

    const list = await call('get', '/applications', marco);
    expect(list.body).toEqual([
      { id: expect.any(String), label: 'Dina, barista', name: '<b>Dina</b>', email: 'dina@test.com', ...PERSONAL, sentAt: new Date(start).toISOString() },
    ]);
    expect(await prisma.user.count()).toBe(3);
    expect(outcome(await login('dina@test.com', 'dinas-password'))).toBe('401 APPROVAL_PENDING');
    expect(outcome(await login('dina@test.com', 'wrong-one'))).toBe('401 INVALID_CREDENTIALS');
    expect((await call('get', '/staff', owner)).text).not.toContain('dina');
    expect((await request(app).get('/api/kiosk/staff').set(DEVICE)).body).toHaveLength(1);
  });

  it('makes one application from the same form sent twice at once, and lets one of two forms win', async () => {
    const link = await newLink();
    const body = form(link);
    const same = await Promise.all([1, 2, 3].map(() => call('post', '/join', null, body)));
    expect(same.map(outcome)).toEqual(['201', '201', '201']);
    const other = await newLink();
    const two = await Promise.all([join(other, { email: 'x@test.com' }), join(other, { email: 'y@test.com' })]);
    expect(two.map(outcome).sort()).toEqual(['201', '410 LINK_USED']);
    expect(await prisma.employeeApplication.count()).toBe(2);
  });

  it('names what is missing or wrong, without repeating it, and keeps the link', async () => {
    const link = await newLink();
    for (const field of ['name', 'email', 'password', 'pin', 'phone', 'address', 'emergencyName', 'emergencyPhone', 'requestId']) {
      const res = await join(link, { [field]: undefined });
      expect([outcome(res), res.body.error.message]).toEqual(['400 VALIDATION_ERROR', expect.stringContaining(field)]);
    }
    const wrong = {
      name: 'x'.repeat(101), email: 'not-an-email', password: 'seven-7', pin: '739', phone: '091', address: 'a'.repeat(301),
      emergencyName: '  ', emergencyPhone: 'call my mother',
    };
    for (const [field, value] of Object.entries(wrong)) {
      const res = await join(link, { [field]: value });
      expect([outcome(res), res.body.error.message]).toEqual(['400 VALIDATION_ERROR', expect.stringContaining(field)]);
      expect(res.text).not.toContain(value);
    }
    for (const field of ['phone', 'emergencyPhone']) {
      for (const value of ['-------', '+63 917 1', '1-2-3-4-5-6', '1'.repeat(21), '0917123x', '0917\n1234']) {
        expect(outcome(await join(link, { [field]: value })), value).toBe('400 VALIDATION_ERROR');
      }
    }
    expect((await join(link, { name: 'x'.repeat(100), address: 'a'.repeat(300), phone: '0917123', emergencyPhone: '1'.repeat(20) })).status).toBe(201);
  });

  it('refuses an email in use and is cancelled by the tenth', async () => {
    await applied({ email: 'waiting@test.com' });
    await call('post', '/owner-invitations', owner, { name: 'N', email: 'invited@test.com', password: 'password123' });
    const link = await newLink('x');
    const used = ['ana@test.com', ' ANA@test.com', 'waiting@test.com', 'invited@test.com', 'liza@test.com'];
    for (const email of [...used, ...used.slice(0, 4)]) expect(outcome(await join(link, { email }))).toBe('409 EMAIL_TAKEN');
    expect((await linkStatuses()).x).toBe('open');
    expect(outcome(await join(link, { email: 'ana@test.com' }))).toBe('409 EMAIL_TAKEN');
    expect((await linkStatuses()).x).toBe('cancelled');
    expect(outcome(await join(link))).toBe('410 LINK_CANCELLED');
    expect(outcome(await call('post', '/owner-invitations', owner, { name: 'N', email: 'waiting@test.com', password: 'password123' }))).toBe('409 EMAIL_TAKEN');
  });
});

describe('approving and rejecting (HIRE-3)', () => {
  it('approving sets everything at once, also long after the link ended', async () => {
    const id = await applied();
    vi.setSystemTime(start + 400 * HOUR);
    marco = await loginToken('marco@test.com');
    const res = await approve(id, {}, marco);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: expect.any(String), name: 'Dina Diaz', email: 'dina@test.com', role: 'staff', active: true });
    const staffId = res.body.id;
    expect((await call('get', `/staff/${staffId}/personal`, marco)).body).toEqual(PERSONAL);
    expect((await call('get', `/staff/${staffId}/employment`, marco)).body).toEqual({
      position: 'Barista', startDate: '2027-01-16', employmentType: 'probationary',
    });
    expect((await call('get', `/staff/${staffId}/rates`, marco)).body).toMatchObject([{ dailyRate: 60000, effectiveFrom: '2027-01-16' }]);
    expect((await call('get', '/applications', marco)).body).toEqual([]);
    expect((await login('dina@test.com', 'dinas-password')).status).toBe(200);
    const punch = await request(app).post('/api/kiosk/punch').set(DEVICE).send({ staffId, pin: '739164' });
    expect(punch.body.action).toBe('in');
    const row = await prisma.employeeApplication.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'approved', userId: staffId, passwordHash: null, pinHash: null, phone: null });
    expect(row.decidedById).toBe((await prisma.user.findUniqueOrThrow({ where: { email: 'marco@test.com' } })).id);
  });

  it('must sign first when both documents are published', async () => {
    for (const type of ['contract', 'nda']) {
      await call('put', `/documents/${type}`, owner, { title: 'T', text: '{{position}} {{employmentType}} {{startDate}} {{dailyRate}}', requireResign: false });
    }
    const staffId = (await approve(await applied())).body.id;
    const punch = await request(app).post('/api/kiosk/punch').set(DEVICE).send({ staffId, pin: '739164' });
    expect(outcome(punch)).toBe('403 SIGNATURE_REQUIRED');
    const docs = await call('get', '/me/documents', await loginToken('dina@test.com', 'dinas-password'));
    expect(docs.body[0].text).toBe('Barista probationary January 16, 2027 600.00');
  });

  it('needs all four job details', async () => {
    const id = await applied();
    for (const body of [
      { position: undefined }, { position: ' ' }, { startDate: null }, { startDate: 'soon' }, { employmentType: null }, { dailyRate: undefined }, { dailyRate: 0 }, { dailyRate: 1.5 },
    ]) {
      const res = await approve(id, body);
      expect([outcome(res), res.body.error.message]).toEqual(['400 VALIDATION_ERROR', expect.stringContaining(Object.keys(body)[0])]);
    }
    expect(await prisma.user.count()).toBe(3);
  });

  it('leaves nothing behind if it fails halfway', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const id = await applied();
    await prisma.$executeRawUnsafe(`CREATE TRIGGER fail_rate BEFORE INSERT ON daily_rates BEGIN SELECT RAISE(ABORT, 'disk'); END`);
    try {
      expect(outcome(await approve(id))).toBe('500 INTERNAL');
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER fail_rate');
    }
    expect(log).toHaveBeenCalledTimes(1);
    expect([await prisma.user.count(), await prisma.personalDetails.count(), await prisma.employmentDetails.count()]).toEqual([3, 0, 0]);
    expect((await approve(id)).status).toBe(200);
  });

  it('keeps waiting if the email was taken meanwhile', async () => {
    const id = await applied();
    await call('post', '/staff', owner, { name: 'D', email: 'dina@test.com', password: 'other-password' });
    expect(outcome(await approve(id))).toBe('409 EMAIL_TAKEN');
    expect((await call('get', '/applications', owner)).body).toHaveLength(1);
    await prisma.user.update({ where: { email: 'dina@test.com' }, data: { email: 'd2@test.com' } });
    expect((await approve(id)).status).toBe(200);
  });

  it('rejecting erases the person and keeps the label, dates and who', async () => {
    const link = await newLink('Carlo');
    await join(link, { email: 'carlo@test.com' });
    const [{ id }] = (await call('get', '/applications', owner)).body;
    expect((await reject(id)).status).toBe(204);
    expect(await prisma.employeeApplication.findUnique({ where: { id } })).toEqual({
      id, linkId: link.id, requestId: expect.any(String), status: 'rejected', sentAt: new Date(start), decidedAt: new Date(start),
      decidedById: liza.id, userId: null, name: null, email: null, passwordHash: null, pinHash: null, phone: null, address: null,
      emergencyName: null, emergencyPhone: null,
    });
    expect(await linkStatuses()).toEqual({ Carlo: 'rejected' });
    expect(outcome(await login('carlo@test.com', 'dinas-password'))).toBe('401 INVALID_CREDENTIALS');
    expect(outcome(await join(link))).toBe('410 LINK_USED');
    expect((await join(await newLink(), { email: 'carlo@test.com' })).status).toBe(201); // free again
  });

  it('the first decision counts', async () => {
    const id = await applied();
    const results = await Promise.all([approve(id), reject(id, marco), approve(id, {}, marco)]);
    expect(results.map(outcome).sort()).toEqual(['200', '409 ALREADY_DECIDED', '409 ALREADY_DECIDED']);
    expect(outcome(await approve('nope'))).toBe('404 NOT_FOUND');
    expect(outcome(await reject('nope'))).toBe('404 NOT_FOUND');
  });
});

describe('personal details (DATA-1)', () => {
  const none = { phone: null, address: null, emergencyName: null, emergencyPhone: null };
  const save = (body: object, token = owner) => call('put', `/staff/${ana.id}/personal`, token, body);

  it('are empty at first, changed by owners and read by the person', async () => {
    expect((await call('get', `/staff/${ana.id}/personal`, owner)).body).toEqual(none);
    expect((await save(PERSONAL)).body).toEqual(PERSONAL);
    expect((await call('get', '/me/personal', anaToken)).body).toEqual(PERSONAL);
    expect((await save({ ...PERSONAL, phone: null })).body).toEqual({ ...PERSONAL, phone: null });
    await call('put', `/staff/${ana.id}`, owner, { active: false });
    expect((await call('get', `/staff/${ana.id}/personal`, marco)).body).toEqual({ ...PERSONAL, phone: null });
  });

  it('are refused to staff, and for bad values and ids', async () => {
    const ben = await createUser({ email: 'ben@test.com', role: 'staff' });
    for (const id of [ana.id, ben.id]) expect(outcome(await call('get', `/staff/${id}/personal`, anaToken))).toBe('403 FORBIDDEN');
    expect(outcome(await save(PERSONAL, anaToken))).toBe('403 FORBIDDEN');
    expect(outcome(await call('get', '/me/personal'))).toBe('401 UNAUTHORIZED');
    for (const body of [{}, { phone: '0917 123 4567' }, { ...PERSONAL, phone: '123' }, { ...PERSONAL, emergencyPhone: '-------' }, { ...PERSONAL, address: '' }]) {
      expect(outcome(await save(body))).toBe('400 VALIDATION_ERROR');
    }
    for (const id of ['nope', liza.id]) expect(outcome(await call('get', `/staff/${id}/personal`, owner))).toBe('404 NOT_FOUND');
  });

  it('appear nowhere else', async () => {
    const id = (await approve(await applied())).body.id;
    await save(PERSONAL);
    await request(app).post('/api/kiosk/punch').set(DEVICE).send({ staffId: id, pin: '739164' });
    const cutoff = '?from=2027-01-01&to=2027-01-15';
    const answers = await Promise.all([
      ...['/staff', '/me', '/timesheet', `/payroll${cutoff}`, `/payroll/export${cutoff}`, '/owners', '/owners/history', '/locks', '/unlocks',
        '/employee-links', '/applications', '/punch-issues', '/corrections', '/leave', '/shifts', '/devices', '/signatures',
        '/signatures/status', `/staff/${id}/employment`, `/staff/${id}/rates`].map((path) => call('get', path, owner)),
      ...['/kiosk/staff', '/kiosk/who-is-in', '/kiosk/config'].map((path) => request(app).get(`/api${path}`).set(DEVICE)),
      login('dina@test.com', 'dinas-password'),
    ]);
    expect(answers.map((a) => a.status)).toEqual(answers.map(() => 200));
    for (const value of Object.values(PERSONAL)) expect(answers.map((a) => a.text).join()).not.toContain(value);
  });
});

it('nothing in the logs shows a link, code, password, PIN or personal detail, also when saving fails', async () => {
  const written: string[] = [];
  for (const m of ['error', 'log', 'warn', 'info', 'debug'] as const) {
    vi.spyOn(console, m).mockImplementation((...args) => void written.push(args.map(String).join(' ')));
  }
  const failing = async (table: string, job: () => PromiseLike<{ status: number; body: any }>) => {
    await prisma.$executeRawUnsafe(`CREATE TRIGGER fail_it BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'disk'); END`);
    try {
      expect(outcome(await job())).toBe('500 INTERNAL');
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER fail_it');
    }
  };
  const link = await newLink();
  const invitation = (await call('post', '/owner-invitations', owner, { name: 'N', email: 'n@test.com', password: 'password123' })).body;
  await failing('employee_applications', () => join(link));
  await failing('personal_details', () => call('put', `/staff/${ana.id}/personal`, owner, PERSONAL));
  await failing('users', () =>
    call('post', '/owner-invitations/accept', null, { token: invitation.token, code: invitation.code, email: 'n@test.com', password: 'ninas-password' }));
  await join(link);
  const [{ id }] = (await call('get', '/applications', owner)).body;
  await failing('daily_rates', () => approve(id));
  await approve(id);
  expect(written).toHaveLength(4);
  for (const secret of [link.token, invitation.token, invitation.code, 'dinas-password', 'ninas-password', '739164', 'dina@', ...Object.values(PERSONAL)]) {
    expect(written.join('\n')).not.toContain(secret);
  }
});

it('a signature body that is not JSON is still INVALID_JSON', async () => {
  const res = await request(app).post('/api/me/documents/nda/sign').set('Authorization', `Bearer ${anaToken}`)
    .set('Content-Type', 'application/json').send(`{"signature": ${png().toString('base64')}`);
  expect(outcome(res)).toBe('400 INVALID_JSON');
});
