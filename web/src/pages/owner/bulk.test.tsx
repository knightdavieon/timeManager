import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError, createApi } from '../../api';
import { createMockTransport } from '../../api/mock';
import type { ApiRequest } from '../../api/transport';
import { renderAs } from '../../test/renderApp';
import { addDays, manilaDay, manilaToUtc, weekStart } from '../../time';

const today = manilaDay(new Date());
const monday = weekStart(today);
const nextMonday = addDays(monday, 7);
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const set = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function open(action?: string, override?: (req: ApiRequest) => unknown) {
  const view = renderAs('u-owner', '/owner/bulk-shifts', override);
  const user = userEvent.setup();
  await screen.findByLabelText('Staff member');
  if (action) await user.click(button(action));
  const choose = (name: string) => user.selectOptions(screen.getByLabelText('Staff member'), name);
  return { ...view, user, choose };
}

/** Next week, Monday to Sunday. The demo data has no shifts there. */
function setNextWeek() {
  set(/^First date/, nextMonday);
  set(/^Last date/, addDays(nextMonday, 6));
}

describe('bulk add', () => {
  it('previews first and saves the same request only after confirming', async () => {
    const { calls, user, choose } = await open();
    await choose('Sam Staff');
    setNextWeek();
    await user.click(screen.getByLabelText('Fri'));
    set('Start time', '22:00');
    set('End time', '06:00');
    await user.type(screen.getByLabelText('Note (optional)'), 'Night');
    await user.click(button('Preview'));

    const preview = within(await screen.findByRole('region', { name: 'Preview' }));
    expect(preview.getByRole('status')).toHaveTextContent('4 shifts will be added. Nothing has been saved yet.');
    expect(within(preview.getByRole('table', { name: 'Shifts to be added' })).getAllByRole('row')).toHaveLength(5);
    const body = {
      staffId: 'u-staff',
      fromDate: nextMonday,
      toDate: addDays(nextMonday, 6),
      weekdays: [1, 2, 3, 4],
      startTime: '22:00',
      endTime: '06:00',
      note: 'Night',
    };
    expect(calls('POST', '/shifts').map((c) => c.body)).toEqual([{ ...body, preview: true }]);

    await user.click(button('Yes, add 4 shifts'));
    const result = within(await screen.findByRole('region', { name: 'Result' }));
    expect(result.getByRole('status')).toHaveTextContent('4 shifts added.');
    expect(calls('POST', '/shifts')[1].body).toEqual({ ...body, preview: false });
    expect(screen.queryByRole('button', { name: /^Yes/ })).not.toBeInTheDocument();

    // The same again is all duplicates, so there is nothing to confirm.
    await user.click(button('Preview'));
    const again = within(await screen.findByRole('region', { name: 'Preview' }));
    expect(again.getByRole('status')).toHaveTextContent('0 shifts will be added. 4 shifts skipped.');
    expect(again.getAllByText(/already has a shift at exactly this time/)).toHaveLength(4);
    expect(screen.queryByRole('button', { name: /^Yes/ })).not.toBeInTheDocument();
  });

  it('clears the preview when the form changes', async () => {
    const { user, choose } = await open();
    await choose('Sam Staff');
    setNextWeek();
    await user.click(button('Preview'));
    await screen.findByRole('region', { name: 'Preview' });
    set('End time', '18:00');
    expect(screen.queryByRole('region', { name: 'Preview' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Yes/ })).not.toBeInTheDocument();
  });

  it('checks the form before asking the server', async () => {
    const { calls, user, choose } = await open();
    expect(screen.queryByRole('option', { name: /Ian/ })).not.toBeInTheDocument();
    const expectProblem = async (text: RegExp) => {
      await user.click(button('Preview'));
      expect(screen.getByRole('alert')).toHaveTextContent(text);
    };
    await expectProblem(/choose a staff member/i);
    await choose('Sam Staff');
    set(/^First date/, today);
    set(/^Last date/, addDays(today, 184));
    await expectProblem(/at most 184 days/);
    set(/^Last date/, addDays(today, -1));
    await expectProblem(/must not be after/);
    set(/^Last date/, addDays(today, 183));
    set('End time', '09:00');
    await expectProblem(/must be different/);
    set('End time', '17:00');
    for (const d of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']) await user.click(screen.getByLabelText(d));
    await expectProblem(/at least one weekday/);
    expect(calls('POST', '/shifts')).toHaveLength(0);
  });

  it.each([
    [new ApiError(400, 'VALIDATION_ERROR', 'raw'), /^Nothing was saved\./],
    [new ApiError(0, 'NETWORK_ERROR', 'raw'), /could not confirm whether this was saved/],
  ])('after a failed save, says what is known and needs a new preview', async (error, text) => {
    const { user, choose } = await open(undefined, (req) => {
      if (req.path === '/shifts/bulk' && !(req.body as { preview: boolean }).preview) throw error;
    });
    await choose('Sam Staff');
    setNextWeek();
    await user.click(button('Preview'));
    await user.click(await screen.findByRole('button', { name: /^Yes, add/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByRole('button', { name: /^Yes/ })).not.toBeInTheDocument();
  });
});

describe('copy week', () => {
  it('copies everyone to whole weeks, from any day picked in them', async () => {
    const { calls, user, choose } = await open('Copy a week');
    await choose('Everyone');
    set('Week to copy', addDays(monday, 2));
    set('First week to fill', addDays(nextMonday, 3));
    set('Last week to fill', addDays(nextMonday, 8));
    await user.click(button('Preview'));
    // Five shifts each for two people, over two weeks.
    await user.click(await screen.findByRole('button', { name: 'Yes, add 20 shifts' }));
    expect(await screen.findByText('20 shifts added.')).toBeInTheDocument();
    expect(calls('POST', '/shifts/copy-week')[1].body).toEqual({
      sourceWeekStart: monday,
      targetFromDate: nextMonday,
      targetToDate: addDays(nextMonday, 13),
      preview: false,
    });
  });

  it('copies one person and explains skipped inactive staff', async () => {
    const start = manilaToUtc(nextMonday, '08:00');
    const end = manilaToUtc(nextMonday, '16:00');
    const { calls, user, choose } = await open('Copy a week', (req) =>
      req.path === '/shifts/copy-week'
        ? { preview: true, shifts: [], skipped: [{ staffId: 'u-inactive', start, end, reason: 'STAFF_INACTIVE' }] }
        : undefined,
    );
    await choose('Bea Barista');
    await user.click(button('Preview'));
    const row = await screen.findByRole('row', { name: /Ian Inactive/ });
    expect(row).toHaveTextContent('This staff member is inactive');
    expect(calls('POST', '/shifts/copy-week')[0].body).toMatchObject({ staffId: 'u-staff2' });
  });
});

describe('bulk change and delete', () => {
  // Today's demo shift only exists on weekdays, so work with a known set of shifts.
  const seed = async (user: ReturnType<typeof userEvent.setup>, choose: (name: string) => Promise<void>) => {
    await choose('Sam Staff');
    setNextWeek();
    await user.click(button('Preview'));
    await user.click(await screen.findByRole('button', { name: 'Yes, add 5 shifts' }));
    await screen.findByText('5 shifts added.');
  };

  it.each(['Change times', 'Delete shifts'])('%s says which shifts are affected', async (action) => {
    await open(action);
    expect(screen.getByText(/Only shifts that start today or later/)).toHaveTextContent(
      /includes today’s shifts that have already started/,
    );
    expect(screen.getByRole('option', { name: 'Ian Inactive (inactive)' })).toBeInTheDocument();
  });

  it('changes times after a preview showing the new times', async () => {
    const { calls, user, choose } = await open();
    await seed(user, choose);
    await user.click(button('Change times'));
    await choose('Sam Staff');
    set('New start time', '10:00');
    set('New end time', '18:00');
    await user.click(button('Preview'));
    const table = await screen.findByRole('table', { name: 'Shifts to be changed' });
    expect(within(table).getAllByText(/10:00/)).toHaveLength(5);
    await user.click(button('Yes, change 5 shifts'));
    expect(await screen.findByText('5 shifts changed.')).toBeInTheDocument();
    expect(calls('POST', '/shifts/bulk-update')[1].body).toEqual({
      staffId: 'u-staff',
      fromDate: nextMonday,
      toDate: addDays(nextMonday, 6),
      startTime: '10:00',
      endTime: '18:00',
      preview: false,
    });
  });

  it('deletes only after confirming', async () => {
    const { calls, user, choose } = await open();
    await seed(user, choose);
    await user.click(button('Delete shifts'));
    await choose('Sam Staff');
    await user.click(button('Preview'));
    await screen.findByRole('table', { name: 'Shifts to be deleted' });
    expect(calls('POST', '/shifts/bulk-delete').map((c) => c.body)).toEqual([
      { staffId: 'u-staff', fromDate: nextMonday, toDate: addDays(nextMonday, 6), preview: true },
    ]);
    await user.click(button('Yes, delete 5 shifts'));
    expect(await screen.findByText('5 shifts deleted.')).toBeInTheDocument();
    await user.click(button('Preview'));
    expect(await screen.findByText(/^0 shifts will be deleted/)).toBeInTheDocument();
  });
});

describe('bulk shifts in mock mode', () => {
  const owner = () => createApi(createMockTransport({ delayMs: 0, seedActivity: false }), () => 'mock-token-u-owner');

  it('leaves earlier shifts alone but includes one from today', async () => {
    const api = owner();
    for (const day of [addDays(today, -1), today]) {
      await api.createShift({ staffId: 'u-staff', start: manilaToUtc(day, '00:00'), end: manilaToUtc(day, '01:00') });
    }
    const range = { staffId: 'u-staff', fromDate: addDays(today, -3), toDate: today };
    expect((await api.bulkDeleteShifts(range, true)).shifts).toHaveLength(1);
    expect(await api.listShifts()).toHaveLength(2);
    await api.bulkDeleteShifts(range, false);
    expect((await api.listShifts()).map((s) => manilaDay(s.start))).toEqual([addDays(today, -1)]);
  });

  it('skips a time change that would make a duplicate', async () => {
    const api = owner();
    const at = (time: string) => manilaToUtc(nextMonday, time);
    await api.createShift({ staffId: 'u-staff', start: at('08:00'), end: at('12:00') });
    await api.createShift({ staffId: 'u-staff', start: at('13:00'), end: at('17:00') });
    const result = await api.bulkUpdateShifts(
      { staffId: 'u-staff', fromDate: nextMonday, toDate: nextMonday, startTime: '09:00', endTime: '15:00' },
      false,
    );
    expect(result.shifts).toHaveLength(1);
    expect(result.skipped).toMatchObject([{ reason: 'DUPLICATE' }]);
    expect(await api.listShifts()).toHaveLength(2);
  });
});
