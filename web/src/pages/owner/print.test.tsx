import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '../../api';
import type { ApiRequest } from '../../api/transport';
import { renderAs } from '../../test/renderApp';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-20T02:00:00Z') });
  window.print = vi.fn();
});
afterEach(() => {
  vi.useRealTimers();
});

const entry = {
  id: '1',
  userId: 'a',
  clockIn: '2026-12-02T00:20:00Z',
  clockOut: '2026-12-02T08:00:00Z',
  deviceId: 'd',
  autoClosed: false,
  clockInReceivedAt: null,
  clockOutReceivedAt: null,
  flags: ['CLOCK_WRONG'],
  lateMinutes: 20,
};
const openEntry = { ...entry, id: '2', clockIn: '2026-12-03T00:00:00Z', clockOut: null, flags: [], lateMinutes: null };
const day = {
  date: '2026-12-02',
  shift: { start: '2026-12-02T00:00:00Z', end: '2026-12-02T08:00:00Z' },
  entries: [entry],
  workedMinutes: 460,
  shortMinutes: 30,
  offsetMinutes: 30,
  overtimeMinutes: 60,
  leave: false,
  holiday: null,
  pay: 65050,
  flags: [] as string[],
};
const report = (days: object[], over: object = {}) => ({
  from: '2026-12-01',
  to: '2026-12-15',
  unsyncedWarning: false,
  staff: [
    { staffId: 'a', name: 'Ann', days: days.map((d) => ({ ...day, ...d })), totals: { pay: 0, pending: false } },
    { staffId: 'b', name: 'Ben', days: [], totals: { pay: 0, pending: false } },
  ],
  ...over,
});

/** Everything settled, unless `more` says otherwise. */
function open(more: (req: ApiRequest) => unknown = () => undefined) {
  return renderAs('u-owner', '/owner/timesheet/print', (req) => {
    const answer = more(req);
    if (answer !== undefined) return answer;
    if (req.path === '/corrections' || req.path === '/punch-issues') return [];
    if (req.path.startsWith('/timesheet')) {
      return [
        { staffId: 'a', name: 'Ann', entries: [entry], totalMinutes: 460 },
        { staffId: 'b', name: 'Ben', entries: [], totalMinutes: 0 },
      ];
    }
    if (req.path.startsWith('/payroll?')) return report([{}]);
  });
}

async function previousCutoff(view: 'Staff view' | 'Full details') {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('radio', { name: new RegExp(view) }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Previous cutoff' })).toBeEnabled());
  await user.click(screen.getByRole('button', { name: 'Previous cutoff' }));
  await waitFor(() => expect(screen.getByLabelText('From (Manila date)')).toHaveValue('2026-12-01'));
  await screen.findByText(/Dec 1, 2026 to Dec 15, 2026/);
  return user;
}
const paper = (name = 'Ann') => screen.getByRole('region', { name });

describe('print timesheets, staff view', () => {
  it('is the first choice, and has times and hours but no money anywhere', async () => {
    const { calls } = open();
    expect(await screen.findByRole('radio', { name: /Staff view/ })).toBeChecked();
    const user = await previousCutoff('Staff view');
    expect(paper()).toHaveTextContent(/8:20.*4:00.*7h 40m.*Total hours: 7h 40m/);
    expect(paper().textContent).not.toMatch(/₱|PHP|\bpay|salary|rate\b|deduct|offset|overtime|650/i);
    expect(paper()).not.toHaveTextContent('NOT FINAL');
    // The amounts are not even loaded.
    expect(calls('GET', '/payroll')).toHaveLength(0);
    expect(calls('GET', '/staff/')).toHaveLength(0);

    expect(screen.queryByRole('region', { name: 'Ben' })).not.toBeInTheDocument();
    expect(screen.getByText(/not printed: Ben/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Print or save as PDF' }));
    expect(window.print).toHaveBeenCalledOnce();
  });

  it('drops the amounts when switching back from full details', async () => {
    open();
    const user = await previousCutoff('Full details');
    expect(paper()).toHaveTextContent('₱650.50');
    await user.click(screen.getByRole('radio', { name: /Staff view/ }));
    await screen.findByText('Total hours: 7h 40m');
    expect(document.body.textContent).not.toContain('₱');
  });

  it('marks everything that is not final', async () => {
    open((req) => {
      if (req.path.startsWith('/timesheet')) {
        return [{ staffId: 'a', name: 'Ann', entries: [{ ...entry, autoClosed: true }, openEntry], totalMinutes: 460 }];
      }
      if (req.path === '/punch-issues') return [{ staffId: 'a', status: 'open', punchedAt: '2026-12-04T00:00:00Z' }];
      if (req.path === '/corrections') return [{ staffId: 'a', status: 'open', date: '2026-12-05' }];
      if (req.path === '/devices') return [{ id: 'd', name: 'T', revoked: false, pendingCount: 0, lastSyncAt: '2026-12-10T00:00:00Z' }];
    });
    await previousCutoff('Staff view');
    expect(paper()).toHaveTextContent('NOT FINAL');
    const reasons = within(paper()).getAllByRole('listitem').map((li) => li.textContent);
    expect(reasons).toEqual([
      '1 record without a clock-out, not counted in the total.',
      '1 record closed automatically. The finish time must be checked.',
      '1 punch waiting for a check, not counted.',
      '1 correction request not decided yet.',
      'Some punches may still be on a tablet.',
    ]);
    expect(within(paper()).getByText('Closed automatically, not final')).toBeInTheDocument();
    expect(within(paper()).getByText('Not clocked out yet')).toBeInTheDocument();
    expect(paper()).toHaveTextContent('Total hours so far, not final: 7h 40m');
  });
});

describe('print timesheets, full details', () => {
  it('has times, flags, short, offset, overtime and pay', async () => {
    const { calls } = open();
    await previousCutoff('Full details');
    const row = within(paper()).getByRole('row', { name: /Wed, Dec 2/ });
    expect(row).toHaveTextContent(/Late by 20 minutes. Tablet clock was wrong.*7h 40m0h 30m0h 30m1h 0m₱650.50/);
    expect(paper()).toHaveTextContent('Total pay: ₱650.50');
    expect(paper()).not.toHaveTextContent(/not final/i);
    expect(calls('GET', '/payroll').at(-1)!.path).toBe('/payroll?from=2026-12-01&to=2026-12-15');
  });

  it('marks pending days and totals', async () => {
    open((req) =>
      req.path.startsWith('/payroll?')
        ? report(
            [
              {},
              { date: '2026-12-03', pay: null, flags: ['NEEDS_CHECKING'], entries: [openEntry] },
              { date: '2026-12-04', pay: null, flags: ['SHORT_UNDECIDED'] },
              { date: '2026-12-05', pay: null },
            ],
            { unsyncedWarning: true },
          )
        : undefined,
    );
    await previousCutoff('Full details');
    const row = (name: RegExp) => within(paper()).getByRole('row', { name });
    expect(row(/Dec 3/)).toHaveTextContent(/not clocked out yet.*Not final.*Pending: needs checking/);
    expect(row(/Dec 4/)).toHaveTextContent(/Pending: short time not decided/);
    expect(row(/Dec 5/)).toHaveTextContent(/Not final: no daily rate/);
    const reasons = within(paper()).getAllByRole('listitem').map((li) => li.textContent);
    expect(reasons).toEqual([
      '2 days still need a check or a decision.',
      '1 worked day has no pay amount. Check the daily rates.',
      'Some punches may still be on a tablet.',
    ]);
    expect(paper()).toHaveTextContent('Pay so far, not final: ₱650.50');
  });

  it('loads every cutoff the dates touch, and only keeps the chosen days', async () => {
    const { calls } = open((req) => {
      if (!req.path.startsWith('/payroll?')) return undefined;
      return req.path.includes('from=2026-12-16')
        ? report([{ date: '2026-12-17' }, { date: '2026-12-19' }], { from: '2026-12-16', to: '2026-12-31' })
        : report([{ date: '2026-12-02' }, { date: '2026-12-14' }]);
    });
    await previousCutoff('Full details');
    fireEvent.change(screen.getByLabelText('From (Manila date)'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('To (Manila date, included)'), { target: { value: '2026-12-18' } });
    await screen.findByText(/Dec 10, 2026 to Dec 18, 2026/);
    const rows = within(paper()).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.firstChild!.textContent)).toEqual(['Mon, Dec 14', 'Thu, Dec 17']);
    expect(paper()).toHaveTextContent('Pay so far, not final: ₱1,301.00');
    expect(paper()).toHaveTextContent('Wed, Dec 16 to Thu, Dec 31: The cutoff has not ended.');
    expect(calls('GET', '/payroll').at(-1)!.path).toContain('from=2026-12-16');
  });

  it('prints nothing after an error or for too many days', async () => {
    const { calls } = open((req) => {
      if (req.path.startsWith('/timesheet')) throw new ApiError(0, 'NETWORK_ERROR', 'x');
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(/Cannot reach the server/);
    expect(screen.getByRole('button', { name: 'Print or save as PDF' })).toBeDisabled();
    const before = calls('GET', '/timesheet').length;
    fireEvent.change(screen.getByLabelText('From (Manila date)'), { target: { value: '0202-12-01' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose at most 92 days.');
    expect(screen.queryByRole('button', { name: 'Print or save as PDF' })).not.toBeInTheDocument();
    expect(calls('GET', '/timesheet')).toHaveLength(before);
  });
});
