import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '../time';
import { createApi } from './client';
import { createMockTransport } from './mock';
import { newEntry } from './mockOffline';
import { createMockPayroll } from './mockPayroll';
import type { Payroll, PayrollDay } from './types';

const setup = (userId = 'u-owner') => createApi(createMockTransport({ delayMs: 0 }), () => `mock-token-${userId}`);
const last = { from: '2026-12-01', to: '2026-12-15' };
const day = (n: number) => addDays(last.from, n);

// The sample days move with today's date.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-20T02:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('mock payroll', () => {
  it('reports the sample cutoff: pending days, offset and overtime pay', async () => {
    const { staff, unsyncedWarning } = await setup().payroll(last.from, last.to);
    expect(unsyncedWarning).toBe(false);
    const [sam, bea] = staff;
    expect(sam.days.slice(0, 3)).toMatchObject([
      { workedMinutes: 480, shortMinutes: 0, pay: 60000, flags: [] },
      { shortMinutes: 30, offsetMinutes: 0, pay: null, flags: ['SHORT_UNDECIDED'] },
      { pay: null, flags: ['NEEDS_CHECKING'] },
    ]);
    expect(sam.days[3]).toMatchObject({ shift: null, workedMinutes: 180, pay: null, flags: ['REST_DAY_UNDECIDED'] });
    expect(sam.totals).toMatchObject({ pay: 60000, pending: true });
    expect(bea.days.slice(0, 2)).toMatchObject([
      { shortMinutes: 60, offsetMinutes: 60, pay: 65050 },
      { overtimeMinutes: 120, pay: 65050 + 5000 },
    ]);
    expect(bea.totals.pending).toBe(false);
  });

  it('settles short time once', async () => {
    const api = setup();
    const decision = { staffId: 'u-staff', date: day(1), deduct: 2500 };
    await api.decideShortTime(decision);
    const [sam] = (await api.payroll(last.from, last.to)).staff;
    expect(sam.days[1]).toMatchObject({ pay: 57500, flags: [] });
    await expect(api.decideShortTime(decision)).rejects.toMatchObject({ status: 409, code: 'ALREADY_DECIDED' });
  });

  describe('rest day pay', () => {
    const date = day(3);
    /** One rest day of so many minutes from 20:00 Manila, at a daily rate of 600 pesos. */
    function restDay(minutes: number) {
      const start = `${date}T12:00:00.000Z`;
      const entry = newEntry('e', 'u-staff', start, new Date(Date.parse(start) + minutes * 60_000).toISOString());
      const mock = createMockPayroll({
        staff: () => [{ id: 'u-staff', name: 'Sam' }],
        shifts: () => [],
        entries: [entry],
        issues: [],
        devices: [],
        leave: () => [],
      });
      const send = (method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown) =>
        mock.handle(method, path, new URLSearchParams(last), body);
      return {
        entry,
        read: (): PayrollDay => (send('GET', '/payroll') as Payroll).staff[0].days[0],
        decide: (pay: number, staffId = 'u-staff') =>
          send('POST', '/payroll/rest-day-decisions', { staffId, date, pay }),
        settings: (body: object) => send('PUT', '/pay-settings', body),
      };
    }

    it.each([
      [1, null],
      [239, null],
      [240, 30000],
      [479, 30000],
      [480, 60000],
    ])('%i minutes pay %s', (minutes, pay) => {
      expect(restDay(minutes).read()).toMatchObject({
        workedMinutes: minutes,
        overtimeMinutes: 0,
        pay,
        flags: pay === null ? ['REST_DAY_UNDECIDED'] : [],
      });
    });

    it('applies the percent to the half amount, then adds night pay', () => {
      const { read, settings } = restDay(240);
      settings({ restDayPercent: 30, nightPayPerHour: 1000 });
      expect(read().pay).toBe(39000 + 2000);
    });

    it('takes an amount up to the full rate plus percents, replaces it, and adds night pay', () => {
      const { read, decide, settings } = restDay(180);
      settings({ restDayPercent: 30, nightPayPerHour: 1000 });
      expect(() => decide(78001)).toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
      decide(78000);
      expect(read()).toMatchObject({ pay: 79000, flags: [] });
      decide(0);
      expect(read()).toMatchObject({ pay: 1000, flags: [] });
    });

    it('asks again when the worked minutes change', () => {
      const { entry, read, decide } = restDay(180);
      decide(20000);
      entry.clockOut = `${date}T14:00:00.000Z`;
      expect(read()).toMatchObject({ pay: null, flags: ['REST_DAY_UNDECIDED'] });
    });

    it('refuses a day that is paid automatically, and unknown staff', () => {
      expect(() => restDay(240).decide(100)).toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
      expect(() => restDay(180).decide(100, 'nobody')).toThrow(expect.objectContaining({ status: 404 }));
    });
  });

  it('refuses dates that are not one cutoff, and staff', async () => {
    await expect(setup().payroll(last.from, addDays(last.to, 1))).rejects.toMatchObject({ code: 'OUTSIDE_CUTOFF' });
    await expect(setup('u-staff').payroll(last.from, last.to)).rejects.toMatchObject({ status: 403 });
    await expect(setup('u-staff').listRates('u-staff')).rejects.toMatchObject({ status: 403 });
  });

  it('exports hours without money', async () => {
    const file = await setup().exportPayroll(last.from, last.to);
    expect(file).toBeInstanceOf(Blob);
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(file);
    });
    expect(text).toContain('"Bea Barista"');
    expect(text).not.toMatch(/pay|650|₱/i);
  });

  it('uses the rate and cutoff day in force', async () => {
    const api = setup();
    await api.setRate('u-staff2', { dailyRate: 70000, effectiveFrom: day(1) });
    const [, bea] = (await api.payroll(last.from, last.to)).staff;
    expect(bea.days.slice(0, 2).map((d) => d.pay)).toEqual([65050, 75000]);
    await api.savePaySettings({ ...(await api.getPaySettings()), cutoffDay: 10 });
    await expect(api.payroll(last.from, last.to)).rejects.toMatchObject({ code: 'OUTSIDE_CUTOFF' });
  });
});
