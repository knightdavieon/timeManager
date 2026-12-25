import { describe, expect, it } from 'vitest';
import { addDays, manilaDay, manilaToUtc } from '../time';
import { createApi } from './client';
import { createMockTransport, MOCK_KIOSK } from './mock';

const setup = () =>
  createApi(createMockTransport({ delayMs: 0 }), () => 'mock-token-u-owner', () => MOCK_KIOSK.deviceToken);

describe('mock requests', () => {
  it('files a correction only in the current cutoff, without keeping the PIN', async () => {
    const api = setup();
    const today = manilaDay(new Date());
    const on = (date: string) => ({
      date,
      clockIn: manilaToUtc(date, '01:00'),
      clockOut: manilaToUtc(date, '02:00'),
      reason: 'x',
    });
    const { id } = await api.requestCorrection('u-staff', '1234', on(today));
    const filed = (await api.listCorrections()).find((c) => c.id === id);
    expect(filed).toMatchObject({ staffName: 'Sam Staff', status: 'open', date: today });
    expect(filed).not.toHaveProperty('pin');
    await expect(api.requestCorrection('u-staff', '1234', on(addDays(today, -20)))).rejects.toMatchObject({
      code: 'OUTSIDE_CUTOFF',
    });
  });

  it('applies an approved correction, keeps the original, and refuses a second decision', async () => {
    const api = setup();
    const first = (await api.listCorrections())[0];
    const [old] = first.dayEntries;
    await api.approveCorrection(first.id, [old.id]);
    const [row] = await api.timesheet({ staffId: first.staffId });
    expect(row.entries.map((e) => e.id)).not.toContain(old.id);
    expect(row.entries.find((e) => e.clockIn === first.clockIn)).toMatchObject({
      clockOut: first.clockOut,
      autoClosed: false,
    });
    expect((await api.listCorrections())[0]).toMatchObject({
      status: 'approved',
      originalClockIn: old.clockIn,
      originalClockOut: old.clockOut,
      replacedEntries: [{ clockIn: old.clockIn, clockOut: old.clockOut }],
    });
    await expect(api.rejectCorrection(first.id)).rejects.toMatchObject({ code: 'ALREADY_DECIDED' });
  });

  it('changes nothing on a conflict', async () => {
    const api = setup();
    const bea = (await api.listCorrections()).find((c) => c.staffName === 'Bea Barista')!;
    const before = structuredClone(await api.timesheet());
    await expect(api.approveCorrection(bea.id, [])).rejects.toMatchObject({ status: 409, code: 'PUNCH_CONFLICT' });
    await expect(api.approveCorrection(bea.id, ['e-sam-1'])).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(await api.timesheet()).toEqual(before);
  });

  it('adds a new record when nothing is replaced', async () => {
    const api = setup();
    const added = (await api.listCorrections())[1];
    expect(added.dayEntries).toEqual([]);
    const [before] = structuredClone(await api.timesheet({ staffId: added.staffId }));
    await api.approveCorrection(added.id, []);
    const [after] = await api.timesheet({ staffId: added.staffId });
    expect(after.entries).toHaveLength(before.entries.length + 1);
    expect((await api.listCorrections())[1]).toMatchObject({ originalClockIn: null, replacedEntries: [] });
  });
});
