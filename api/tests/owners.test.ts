import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import type { User } from '@prisma/client';
import { app, call, createUser, loginToken, outcome, resetDb } from './helpers';
import request from 'supertest';
import { prisma } from '../src/db';
import { createFirstOwner } from '../src/firstOwner';
import { changeMainOwner, describeMainOwner } from '../src/mainOwnerCommands';

const PASSWORD = 'password123';
const HOUR = 3600_000;
const start = Date.parse('2027-01-04T06:00:00Z');

let liza: User, marco: User, ana: User;
let lizaToken: string, marcoToken: string, anaToken: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: start });
  await resetDb();
  liza = await createUser({ email: 'liza@test.com', role: 'owner' });
  await prisma.mainOwner.create({ data: { id: 'main', userId: liza.id } });
  marco = await createUser({ email: 'marco@test.com', role: 'owner' });
  ana = await createUser({ email: 'ana@test.com', role: 'staff' });
  [lizaToken, marcoToken, anaToken] = [
    await loginToken('liza@test.com'), await loginToken('marco@test.com'), await loginToken('ana@test.com'),
  ];
});
afterEach(() => vi.useRealTimers());
afterAll(() => prisma.$disconnect());

/** Logs Liza in again after the clock has moved past the life of a session. */
const freshLiza = async () => (lizaToken = await loginToken('liza@test.com'));
const invite = (body: object = {}, token = lizaToken) =>
  call('post', '/owner-invitations', token, { name: 'Nina', email: 'nina@test.com', password: PASSWORD, ...body });
type Invited = { id: string; token: string; code: string; expiresAt: string };
const invited = async (body?: object): Promise<Invited> => {
  const res = await invite(body);
  expect(res.status).toBe(201);
  return res.body;
};
const accept = (i: Invited, body: object = {}) =>
  call('post', '/owner-invitations/accept', null, {
    token: i.token, email: 'nina@test.com', code: i.code, password: 'ninas-own-pw', ...body,
  });
const wrongCode = (i: Invited) => (i.code === '000000' ? '111111' : '000000');
const change = (action: 'remove' | 'restore', body: object = {}, token = lizaToken, id = marco.id) =>
  call('post', `/owners/${id}/${action}`, token, { password: PASSWORD, email: 'marco@test.com', ...body });
const statuses = async () => {
  const res = await call('get', '/owners', lizaToken);
  return Object.fromEntries(res.body.map((o: any) => [o.email, o.status]));
};
const history = async () =>
  (await call('get', '/owners/history', lizaToken)).body.map((e: any) => [e.action, e.by, e.email]);

describe("another owner's account (CANNOT_CHANGE_OWNER)", () => {
  it('cannot be changed through any /staff route, by a co-owner or the main owner', async () => {
    const bodies = {
      '': { active: false },
      '/password': { newPassword: 'brand-new-pw' },
      '/pin': { pin: '1234' },
      '/employment': { position: 'X', startDate: null, employmentType: null },
      '/rate': { dailyRate: 1, effectiveFrom: '2027-01-01' },
      '/personal': { phone: null, address: null, emergencyName: null, emergencyPhone: null },
    };
    for (const [token, target] of [[marcoToken, liza], [lizaToken, marco]] as const) {
      for (const [suffix, body] of Object.entries(bodies)) {
        expect(outcome(await call('put', `/staff/${target.id}${suffix}`, token, body))).toBe('403 CANNOT_CHANGE_OWNER');
      }
      for (const body of [{ name: 'X' }, { email: 'x@test.com' }, { active: true }]) {
        expect(outcome(await call('put', `/staff/${target.id}`, token, body))).toBe('403 CANNOT_CHANGE_OWNER');
      }
      expect(await prisma.user.findUnique({ where: { id: target.id } })).toEqual(target);
    }
  });

  it('owners still change their own name and email, and staff', async () => {
    const res = await call('put', `/staff/${marco.id}`, marcoToken, { name: 'Marco B', email: 'mb@test.com' });
    expect(res.body).toEqual({ id: marco.id, name: 'Marco B', email: 'mb@test.com', role: 'owner', active: true });
    expect((await call('put', `/staff/${ana.id}`, marcoToken, { active: false })).status).toBe(200);
    expect(outcome(await call('put', '/staff/nope', marcoToken, { name: 'X' }))).toBe('404 NOT_FOUND');
    expect(outcome(await call('put', `/staff/${liza.id}`, lizaToken, { active: false }))).toBe('400 CANNOT_DEACTIVATE_SELF');
  });
});

describe('GET /owners', () => {
  it('says who is what, and changing name or email changes nothing', async () => {
    await call('put', `/staff/${liza.id}`, lizaToken, { name: 'Liza Cruz', email: 'lc@test.com' });
    await change('remove');
    const i = await invited();
    const none = { invitationId: null, expiresAt: null };
    expect((await call('get', '/owners', lizaToken)).body).toEqual([
      { id: liza.id, name: 'Liza Cruz', email: 'lc@test.com', status: 'main', ...none },
      { id: marco.id, name: 'marco', email: 'marco@test.com', status: 'removed', ...none },
      { id: i.id, name: 'Nina', email: 'nina@test.com', status: 'invited', invitationId: i.id, expiresAt: i.expiresAt },
    ]);
  });

  it('is for owners only, as is the history', async () => {
    for (const path of ['/owners', '/owners/history']) {
      expect(outcome(await call('get', path, anaToken))).toBe('403 FORBIDDEN');
      expect(outcome(await call('get', path))).toBe('401 UNAUTHORIZED');
      expect((await call('get', path, marcoToken)).status).toBe(200);
    }
  });
});

describe('inviting a co-owner (OWN-2)', () => {
  it('gives no access until accepted, then works once', async () => {
    const i = await invited({ email: ' Nina@Test.com ' });
    expect(i).toEqual({
      id: expect.any(String), token: expect.stringMatching(/^[\w-]{43}$/), code: expect.stringMatching(/^\d{6}$/),
      expiresAt: new Date(start + 72 * HOUR).toISOString(),
    });
    expect(await prisma.user.count({ where: { email: 'nina@test.com' } })).toBe(0);
    expect((await call('get', '/staff', lizaToken)).body).toHaveLength(3);
    const stored = JSON.stringify(await prisma.ownerInvitation.findFirst());
    expect(stored).not.toContain(i.token);
    expect(stored).not.toContain(`"${i.code}"`);

    for (let n = 0; n < 3; n++) expect((await call('post', '/links/check', null, { token: i.token })).status).toBe(204);
    const res = await accept(i, { email: 'NINA@test.com ' });
    expect([res.status, res.text]).toEqual([204, '']);
    const token = await loginToken('nina@test.com', 'ninas-own-pw');
    expect((await call('get', '/me', token)).body).toMatchObject({ name: 'Nina', role: 'owner' });
    expect((await statuses())['nina@test.com']).toBe('co_owner');

    expect(outcome(await accept(i, { password: 'another-password' }))).toBe('410 LINK_USED');
    expect(outcome(await call('post', '/links/check', null, { token: i.token }))).toBe('410 LINK_USED');
    expect(await loginToken('nina@test.com', 'another-password')).toBeUndefined();
    expect(await history()).toEqual([['accepted', 'Nina', 'nina@test.com'], ['invited', 'liza', 'nina@test.com']]);
  });

  it('lets exactly one of two at the same moment accept', async () => {
    const i = await invited();
    const results = await Promise.all([accept(i), accept(i, { password: 'another-password' })]);
    expect(results.map(outcome).sort()).toEqual(['204', '410 LINK_USED']);
    expect(await prisma.user.count({ where: { email: 'nina@test.com' } })).toBe(1);
  });

  it('is cancelled by the fifth wrong email or code, and the main owner sees that', async () => {
    const i = await invited();
    expect(outcome(await accept(i, { code: '12345' }))).toBe('400 VALIDATION_ERROR'); // not counted
    expect(outcome(await accept(i, { password: 'short' }))).toBe('400 VALIDATION_ERROR');
    for (let n = 0; n < 5; n++) {
      const res = await accept(i, n % 2 ? { email: 'other@test.com' } : { code: wrongCode(i) });
      expect(outcome(res)).toBe('400 INVITATION_MISMATCH');
      expect(res.text).not.toContain('nina');
    }
    expect(outcome(await accept(i))).toBe('410 LINK_CANCELLED');
    expect(await statuses()).not.toHaveProperty('nina@test.com');
    expect((await history())[0]).toEqual(['cancelled', null, 'nina@test.com']);
  });

  it('counts wrong codes sent at the same moment', async () => {
    const i = await invited();
    const results = await Promise.all(Array.from({ length: 8 }, () => accept(i, { code: wrongCode(i) })));
    expect(results.map(outcome).sort()).toEqual([...Array(5).fill('400 INVITATION_MISMATCH'), ...Array(3).fill('410 LINK_CANCELLED')]);
  });

  it('works for 72 hours', async () => {
    const i = await invited();
    const later = await invited({ email: 'later@test.com' });
    vi.setSystemTime(start + 72 * HOUR - 1);
    expect((await accept(i)).status).toBe(204);
    vi.setSystemTime(start + 72 * HOUR);
    expect(outcome(await accept(later, { email: 'later@test.com' }))).toBe('410 LINK_EXPIRED');
    expect(outcome(await call('post', '/links/check', null, { token: later.token }))).toBe('410 LINK_EXPIRED');
    await freshLiza();
    expect(await statuses()).not.toHaveProperty('later@test.com');
    expect((await invite({ email: 'later@test.com' })).status).toBe(201); // does not stay taken
  });

  it('can be cancelled before, but not after it was accepted', async () => {
    const [i, other] = [await invited(), await invited({ email: 'other@test.com' })];
    for (let n = 0; n < 2; n++) expect((await call('delete', `/owner-invitations/${i.id}`, lizaToken)).status).toBe(204);
    expect(outcome(await accept(i))).toBe('410 LINK_CANCELLED');
    expect((await history()).filter((e: string[]) => e[0] === 'cancelled')).toEqual([['cancelled', 'liza', 'nina@test.com']]);
    expect((await accept(other, { email: 'other@test.com' })).status).toBe(204);
    expect(outcome(await call('delete', `/owner-invitations/${other.id}`, lizaToken))).toBe('409 ALREADY_DECIDED');
    expect(outcome(await call('delete', '/owner-invitations/nope', lizaToken))).toBe('404 NOT_FOUND');
  });

  it('refuses an email that is in use', async () => {
    for (const email of ['ana@test.com', ' MARCO@test.com']) expect(outcome(await invite({ email }))).toBe('409 EMAIL_TAKEN');
    await call('put', `/staff/${ana.id}`, lizaToken, { active: false });
    expect(outcome(await invite({ email: 'ana@test.com' }))).toBe('409 EMAIL_TAKEN');
    await change('remove');
    expect(outcome(await invite({ email: 'Marco@test.com' }))).toBe('409 OWNER_REMOVED');
    const both = await Promise.all([invite(), invite()]);
    expect(both.map(outcome).sort()).toEqual(['201', '409 EMAIL_TAKEN']);
  });

  it('changes nothing if the email was taken before he accepts', async () => {
    const i = await invited();
    await call('post', '/staff', marcoToken, { name: 'N', email: 'nina@test.com', password: 'staff-password' });
    expect(outcome(await accept(i))).toBe('409 EMAIL_TAKEN');
    expect(await loginToken('nina@test.com', 'staff-password')).toBeDefined();
    expect((await prisma.user.findUnique({ where: { email: 'nina@test.com' } }))!.role).toBe('staff');
  });

  it('is only for the main owner', async () => {
    const i = await invited();
    for (const token of [marcoToken, anaToken]) {
      expect(outcome(await invite({ email: 'x@test.com' }, token))).toBe('403 NOT_MAIN_OWNER');
      expect(outcome(await call('delete', `/owner-invitations/${i.id}`, token))).toBe('403 NOT_MAIN_OWNER');
      expect(outcome(await change('remove', {}, token))).toBe('403 NOT_MAIN_OWNER');
      expect(outcome(await change('restore', {}, token))).toBe('403 NOT_MAIN_OWNER');
    }
    expect(outcome(await call('post', '/owner-invitations', null, {}))).toBe('401 UNAUTHORIZED');
  });
});

describe('own password check', () => {
  it('blocks for 15 minutes after 5 wrong ones, for every route that uses it', async () => {
    const tries = [
      () => invite({ password: 'wrong-one' }),
      () => change('remove', { password: 'wrong-one' }),
      () => change('restore', { password: 'wrong-one' }),
      () => call('put', '/me/password', lizaToken, { currentPassword: 'wrong-one', newPassword: 'brand-new-pw' }),
      () => invite({ password: 'wrong-one' }),
    ];
    for (const attempt of tries) expect(outcome(await attempt())).toBe('400 INVALID_CURRENT_PASSWORD');
    const right = [
      () => invite(), () => change('remove'), () => change('restore'),
      () => call('put', '/me/password', lizaToken, { currentPassword: PASSWORD, newPassword: 'brand-new-pw' }),
    ];
    for (const attempt of right) expect(outcome(await attempt())).toBe('429 TOO_MANY_ATTEMPTS');
    expect(await prisma.ownerInvitation.count()).toBe(0);
    // Another account is not affected, and neither is the login. Unlocking does not lift it.
    expect((await call('put', '/me/password', anaToken, { currentPassword: PASSWORD, newPassword: 'brand-new-pw' })).status).toBe(204);
    expect(await loginToken('liza@test.com')).toBeDefined();
    expect((await call('post', '/locks/unlock', marcoToken, { userId: liza.id })).body).toEqual({ unlocked: false });
    vi.setSystemTime(start + 15 * 60_000 - 1);
    expect(outcome(await invite())).toBe('429 TOO_MANY_ATTEMPTS');
    vi.setSystemTime(start + 15 * 60_000);
    expect((await invite()).status).toBe(201);
  });

  it('counts tries made at the same moment', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => invite({ password: 'wrong-one' })));
    expect(results.filter((r) => r.status === 400)).toHaveLength(5);
    expect(results.filter((r) => r.status === 429)).toHaveLength(3);
  });
});

describe('removing and restoring a co-owner (OWN-3)', () => {
  it('ends every session for good and keeps the old password', async () => {
    for (let n = 0; n < 2; n++) expect((await change('remove', { email: ' Marco@Test.com' })).status).toBe(204);
    expect(outcome(await call('get', '/me', marcoToken))).toBe('401 ACCOUNT_DISABLED');
    const login = await request(app).post('/api/auth/login').send({ email: 'marco@test.com', password: PASSWORD });
    expect(outcome(login)).toBe('401 ACCOUNT_DISABLED');
    for (let n = 0; n < 2; n++) expect((await change('restore')).status).toBe(204);
    expect(outcome(await call('get', '/me', marcoToken))).toBe('401 UNAUTHORIZED');
    expect(await loginToken('marco@test.com')).toBeDefined();
    expect(await history()).toEqual([['restored', 'liza', 'marco@test.com'], ['removed', 'liza', 'marco@test.com']]);
  });

  it('ends old sessions too if an earlier build switched them off', async () => {
    await prisma.user.update({ where: { id: marco.id }, data: { active: false } });
    await change('restore');
    expect(outcome(await call('get', '/me', marcoToken))).toBe('401 UNAUTHORIZED');
  });

  it('changes nothing for a wrong password or email, the main owner, staff or an unknown id', async () => {
    expect(outcome(await change('remove', { password: 'wrong-one' }))).toBe('400 INVALID_CURRENT_PASSWORD');
    expect(outcome(await change('remove', { email: 'liza@test.com' }))).toBe('400 EMAIL_MISMATCH');
    for (const action of ['remove', 'restore'] as const) {
      expect(outcome(await change(action, { email: 'liza@test.com' }, lizaToken, liza.id))).toBe('403 CANNOT_CHANGE_OWNER');
      expect(outcome(await change(action, { email: 'ana@test.com' }, lizaToken, ana.id))).toBe('404 NOT_FOUND');
      expect(outcome(await change(action, {}, lizaToken, 'nope'))).toBe('404 NOT_FOUND');
    }
    expect(await prisma.user.findMany({ orderBy: { createdAt: 'asc' } })).toEqual([liza, marco, ana]);
    expect(await history()).toEqual([]);
  });

  it('cancels the open co-owner invitations of someone who was the main owner, not employee links', async () => {
    const i = await invited();
    const link = (await call('post', '/employee-links', lizaToken, {})).body;
    await changeMainOwner(async (q) => (q.startsWith('Email') ? 'marco@test.com' : 'yes'));
    expect(outcome(await invite({}, lizaToken))).toBe('403 NOT_MAIN_OWNER');
    expect((await change('remove', { email: 'liza@test.com' }, marcoToken, liza.id)).status).toBe(204);
    expect(outcome(await accept(i))).toBe('410 LINK_CANCELLED');
    expect((await call('post', '/links/check', null, { token: link.token })).status).toBe(204);
  });
});

describe('server commands', () => {
  it('the setup command makes one main owner and does nothing once any owner exists', async () => {
    const settings = { name: 'New', email: ' New@Test.com', password: 'longenough' };
    await prisma.user.update({ where: { id: liza.id }, data: { active: false } });
    expect(await createFirstOwner(settings)).toMatch(/already an owner/);
    expect(await createFirstOwner({})).toMatch(/already an owner/);
    expect(await prisma.user.count()).toBe(3);

    await resetDb();
    await createUser({ email: 'staff@test.com', role: 'staff' });
    await expect(createFirstOwner({ ...settings, password: 'short' })).rejects.toThrow(/8 characters/);
    await expect(createFirstOwner({ ...settings, email: 'staff@test.com' })).rejects.toThrow(/staff account/);
    await createFirstOwner(settings);
    const token = await loginToken('new@test.com', 'longenough');
    expect((await call('get', '/owners', token)).body).toMatchObject([{ email: 'new@test.com', status: 'main' }]);
  });

  it('shows the main owner and names another one', async () => {
    expect(await describeMainOwner()).toMatch(/^The main owner is: liza <liza@test.com>\nOther owners:\n- marco <marco@test.com>$/);
    const answers = (...list: string[]) => async () => list.shift()!;
    await expect(changeMainOwner(answers('ana@test.com'))).rejects.toThrow(/no owner account/);
    await expect(changeMainOwner(answers('marco@test.com', 'no'))).rejects.toThrow(/Cancelled/);
    expect((await statuses())['liza@test.com']).toBe('main');
    expect(await changeMainOwner(answers(' Marco@test.com', 'yes'))).toMatch(/marco <marco@test.com> is now the main owner/);
    expect(await statuses()).toMatchObject({ 'liza@test.com': 'co_owner', 'marco@test.com': 'main' });
    await change('remove', { email: 'liza@test.com' }, marcoToken, liza.id);
    await expect(changeMainOwner(answers('liza@test.com'))).rejects.toThrow(/switched off/);
  });

  it('names the command for a switched-off main owner only when it can work', async () => {
    await prisma.user.update({ where: { id: liza.id }, data: { active: false } });
    expect(await describeMainOwner()).toContain('switched off. Name another owner with: npm run set-main-owner');
    // As before the update: without the table.
    await prisma.$executeRawUnsafe('ALTER TABLE main_owner RENAME TO main_owner_away');
    try {
      const text = await describeMainOwner();
      expect(text).toContain('After the update, the main owner will be: liza');
      expect(text).toContain('switched off. After npm run db:deploy, name another owner with: npm run set-main-owner');
      await expect(changeMainOwner(async () => 'marco@test.com')).rejects.toThrow(/db:deploy first. Nothing was changed/);
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE main_owner_away RENAME TO main_owner');
    }
  });

  it('takes the oldest owner while none is stored', async () => {
    await prisma.mainOwner.deleteMany();
    expect((await statuses())['liza@test.com']).toBe('main');
    expect(await describeMainOwner()).toContain('is: liza');
  });
});
