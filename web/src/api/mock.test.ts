import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApi } from './client';
import { createMockTransport, MOCK_CREDENTIALS } from './mock';

function setup() {
  let token: string | null = null;
  const api = createApi(createMockTransport({ delayMs: 0 }), () => token);
  return { api, setToken: (t: string) => (token = t) };
}

describe('mock transport', () => {
  it('logs in an owner and returns the contract login shape', async () => {
    const { api } = setup();
    const res = await api.login(MOCK_CREDENTIALS.owner.email, MOCK_CREDENTIALS.owner.password);
    expect(Object.keys(res.user).sort()).toEqual(['id', 'name', 'role']);
    expect(res.user.role).toBe('owner');
    expect(typeof res.token).toBe('string');
  });

  it('rejects a wrong password with 401', async () => {
    const { api } = setup();
    await expect(api.login(MOCK_CREDENTIALS.owner.email, 'nope')).rejects.toMatchObject({ status: 401 });
  });

  it('rejects inactive users with ACCOUNT_DISABLED', async () => {
    const { api } = setup();
    await expect(
      api.login(MOCK_CREDENTIALS.inactive.email, MOCK_CREDENTIALS.inactive.password),
    ).rejects.toMatchObject({ status: 401, code: 'ACCOUNT_DISABLED' });
  });

  it('never returns passwords from /me or /staff', async () => {
    const { api, setToken } = setup();
    const { token } = await api.login(MOCK_CREDENTIALS.owner.email, MOCK_CREDENTIALS.owner.password);
    setToken(token);
    const me = await api.me();
    expect(Object.keys(me).sort()).toEqual(['active', 'email', 'id', 'name', 'role']);
    for (const u of await api.listStaff()) expect(u).not.toHaveProperty('password');
  });

  it('blocks staff from owner-only endpoints', async () => {
    const { api, setToken } = setup();
    const { token } = await api.login(MOCK_CREDENTIALS.staff.email, MOCK_CREDENTIALS.staff.password);
    setToken(token);
    await expect(api.listStaff()).rejects.toMatchObject({ status: 403 });
  });

  it('requires a token for /me', async () => {
    const { api } = setup();
    await expect(api.me()).rejects.toMatchObject({ status: 401 });
  });

  it('ends staff sessions when the owner resets the password', async () => {
    const { api, setToken } = setup();
    const { email, password } = MOCK_CREDENTIALS.staff;
    const old = (await api.login(email, password)).token;
    setToken((await api.login(MOCK_CREDENTIALS.owner.email, MOCK_CREDENTIALS.owner.password)).token);
    await api.resetStaffPassword('u-staff', 'brand-new-pass');
    setToken(old);
    await expect(api.me()).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    setToken((await api.login(email, 'brand-new-pass')).token);
    await expect(api.me()).resolves.toMatchObject({ email });
  });
});

describe('mock login limits', () => {
  afterEach(() => vi.useRealTimers());

  const { email, password } = MOCK_CREDENTIALS.owner;
  const blocked = { status: 429, code: 'TOO_MANY_ATTEMPTS' };
  const wrong = { status: 401, code: 'INVALID_CREDENTIALS' };

  function start() {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T00:00:00Z') });
    const { api } = setup();
    const failFive = async (address: string = email) => {
      for (let i = 0; i < 5; i++) await expect(api.login(address, 'nope')).rejects.toMatchObject(wrong);
    };
    const wait = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000);
    return { api, failFive, wait };
  }

  it('refuses even the right password after 5 wrong ones, for 15 minutes', async () => {
    const { api, failFive, wait } = start();
    await failFive();
    await expect(api.login(email.toUpperCase(), password)).rejects.toMatchObject(blocked);
    await expect(api.login(MOCK_CREDENTIALS.staff.email, MOCK_CREDENTIALS.staff.password)).resolves.toBeDefined();
    wait(15);
    await expect(api.login(email, password)).resolves.toBeDefined();
  });

  it('refuses after 20 wrong passwords in an hour', async () => {
    const { api, failFive, wait } = start();
    for (let i = 0; i < 4; i++) {
      if (i) wait(15);
      await failFive();
    }
    wait(14);
    await expect(api.login(email, password)).rejects.toMatchObject(blocked);
    wait(1);
    await expect(api.login(email, password)).resolves.toBeDefined();
  });

  it('treats unknown emails the same way', async () => {
    const { api, failFive } = start();
    await failFive('nobody@cafe.test');
    await expect(api.login('nobody@cafe.test', 'nope')).rejects.toMatchObject(blocked);
  });
});
