import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError, type Device, type TimeEntry } from '../../api';
import type { ApiRequest } from '../../api/transport';
import { renderAs } from '../../test/renderApp';

/** 10:00 on Wednesday, Dec 23 in Manila. */
const NOW = new Date('2026-12-23T02:00:00Z');

const entry = (id: string, userId: string, clockIn: string, clockOut: string | null, over: Partial<TimeEntry> = {}) => ({
  id,
  userId,
  clockIn,
  clockOut,
  deviceId: 'd',
  autoClosed: false,
  clockInReceivedAt: clockIn,
  clockOutReceivedAt: clockOut,
  flags: [],
  lateMinutes: null,
  ...over,
});
const row = (staffId: string, name: string, entries: unknown[], totalMinutes = 0) => ({ staffId, name, entries, totalMinutes });
const person = (id: string, name: string) => ({ id, name, email: `${id}@x`, role: 'staff', active: true });
const shift = (id: string, staffId: string, start: string, end: string) => ({ id, staffId, start, end, note: null });
const device = (over: Partial<Device>): Device => ({
  id: 'd',
  name: 'Counter',
  createdAt: '2026-12-01T00:00:00Z',
  lastSeenAt: NOW.toISOString(),
  revoked: false,
  lastSyncAt: NOW.toISOString(),
  pendingCount: 0,
  ...over,
});
const totals = (over: object) => ({
  workedMinutes: 600,
  shortMinutes: 0,
  offsetMinutes: 0,
  overtimeMinutes: 90,
  nightMinutes: 0,
  restDayMinutes: 0,
  regularHolidayMinutes: 0,
  specialHolidayMinutes: 0,
  pay: 65050,
  pending: true,
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

const open = (override: (req: ApiRequest) => unknown) => renderAs('u-owner', '/owner/dashboard', override);
const widget = async (name: string) => within(await screen.findByRole('region', { name }));

describe('owner dashboard', () => {
  it('shows who is in, late or missing, for the Manila day', async () => {
    const { calls } = open((req) => {
      if (req.path.startsWith('/timesheet')) {
        return [
          row('a', 'Ann', [entry('1', 'a', '2026-12-23T00:30:00Z', null, { lateMinutes: 30 })]),
          // Finished a night shift that started yesterday, and was late for that one.
          row('b', 'Ben', [entry('2', 'b', '2026-12-22T14:30:00Z', '2026-12-22T22:00:00Z', { lateMinutes: 30 })]),
        ];
      }
      if (req.path === '/staff') return ['Ann', 'Ben', 'Cat', 'Dan', 'Eve'].map((n) => person(n[0].toLowerCase(), n));
      if (req.path.startsWith('/shifts')) {
        return [
          shift('s1', 'a', '2026-12-23T00:00:00Z', '2026-12-23T08:00:00Z'),
          shift('s2', 'b', '2026-12-23T01:00:00Z', '2026-12-23T09:00:00Z'),
          shift('s3', 'c', '2026-12-23T04:00:00Z', '2026-12-23T12:00:00Z'),
          shift('s4', 'd', '2026-12-23T01:00:00Z', '2026-12-23T09:00:00Z'),
          shift('s5', 'e', '2026-12-22T22:00:00Z', '2026-12-23T01:30:00Z'),
        ];
      }
      if (req.path === '/leave') {
        return [{ id: 'l', staffId: 'd', staffName: 'Dan', status: 'approved', fromDate: '2026-12-22', toDate: '2026-12-23' }];
      }
    });
    const inNow = await widget('Clocked in now');
    expect(await inNow.findByText('Ann')).toBeInTheDocument();
    expect(inNow.queryByText('Ben')).not.toBeInTheDocument();

    const today = await widget('Late or not in today');
    await today.findByText('Not in yet');
    const items = today.getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toHaveLength(3);
    expect(items[0]).toMatch(/^Eve.*ended with no clock-in/);
    expect(items[1]).toMatch(/^Ben.*9:00/);
    expect(items[2]).toMatch(/^Ann30 minutes late, in at 8:30/);
    expect(today.getByText('1 shift still to start today.')).toBeInTheDocument();
    expect(calls('GET', '/shifts')[0].path).toBe(
      `/shifts?${new URLSearchParams({ from: '2026-12-22T16:00:00.000Z', to: '2026-12-23T16:00:00.000Z' })}`,
    );
  });

  it('counts only open items and links to them', async () => {
    const list = (...statuses: string[]) => statuses.map((status, i) => ({ id: String(i), status }));
    open((req) => {
      if (req.path === '/punch-issues') return list('open', 'open', 'approved');
      if (req.path === '/corrections') return list('rejected');
      if (req.path === '/leave') return list('open');
    });
    const waiting = await widget('Waiting for you');
    expect(await waiting.findByRole('link', { name: 'Punch issues 2' })).toHaveAttribute('href', '/owner/punch-issues');
    expect(await waiting.findByRole('link', { name: 'Corrections 0' })).toHaveAttribute('href', '/owner/requests');
    expect(await waiting.findByRole('link', { name: 'Leave requests 1' })).toHaveAttribute('href', '/owner/requests');
  });

  const payroll = (staff: unknown[]) => (req: ApiRequest) =>
    req.path.startsWith('/payroll?') ? { from: '2026-12-16', to: '2026-12-31', unsyncedWarning: false, staff } : undefined;

  it('adds up this cutoff and says why it is not final', async () => {
    const day = { date: '2026-12-17', shift: null, entries: [], workedMinutes: 60, pay: null, flags: ['REST_DAY_UNDECIDED'] };
    const { calls } = open(
      payroll([
        { staffId: 'a', name: 'Ann', days: [day], totals: totals({}) },
        { staffId: 'b', name: 'Ben', days: [], totals: totals({ pay: 10000 }) },
      ]),
    );
    const card = await widget('This cutoff');
    expect(await card.findByText('₱750.50')).toBeInTheDocument();
    expect(card.getByText('20h 0m')).toBeInTheDocument();
    expect(card.getByText('3h 0m')).toBeInTheDocument();
    expect(card.getByText(/The cutoff has not ended. 1 day still needs a check/)).toHaveTextContent('not final');
    expect(calls('GET', '/payroll')[0].path).toBe('/payroll?from=2026-12-16&to=2026-12-31');
  });

  it('shows no pay amount when one is missing', async () => {
    open(payroll([{ staffId: 'a', name: 'Ann', days: [], totals: totals({ pay: null }) }]));
    const card = await widget('This cutoff');
    expect(await card.findByText('Not known yet')).toBeInTheDocument();
    expect(card.queryByText(/₱/)).not.toBeInTheDocument();
  });

  it('warns about tablets in use that may hold punches', async () => {
    open((req) =>
      req.path === '/devices'
        ? [
            device({ id: '1', name: 'Counter', pendingCount: 2 }),
            device({ id: '2', name: 'Kitchen', lastSyncAt: '2026-12-21T00:00:00Z' }),
            device({ id: '3', name: 'New', lastSyncAt: null, pendingCount: null }),
            device({ id: '4', name: 'Fine' }),
            device({ id: '5', name: 'Old', revoked: true, pendingCount: 9 }),
          ]
        : undefined,
    );
    const tablets = await widget('Tablets');
    expect(await tablets.findByText(/Counter had 2 unsynced punches/)).toBeInTheDocument();
    expect(tablets.getByText(/Kitchen has not synced for more than 24 hours/)).toBeInTheDocument();
    expect(tablets.getByText('New has never synced.')).toBeInTheDocument();
    expect(tablets.getByText('Fine').parentElement).toHaveTextContent(/last synced/);
    expect(tablets.queryByText(/Old/)).not.toBeInTheDocument();
  });

  it('splits the chart at Manila midnight and leaves coming days blank', async () => {
    open((req) =>
      req.path.startsWith('/timesheet')
        ? [
            row(
              'a',
              'Ann',
              [
                // Mon 22:00 to Tue 02:00, then an entry still open.
                entry('1', 'a', '2026-12-21T14:00:00Z', '2026-12-21T18:00:00Z', { autoClosed: true }),
                entry('2', 'a', '2026-12-23T00:00:00Z', null),
              ],
              240,
            ),
          ]
        : undefined,
    );
    const week = await widget('Hours this week');
    const days = (await week.findAllByRole('listitem')).map((li) => li.textContent);
    expect(days).toEqual([
      '2h 0mMonDec 21',
      '2h 0mTueDec 22',
      '0h 0mWedDec 23',
      '—ThuDec 24',
      '—FriDec 25',
      '—SatDec 26',
      '—SunDec 27',
    ]);
    expect(week.getByText(/1 record without a clock-out/)).toBeInTheDocument();
    expect(week.getByText(/1 record closed automatically/)).toBeInTheDocument();
  });

  it('keeps a failure inside its own widget, with no number, and can try again', async () => {
    let broken = true;
    open((req) => {
      if (broken && (req.path === '/corrections' || req.path.startsWith('/payroll'))) throw new ApiError(500, 'X', 'x');
    });
    const waiting = await widget('Waiting for you');
    expect(await waiting.findByRole('alert')).toHaveTextContent(/Something went wrong/);
    expect(await waiting.findByRole('link', { name: /Punch issues/ })).toBeInTheDocument();
    expect(waiting.queryByRole('link', { name: /Corrections/ })).not.toBeInTheDocument();
    const cutoff = await widget('This cutoff');
    expect(await cutoff.findByRole('alert')).toBeInTheDocument();
    expect(cutoff.queryByText(/₱|\dh/)).not.toBeInTheDocument();
    expect(await (await widget('Tablets')).findByText(/last synced/)).toBeInTheDocument();

    broken = false;
    await userEvent.setup().click(waiting.getByRole('button', { name: 'Try again: corrections' }));
    await waitFor(() => expect(waiting.getByRole('link', { name: /Corrections/ })).toBeInTheDocument());
    expect(waiting.queryByRole('alert')).not.toBeInTheDocument();
  });
});
