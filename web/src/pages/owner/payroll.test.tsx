import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError, type PayrollDay } from '../../api';
import type { ApiRequest } from '../../api/transport';
import { renderAs } from '../../test/renderApp';

const base: PayrollDay = {
  date: '2026-12-02',
  shift: { start: '2026-12-02T14:00:00.000Z', end: '2026-12-02T22:00:00.000Z' },
  entries: [],
  workedMinutes: 450,
  shortMinutes: 60,
  offsetMinutes: 30,
  overtimeMinutes: 0,
  leave: false,
  holiday: null,
  pay: null,
  flags: ['SHORT_UNDECIDED'],
};

const report = (days: Partial<PayrollDay>[], over: { unsyncedWarning?: boolean; pending?: boolean } = {}) => ({
  from: '2026-12-01',
  to: '2026-12-15',
  unsyncedWarning: over.unsyncedWarning ?? false,
  staff: [
    {
      staffId: 'a',
      name: 'Ann',
      days: days.map((d) => ({ ...base, ...d })),
      totals: {
        workedMinutes: 450,
        shortMinutes: 60,
        offsetMinutes: 30,
        overtimeMinutes: 0,
        nightMinutes: 125,
        restDayMinutes: 0,
        regularHolidayMinutes: 0,
        specialHolidayMinutes: 0,
        pay: 123450,
        pending: over.pending ?? true,
      },
    },
  ],
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-20T02:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const isReport = (req: ApiRequest) => req.method === 'GET' && req.path.startsWith('/payroll?');
const open = (answer: unknown, more?: (req: ApiRequest) => unknown) =>
  renderAs('u-owner', '/owner/payroll', (req) => more?.(req) ?? (isReport(req) ? answer : undefined));
const ann = async () => within(await screen.findByRole('region', { name: 'Ann' }));

describe('owner payroll', () => {
  it('chooses cutoffs by step and by date', async () => {
    const { calls } = open(report([]));
    const user = userEvent.setup();
    await ann();
    expect(calls('GET', '/payroll')[0].path).toBe('/payroll?from=2026-12-16&to=2026-12-31');
    expect(screen.getByText(/has not ended/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next cutoff' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Previous cutoff' }));
    expect(await screen.findByRole('heading', { name: 'Dec 1, 2026 to Dec 15, 2026' })).toBeInTheDocument();
    expect(screen.queryByText(/has not ended/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Any date in the cutoff/), { target: { value: '2026-02-20' } });
    await user.click(screen.getByRole('button', { name: 'Show cutoff' }));
    await waitFor(() => expect(calls('GET', '/payroll').at(-1)!.path).toBe('/payroll?from=2026-02-16&to=2026-02-28'));
  });

  it('shows days in Manila time, pesos, flags, leave and holidays', async () => {
    open(
      report([
        {},
        { date: '2026-12-03', flags: ['NEEDS_CHECKING', 'SHORT_UNDECIDED'] },
        { date: '2026-12-04', flags: [], pay: 65050, holiday: { name: 'Fiesta', type: 'special' }, shift: null },
        { date: '2026-12-05', flags: [], pay: 0, leave: true, workedMinutes: 0 },
      ]),
    );
    const card = await ann();
    expect(card.getByText('Pay so far, not final').parentElement).toHaveTextContent('₱1,234.50');
    expect(card.getByText('2h 5m')).toBeInTheDocument();
    const row = (name: RegExp) => card.getByRole('row', { name });
    expect(row(/^Wed, Dec 2/)).toHaveTextContent(/10:00.*6:00.*Dec 3.*7h 30m.*1h 0m.*0h 30m.*Pending.*Short time not decided/);
    expect(row(/^Thu, Dec 3/)).toHaveTextContent(/Needs checking.*Fix the record first/);
    expect(within(row(/^Thu, Dec 3/)).queryByRole('button')).not.toBeInTheDocument();
    expect(row(/Fri, Dec 4/)).toHaveTextContent(/Special holiday: Fiesta.*Rest day.*₱650.50/);
    expect(row(/Sat, Dec 5/)).toHaveTextContent(/₱0.00.*Approved leave, unpaid/);
  });

  it('never calls a total final when a worked day has no amount', async () => {
    open(report([{ flags: [], pay: null }], { pending: false }));
    const card = await ann();
    expect(card.getByText(/not final/)).toBeInTheDocument();
    expect(card.getByText(/Check the daily rate for Ann/)).toBeInTheDocument();
  });

  it('warns only when punches may be missing', async () => {
    open(report([], { unsyncedWarning: true }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Some punches may be missing/);
  });

  it('deducts a typed amount in centavos, after confirmation, and loads the report again', async () => {
    const { calls } = open(report([{}]), (req) => (req.method === 'POST' ? {} : undefined));
    const user = userEvent.setup();
    const card = await ann();
    const deduct = card.getByRole('button', { name: 'Deduct' });
    expect(deduct).toBeDisabled();
    await user.type(card.getByLabelText(/Amount to deduct/), '1,50');
    expect(deduct).toBeDisabled();
    await user.clear(card.getByLabelText(/Amount to deduct/));
    await user.type(card.getByLabelText(/Amount to deduct/), '75.5');
    await user.click(deduct);
    expect(card.getByText(/Deduct ₱75.50 from the pay of Ann for Wed, Dec 2/)).toBeInTheDocument();
    expect(calls('POST', '/payroll')).toHaveLength(0);
    await user.click(card.getByRole('button', { name: 'Yes, deduct' }));
    expect(await screen.findByRole('status')).toHaveTextContent('₱75.50 deducted');
    expect(calls('POST', '/payroll/short-decisions')[0].body).toEqual({ staffId: 'a', date: '2026-12-02', deduct: 7550 });
    await waitFor(() => expect(calls('GET', '/payroll?')).toHaveLength(2));
  });

  it('pays the full day as 0, and explains a day someone else decided', async () => {
    const { calls } = open(report([{}]), (req) => {
      if (req.method === 'POST') throw new ApiError(409, 'ALREADY_DECIDED', 'x');
    });
    const user = userEvent.setup();
    const card = await ann();
    await user.click(card.getByRole('button', { name: 'Pay full day' }));
    await user.click(card.getByRole('button', { name: 'Yes, pay full day' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/This day was already decided/);
    expect(calls('POST', '/payroll/short-decisions')[0].body).toMatchObject({ deduct: 0 });
    await waitFor(() => expect(calls('GET', '/payroll?')).toHaveLength(2));
  });

  const restDay: Partial<PayrollDay> = {
    date: '2026-12-06',
    shift: null,
    workedMinutes: 180,
    shortMinutes: 0,
    offsetMinutes: 0,
    flags: ['REST_DAY_UNDECIDED'],
  };

  it('pays a typed amount for a short rest day, after confirmation, and loads the report again', async () => {
    const { calls } = open(report([restDay]), (req) => (req.method === 'POST' ? {} : undefined));
    const user = userEvent.setup();
    const card = await ann();
    expect(card.getByRole('row', { name: /Sun, Dec 6/ })).toHaveTextContent(
      /Pending.*Rest day pay not decided.*Worked 3h 0m on a rest day/,
    );
    const set = card.getByRole('button', { name: 'Set pay' });
    expect(set).toBeDisabled();
    await user.type(card.getByLabelText(/Amount to pay/), '1,50');
    expect(set).toBeDisabled();
    expect(card.getByRole('alert')).toHaveTextContent(/Enter an amount/);
    await user.clear(card.getByLabelText(/Amount to pay/));
    await user.type(card.getByLabelText(/Amount to pay/), '250.5');
    await user.click(set);
    expect(card.getByText(/Pay Ann ₱250.50 for work on Sun, Dec 6/)).toBeInTheDocument();
    expect(calls('POST', '/payroll')).toHaveLength(0);
    await user.click(card.getByRole('button', { name: 'Yes, set pay' }));
    expect(await screen.findByRole('status')).toHaveTextContent('₱250.50 for rest day work');
    expect(calls('POST', '/payroll/rest-day-decisions')[0].body).toEqual({ staffId: 'a', date: '2026-12-06', pay: 25050 });
    await waitFor(() => expect(calls('GET', '/payroll?')).toHaveLength(2));
  });

  it('accepts 0 when changing a chosen rest day amount, and explains a refusal', async () => {
    const { calls } = open(report([{ ...restDay, flags: [], pay: 25050 }]), (req) => {
      if (req.method === 'POST') throw new ApiError(400, 'VALIDATION_ERROR', 'x');
    });
    const user = userEvent.setup();
    const card = await ann();
    await user.click(card.getByText('Change the rest day amount'));
    await user.type(card.getByLabelText(/Amount to pay/), '0');
    await user.click(card.getByRole('button', { name: 'Change pay' }));
    await user.click(card.getByRole('button', { name: 'Yes, change pay' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/nothing was changed/);
    expect(calls('POST', '/payroll/rest-day-decisions')[0].body).toMatchObject({ pay: 0 });
  });

  it('offers no rest day amount when the record needs checking or the pay is automatic', async () => {
    open(
      report([
        { ...restDay, flags: ['NEEDS_CHECKING', 'REST_DAY_UNDECIDED'] },
        { ...restDay, date: '2026-12-07', workedMinutes: 240, flags: [], pay: 30000 },
      ]),
    );
    const card = await ann();
    expect(card.getByText(/Fix the record first, then decide the rest day pay/)).toBeInTheDocument();
    expect(card.queryByLabelText(/Amount to pay/)).not.toBeInTheDocument();
  });

  it('downloads the CSV with the login token', async () => {
    const file = new Blob(['x'], { type: 'text/csv' });
    const create = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('payroll-hours-2026-12-16-to-2026-12-31.csv');
    });
    const { calls } = open(report([]), (req) => (req.path.startsWith('/payroll/export') ? file : undefined));
    await ann();
    await userEvent.setup().click(screen.getByRole('button', { name: /Download hours/ }));
    await waitFor(() => expect(click).toHaveBeenCalledOnce());
    expect(create).toHaveBeenCalledWith(file);
    expect(calls('GET', '/payroll/export')[0]).toMatchObject({
      path: '/payroll/export?from=2026-12-16&to=2026-12-31',
      token: 'mock-token-u-owner',
      blob: true,
    });
  });
});

describe('owner pay settings', () => {
  const page = (override?: (req: ApiRequest) => unknown) => renderAs('u-owner', '/owner/pay-settings', override);

  it('shows pesos, sends centavos, and sends only the contract fields', async () => {
    const { calls } = page();
    const user = userEvent.setup();
    const form = within(await screen.findByRole('form', { name: 'Pay rules' }));
    const overtime = form.getByLabelText(/Overtime pay/);
    expect(overtime).toHaveValue('50');
    await user.clear(overtime);
    await user.type(overtime, '62.25');
    await user.click(form.getByRole('button', { name: 'Save pay rules' }));
    expect(calls('PUT', '/pay-settings')).toHaveLength(0);
    await user.click(form.getByRole('button', { name: 'Yes, save' }));
    expect(await form.findByRole('status')).toHaveTextContent('Pay rules saved');
    expect(calls('PUT', '/pay-settings')[0].body).toEqual({
      cutoffDay: 15,
      overtimeMinimum: 60,
      roundingStep: 30,
      nightStart: '22:00',
      nightEnd: '05:00',
      overtimePay: 6225,
      nightPayPerHour: 0,
      restDayPercent: 0,
      regularHolidayWorkedPercent: 0,
      regularHolidayOffPercent: 0,
      specialHolidayWorkedPercent: 0,
    });
    expect(overtime).toHaveValue('62.25');
  });

  it.each([
    [/Last day of the first cutoff/, '28', /1 to 27/],
    [/Round short time/, '0', /1 or more/],
    [/Work on a rest day/, '12.5', /whole number/],
  ])('refuses a bad value in %s', async (label, value, problem) => {
    const { calls } = page();
    const user = userEvent.setup();
    const form = within(await screen.findByRole('form', { name: 'Pay rules' }));
    fireEvent.change(form.getByLabelText(label), { target: { value } });
    await user.click(form.getByRole('button', { name: 'Save pay rules' }));
    await user.click(form.getByRole('button', { name: 'Yes, save' }));
    expect(form.getByRole('alert')).toHaveTextContent(problem);
    expect(calls('PUT', '/pay-settings')).toHaveLength(0);
  });

  it('adds a daily rate, warning about a past date, and keeps the old one', async () => {
    const { calls } = page();
    const user = userEvent.setup();
    const card = within(await screen.findByRole('region', { name: 'Daily rates' }));
    await user.selectOptions(await card.findByLabelText('Staff member'), await card.findByRole('option', { name: 'Sam Staff' }));
    await card.findByText('₱600.00');
    await user.type(card.getByLabelText(/New daily rate \(/), '650.50');
    fireEvent.change(card.getByLabelText(/Starts on/), { target: { value: '2026-12-10' } });
    await user.click(card.getByRole('button', { name: 'Save rate' }));
    expect(card.getByText(/Pay Sam Staff ₱650.50 a day from Dec 10, 2026\?.*in the past/)).toBeInTheDocument();
    await user.click(card.getByRole('button', { name: 'Yes, save rate' }));
    expect(await card.findByRole('cell', { name: '₱650.50' })).toBeInTheDocument();
    expect(card.getByRole('cell', { name: '₱600.00' })).toBeInTheDocument();
    expect(calls('PUT', '/staff/u-staff/rate')[0].body).toEqual({ dailyRate: 65050, effectiveFrom: '2026-12-10' });
  });

  it('adds a holiday in another year, refuses a second on that date, and deletes it', async () => {
    const { calls } = page();
    const user = userEvent.setup();
    const card = within(await screen.findByRole('region', { name: 'Holidays' }));
    expect(await card.findByText('Christmas Day')).toBeInTheDocument();
    const add = async (name: string) => {
      fireEvent.change(card.getByLabelText('Date (Manila)'), { target: { value: '2027-01-01' } });
      await user.clear(card.getByLabelText('Holiday name'));
      await user.type(card.getByLabelText('Holiday name'), name);
      await user.click(card.getByRole('button', { name: 'Add holiday' }));
    };
    await add('New Year');
    expect(await card.findByRole('table', { name: 'Holidays in 2027' })).toHaveTextContent('New Year');
    await add('Again');
    expect(await card.findByRole('alert')).toHaveTextContent(/New Year is already on/);
    expect(calls('POST', '/holidays')).toHaveLength(1);

    await user.click(card.getByRole('button', { name: 'Delete New Year' }));
    await user.click(card.getByRole('button', { name: 'Yes, delete' }));
    expect(await card.findByText('No holidays for 2027.')).toBeInTheDocument();
  });
});
