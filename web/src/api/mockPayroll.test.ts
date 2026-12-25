import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '../time';
import { createApi } from './client';
import { createMockTransport } from './mock';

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
