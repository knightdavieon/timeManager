import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApi, type Api } from './client';
import { createMockTransport, MOCK_CREDENTIALS, MOCK_KIOSK } from './mock';
import { MOCK_LINKS } from './mockPeople';
import type { JoinInput } from './types';

const HOUR = 3_600_000;
const OWN = MOCK_CREDENTIALS.owner.password;
const MARCO = MOCK_CREDENTIALS.coOwner;

function setup() {
  const transport = createMockTransport({ delayMs: 0 });
  const as = (id: string): Api => createApi(transport, () => `mock-token-${id}`, () => MOCK_KIOSK.deviceToken);
  return { main: as('u-owner'), co: as('u-owner2'), staff: as('u-staff'), anyone: createApi(transport), as };
}

const form = (over: Partial<JoinInput> = {}): JoinInput => ({
  token: MOCK_LINKS.join,
  requestId: 'r-1',
  name: 'Ed New',
  email: 'ed@cafe.test',
  password: 'edward12',
  pin: '9876',
  phone: '0917 555 0000',
  address: '1 Street',
  emergencyName: 'Mum',
  emergencyPhone: '+63 2 555 000',
  ...over,
});
const job = { position: 'Barista', startDate: '2027-01-16', employmentType: 'probationary', dailyRate: 60000 } as const;
const code = (c: string, status?: number) => expect.objectContaining({ code: c, ...(status && { status }) });

async function times(n: number, action: () => Promise<unknown>) {
  for (let i = 0; i < n; i++) await action().catch(() => undefined);
}

afterEach(() => vi.useRealTimers());

describe('mock owners', () => {
  it('lets only the main owner manage co-owners, and protects owner accounts', async () => {
    const { main, co, staff } = setup();
    expect((await co.listOwners()).map((o) => o.status)).toEqual(['main', 'co_owner', 'invited']);
    const body = { name: 'X', email: 'x@cafe.test', password: MARCO.password };
    await expect(co.inviteOwner(body)).rejects.toEqual(code('NOT_MAIN_OWNER', 403));
    await expect(co.cancelOwnerInvitation('inv-nina')).rejects.toEqual(code('NOT_MAIN_OWNER'));
    await expect(co.updateStaff('u-owner', { active: false })).rejects.toEqual(code('CANNOT_CHANGE_OWNER', 403));
    await expect(main.resetStaffPassword('u-owner2', 'something1')).rejects.toEqual(code('CANNOT_CHANGE_OWNER'));
    await expect(main.changeOwner('u-owner', 'remove', { password: OWN, email: 'owner@cafe.test' })).rejects.toEqual(
      code('CANNOT_CHANGE_OWNER'),
    );
    await expect(staff.listOwners()).rejects.toEqual(code('FORBIDDEN'));
    await expect(main.updateStaff('u-owner', { name: 'Olivia O' })).resolves.toMatchObject({ name: 'Olivia O' });
  });

  it('removes and restores a co-owner, ending old sessions for good', async () => {
    const { main, co, anyone } = setup();
    const right = { password: OWN, email: ` ${MARCO.email.toUpperCase()} ` };
    await expect(main.changeOwner('u-owner2', 'remove', { ...right, email: 'x@y.z' })).rejects.toEqual(code('EMAIL_MISMATCH', 400));
    await main.changeOwner('u-owner2', 'remove', right);
    await main.changeOwner('u-owner2', 'remove', right);
    await expect(co.me()).rejects.toMatchObject({ status: 401 });
    await expect(anyone.login(MARCO.email, MARCO.password)).rejects.toMatchObject({ status: 401 });
    await expect(main.inviteOwner({ name: 'M', email: MARCO.email, password: OWN })).rejects.toEqual(code('OWNER_REMOVED', 409));
    await main.changeOwner('u-owner2', 'restore', right);
    await expect(co.me()).rejects.toMatchObject({ status: 401 });
    await expect(anyone.login(MARCO.email, MARCO.password)).resolves.toBeDefined();
    expect((await main.ownerHistory()).map((h) => h.action)).toEqual(['invited', 'removed', 'restored']);
  });

  it('refuses even the right own password after 5 wrong ones, for 15 minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-04T06:00:00Z') });
    const { main } = setup();
    await times(5, () => main.changePassword('nope', 'new-password'));
    const body = { name: 'X', email: 'x@cafe.test', password: OWN };
    await expect(main.inviteOwner(body)).rejects.toEqual(code('TOO_MANY_ATTEMPTS', 429));
    vi.setSystemTime(Date.now() + HOUR / 4);
    await expect(main.inviteOwner(body)).resolves.toMatchObject({ code: expect.stringMatching(/^\d{6}$/) });
  });

  it('accepts an invitation once, and cancels it after 5 wrong tries', async () => {
    const { main, anyone } = setup();
    const first = await main.inviteOwner({ name: 'Pat', email: 'pat@cafe.test', password: OWN });
    const accept = { token: first.token, email: 'pat@cafe.test', code: first.code, password: 'pat-chose-1' };
    await anyone.checkLink(first.token);
    await expect(anyone.login('pat@cafe.test', 'pat-chose-1')).rejects.toEqual(code('INVALID_CREDENTIALS'));
    await anyone.acceptOwnerInvitation(accept);
    await expect(anyone.login('pat@cafe.test', 'pat-chose-1')).resolves.toMatchObject({ user: { role: 'owner' } });
    await expect(anyone.acceptOwnerInvitation(accept)).rejects.toEqual(code('LINK_USED', 410));
    await expect(main.cancelOwnerInvitation(first.id)).rejects.toEqual(code('ALREADY_DECIDED', 409));

    const nina = { token: MOCK_LINKS.owner, email: MOCK_LINKS.ownerEmail, code: MOCK_LINKS.ownerCode, password: 'nina-chose' };
    await times(4, () => anyone.acceptOwnerInvitation({ ...nina, code: '000000' }));
    await expect(anyone.acceptOwnerInvitation({ ...nina, email: 'x@y.z' })).rejects.toEqual(code('INVITATION_MISMATCH', 400));
    await expect(anyone.acceptOwnerInvitation(nina)).rejects.toEqual(code('LINK_CANCELLED', 410));
    expect((await main.ownerHistory()).at(-1)).toMatchObject({ action: 'cancelled', by: null });
  });
});

describe('mock locks', () => {
  it('lists and lifts a tablet lock, and records only a real unlock', async () => {
    const { main, staff, as } = setup();
    const kiosk = as('nobody');
    await times(5, () => kiosk.punch('u-staff', '0000', 'p'));
    await expect(kiosk.punch('u-staff', '1234', 'p1')).rejects.toEqual(code('TOO_MANY_ATTEMPTS'));
    expect((await main.listLocks()).tablets).toMatchObject([{ deviceId: 'd-counter', name: 'Counter tablet' }]);
    await expect(staff.unlock({ deviceId: 'd-counter' })).rejects.toEqual(code('FORBIDDEN'));
    expect(await main.unlock({ deviceId: 'd-counter' })).toEqual({ unlocked: true });
    expect(await main.unlock({ deviceId: 'd-counter' })).toEqual({ unlocked: false });
    await expect(kiosk.punch('u-staff', '1234', 'p2')).resolves.toMatchObject({ staffName: 'Sam Staff' });
    expect(await main.listUnlocks()).toMatchObject([{ by: 'Olivia Owner', kind: 'tablet', name: 'Counter tablet' }]);
  });

  it('tells a lock for one place from one everywhere, and hides unknown emails', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-04T01:00:00Z') });
    const { main, anyone } = setup();
    const { email, password } = MOCK_CREDENTIALS.staff;
    await times(5, () => anyone.login('stranger@x.test', 'nope'));
    await times(5, () => anyone.login(MOCK_CREDENTIALS.inactive.email, 'nope'));
    await times(5, () => anyone.login(email, 'nope'));
    expect((await main.listLocks()).logins).toEqual([
      { userId: 'u-staff', name: 'Sam Staff', email, scope: 'one_place', lockedUntil: '2027-01-04T01:15:00.000Z', wrongTries: 5 },
    ]);
    for (let i = 0; i < 3; i++) {
      vi.setSystemTime(Date.now() + HOUR / 4);
      await times(5, () => anyone.login(email, 'nope'));
    }
    expect((await main.listLocks()).logins).toMatchObject([{ scope: 'everywhere', wrongTries: 20 }]);
    await main.unlock({ userId: 'u-staff' });
    await expect(anyone.login(email, password)).resolves.toBeDefined();
  });
});

describe('mock employee links', () => {
  it('saves a form once, keeps the person out until approval, then sets everything up', async () => {
    const { main, anyone, as } = setup();
    await anyone.checkLink(MOCK_LINKS.join);
    await anyone.join(form());
    await anyone.join(form());
    await expect(anyone.join(form({ requestId: 'r-2' }))).rejects.toEqual(code('LINK_USED', 410));
    const waiting = (await main.listApplications()).filter((a) => a.name === 'Ed New');
    expect(waiting).toHaveLength(1);
    expect(JSON.stringify(waiting)).not.toMatch(/edward12|9876|demo-join|requestId/);
    await expect(anyone.login('ed@cafe.test', 'edward12')).rejects.toEqual(code('APPROVAL_PENDING', 401));
    await expect(anyone.login('ed@cafe.test', 'wrong')).rejects.toEqual(code('INVALID_CREDENTIALS', 401));
    expect((await main.listStaff()).some((s) => s.name === 'Ed New')).toBe(false);

    const user = await main.approveApplication(waiting[0].id, job);
    expect(user).toEqual({ id: user.id, name: 'Ed New', email: 'ed@cafe.test', role: 'staff', active: true });
    expect(await main.listRates(user.id)).toEqual([{ dailyRate: 60000, effectiveFrom: '2027-01-16' }]);
    expect(await main.getEmployment(user.id)).toMatchObject({ position: 'Barista', startDate: '2027-01-16' });
    expect(await as(user.id).myPersonal()).toMatchObject({ address: '1 Street', emergencyName: 'Mum' });
    await expect(anyone.login('ed@cafe.test', 'edward12')).resolves.toBeDefined();
    await expect(main.rejectApplication(waiting[0].id)).rejects.toEqual(code('ALREADY_DECIDED', 409));
  });

  it('erases a rejected person, and frees their email', async () => {
    const { main, anyone } = setup();
    await main.rejectApplication('l-dina');
    expect(await main.listApplications()).toEqual([]);
    await expect(anyone.login('dina@cafe.test', 'dina1234')).rejects.toEqual(code('INVALID_CREDENTIALS'));
    expect((await main.listEmployeeLinks()).find((l) => l.id === 'l-dina')).toMatchObject({ status: 'rejected', label: 'Dina, barista' });
    await expect(anyone.join(form({ email: 'dina@cafe.test' }))).resolves.toBeUndefined();
  });

  it('keeps the link after a taken email, and cancels it at the tenth', async () => {
    const { anyone } = setup();
    const taken = () => anyone.join(form({ email: 'SAM@cafe.test'.replace('SAM', 'Staff') }));
    await times(9, taken);
    await expect(anyone.checkLink(MOCK_LINKS.join)).resolves.toBeUndefined();
    await expect(taken()).rejects.toEqual(code('EMAIL_TAKEN', 409));
    await expect(anyone.checkLink(MOCK_LINKS.join)).rejects.toEqual(code('LINK_CANCELLED', 410));
  });

  it('ends a link after 72 hours or when cancelled, and limits only invalid ones', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-04T06:00:00Z') });
    const { co, anyone } = setup();
    const made = await co.createEmployeeLink('Ed');
    expect(made.expiresAt).toBe('2027-01-07T06:00:00.000Z');
    const other = await co.createEmployeeLink();
    await co.cancelEmployeeLink(other.id);
    await expect(anyone.checkLink(other.token)).rejects.toEqual(code('LINK_CANCELLED'));
    await expect(co.cancelEmployeeLink('l-dina')).rejects.toEqual(code('ALREADY_DECIDED', 409));
    await times(20, () => anyone.checkLink('guess'));
    await expect(anyone.checkLink('guess')).rejects.toEqual(code('TOO_MANY_ATTEMPTS', 429));
    vi.setSystemTime(Date.parse(made.expiresAt) - 1);
    await expect(anyone.checkLink(made.token)).resolves.toBeUndefined();
    vi.setSystemTime(Date.parse(made.expiresAt));
    await expect(anyone.checkLink(made.token)).rejects.toEqual(code('LINK_EXPIRED', 410));
    expect((await co.listEmployeeLinks()).find((l) => l.id === made.id)).toMatchObject({ status: 'expired' });
    expect(JSON.stringify(await co.listEmployeeLinks())).not.toContain(made.token);
  });
});

describe('mock personal details', () => {
  it('shows them only to owners and the person, and in no other answer', async () => {
    const { main, staff } = setup();
    const details = { phone: '0917 000 1111', address: 'Hidden Road 9', emergencyName: 'Tita', emergencyPhone: null };
    await main.setPersonal('u-staff', details);
    expect(await staff.myPersonal()).toEqual(details);
    await expect(staff.getPersonal('u-staff2')).rejects.toEqual(code('FORBIDDEN'));
    expect(await main.getPersonal('u-staff2')).toEqual({ phone: null, address: null, emergencyName: null, emergencyPhone: null });
    await expect(main.setPersonal('u-staff', { ...details, phone: '12' })).rejects.toMatchObject({ status: 400 });
    expect(JSON.stringify([await main.listStaff(), await staff.me()])).not.toContain('Hidden Road');
  });
});
