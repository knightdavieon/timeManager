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
    await api.decideCorrection(first.id, 'approve');
    const [row] = await api.timesheet({ staffId: first.staffId });
    expect(row.entries.find((e) => e.clockIn === first.clockIn)).toMatchObject({
      clockOut: first.clockOut,
      autoClosed: false,
    });
    expect((await api.listCorrections())[0]).toMatchObject({
      status: 'approved',
      originalClockOut: first.originalClockOut,
    });
    await expect(api.decideCorrection(first.id, 'reject')).rejects.toMatchObject({ code: 'ALREADY_DECIDED' });
  });

  it('changes nothing on a conflict', async () => {
    const api = setup();
    const bea = (await api.listCorrections()).find((c) => c.staffName === 'Bea Barista')!;
    const before = await api.timesheet();
    await expect(api.decideCorrection(bea.id, 'approve')).rejects.toMatchObject({ status: 409, code: 'PUNCH_CONFLICT' });
    expect(await api.timesheet()).toEqual(before);
  });
});
