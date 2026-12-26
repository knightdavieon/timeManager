import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '../../api';
import type { ApiRequest } from '../../api/transport';
import { renderAs } from '../../test/renderApp';
import { addDays, manilaDay, manilaToUtc, weekStart } from '../../time';

const owner = (page: string, override?: (req: ApiRequest) => unknown) => renderAs('u-owner', `/owner/${page}`, override);
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const query = (req: ApiRequest) => new URLSearchParams(req.path.split('?')[1]);

afterEach(() => {
  vi.useRealTimers();
});

describe('owner shifts', () => {
  const sunday = addDays(weekStart(manilaDay(new Date())), 6);

  async function openNewShift() {
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: /^Add shift on/ }))[6]);
    return { user, form: within(screen.getByRole('form', { name: 'New shift' })) };
  }

  it('creates an overnight shift in Manila time and shows it', async () => {
    const { calls } = owner('shifts');
    const { user, form } = await openNewShift();
    await user.selectOptions(form.getByLabelText('Staff member'), 'Sam Staff');
    fireEvent.change(form.getByLabelText('Start time'), { target: { value: '22:00' } });
    fireEvent.change(form.getByLabelText('End time'), { target: { value: '02:00' } });
    expect(form.getByText(/Continues into the next day/)).toBeInTheDocument();
    await user.click(form.getByRole('button', { name: 'Save shift' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Shift saved for Sam Staff');
    expect(calls('POST', '/shifts')[0].body).toEqual({
      staffId: 'u-staff',
      start: manilaToUtc(sunday, '22:00'),
      end: manilaToUtc(addDays(sunday, 1), '02:00'),
    });
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Sam Staff/ })).toHaveLength(6));
  });

  it('asks for the missing staff member and only offers active staff', async () => {
    const { calls } = owner('shifts');
    const { user, form } = await openNewShift();
    expect(form.queryByRole('option', { name: /Ian/ })).not.toBeInTheDocument();
    await user.click(form.getByRole('button', { name: 'Save shift' }));
    expect(form.getByRole('alert')).toHaveTextContent(/choose a staff member/i);
    expect(calls('POST', '/shifts')).toHaveLength(0);
  });

  it('edits a shift, clearing its note', async () => {
    const { calls } = owner('shifts');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Opening/ }));
    await user.clear(screen.getByLabelText('Note (optional)'));
    await user.click(button('Save shift'));
    await screen.findByRole('status');
    expect(calls('PUT', '/shifts/s-sam-0')[0].body).toMatchObject({ staffId: 'u-staff', note: '' });
    await waitFor(() => expect(screen.queryByText('Opening')).not.toBeInTheDocument());
  });

  it('deletes a shift only after confirmation', async () => {
    const { calls } = owner('shifts');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Opening/ }));
    await user.click(button('Delete shift'));
    expect(calls('DELETE', '/shifts')).toHaveLength(0);
    await user.click(button('Yes, delete'));
    expect(await screen.findByText('Shift deleted.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Opening')).not.toBeInTheDocument());
  });

  it('lists an overnight shift only on its start day, marked as continuing', async () => {
    const monday = weekStart(manilaDay(new Date()));
    const shift = (id: string, day: string, note: string) => ({
      id,
      staffId: 'u-staff',
      start: manilaToUtc(day, '22:00'),
      end: manilaToUtc(addDays(day, 1), '02:00'),
      note,
    });
    owner('shifts', (req) =>
      req.method === 'GET' && req.path.startsWith('/shifts')
        ? [shift('a', monday, 'this week'), shift('b', addDays(monday, -1), 'last week')]
        : undefined,
    );
    expect(await screen.findByRole('button', { name: /this week/ })).toHaveTextContent('Continues into the next day');
    expect(screen.getAllByText('Continues into the next day')).toHaveLength(1);
    expect(screen.queryByText('last week')).not.toBeInTheDocument();
  });

  it('keeps the form open when saving fails', async () => {
    owner('shifts', (req) => {
      if (req.method === 'PUT') throw new ApiError(0, 'NETWORK_ERROR', 'x');
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Opening/ }));
    await user.click(button('Save shift'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/cannot reach the server/i);
    expect(screen.getByLabelText('Note (optional)')).toHaveValue('Opening');
  });
});

describe('owner timesheet', () => {
  it('shows entries, server totals and open entries', async () => {
    owner('timesheet', (req) =>
      req.path.startsWith('/timesheet')
        ? [
            {
              staffId: 'u-staff',
              name: 'Sam Staff',
              totalMinutes: 480,
              entries: [
                { id: '1', userId: 'u-staff', clockIn: '2026-12-21T00:00:00Z', clockOut: '2026-12-21T08:00:00Z', deviceId: 'd', autoClosed: false },
                { id: '2', userId: 'u-staff', clockIn: '2026-12-22T00:00:00Z', clockOut: null, deviceId: 'd', autoClosed: false },
              ],
            },
          ]
        : undefined,
    );
    const sam = within(await screen.findByRole('region', { name: 'Sam Staff' }));
    expect(sam.getByText('Total in these dates: 8h 0m (480 minutes)')).toBeInTheDocument();
    expect(sam.getByText(/Dec 21, 2026.*8:00.*AM/i)).toBeInTheDocument();
    expect(sam.getByText('Not clocked out yet')).toBeInTheDocument();
    expect(sam.getByText(/total is not final/)).toBeInTheDocument();
  });

  it('labels auto-closed entries, keeps their times and allows no editing', async () => {
    const base = { userId: 'u-staff', deviceId: 'd' };
    owner('timesheet', (req) =>
      req.path.startsWith('/timesheet')
        ? [
            {
              staffId: 'u-staff',
              name: 'Sam Staff',
              totalMinutes: 777,
              entries: [
                { ...base, id: '1', clockIn: '2026-12-21T01:00:00Z', clockOut: '2026-12-21T16:00:00Z', autoClosed: true },
                { ...base, id: '2', clockIn: '2026-12-22T14:00:00Z', clockOut: '2026-12-22T18:00:00Z', autoClosed: true },
                { ...base, id: '3', clockIn: '2026-12-23T01:00:00Z', clockOut: '2026-12-23T09:00:00Z', autoClosed: false },
              ],
            },
          ]
        : undefined,
    );
    const sam = within(await screen.findByRole('region', { name: 'Sam Staff' }));
    const [, midnight, overnight, normal] = sam.getAllByRole('row');
    expect(midnight).toHaveTextContent('Automatically closed at midnight — review needed');
    expect(midnight).toHaveTextContent(/Dec 21, 2026.*9:00.*Dec 22, 2026.*12:00/);
    expect(overnight).toHaveTextContent('Automatically closed at scheduled shift end — review needed');
    expect(overnight).toHaveTextContent('Continued past midnight');
    expect(normal).not.toHaveTextContent(/review needed|past midnight/);
    expect(sam.getByText(/777 minutes/)).toBeInTheDocument();
    expect(sam.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText(/full Manila calendar days.*Work past midnight is split/s)).toBeInTheDocument();
  });

  it('filters by date and staff, and does not query an invalid range', async () => {
    const { calls } = owner('timesheet');
    await screen.findByRole('region', { name: 'Sam Staff' });
    fireEvent.change(screen.getByLabelText('From (Manila date)'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('To (Manila date, included)'), { target: { value: '2026-12-02' } });
    await userEvent.setup().selectOptions(screen.getByLabelText('Show staff'), 'Bea Barista');
    await waitFor(() => {
      const q = query(calls('GET', '/timesheet').at(-1)!);
      expect(Object.fromEntries(q)).toEqual({
        from: '2026-11-30T16:00:00.000Z',
        to: '2026-12-02T16:00:00.000Z',
        staffId: 'u-staff2',
      });
    });
    const before = calls('GET', '/timesheet').length;
    fireEvent.change(screen.getByLabelText('From (Manila date)'), { target: { value: '2026-12-09' } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/must not be after/);
    expect(calls('GET', '/timesheet')).toHaveLength(before);
  });
});

describe('owner timesheet checks', () => {
  it('shows lateness, sync marks and received times in Manila time', async () => {
    const entry = { userId: 'u-staff', deviceId: 'd', autoClosed: false };
    owner('timesheet', (req) =>
      req.path.startsWith('/timesheet')
        ? [
            {
              staffId: 'u-staff',
              name: 'Sam Staff',
              totalMinutes: 960,
              entries: [
                {
                  ...entry,
                  id: '1',
                  clockIn: '2026-12-21T00:30:00Z',
                  clockOut: '2026-12-21T08:00:00Z',
                  clockInReceivedAt: '2026-12-21T03:15:00Z',
                  clockOutReceivedAt: '2026-12-21T08:00:00Z',
                  flags: ['SYNC_GAP', 'CLOCK_WRONG'],
                  lateMinutes: 30,
                },
                {
                  ...entry,
                  id: '2',
                  clockIn: '2026-12-22T00:00:00Z',
                  clockOut: null,
                  clockInReceivedAt: '2026-12-22T00:00:00Z',
                  clockOutReceivedAt: null,
                  flags: [],
                  lateMinutes: null,
                },
              ],
            },
          ]
        : undefined,
    );
    const sam = within(await screen.findByRole('region', { name: 'Sam Staff' }));
    const [, late, normal] = sam.getAllByRole('row');
    expect(late).toHaveTextContent('Late by 30 minutes');
    expect(late).toHaveTextContent('Sent more than 1 hour after the punch');
    expect(late).toHaveTextContent('Tablet clock was wrong');
    expect(late).toHaveTextContent(/8:30.*AM.*Received Dec 21, 2026.*11:15.*AM/);
    expect(normal).not.toHaveTextContent(/Late|Sent more|clock was wrong/);
  });
});

describe('owner punch issues', () => {
  const issue = (name: RegExp) => within(screen.getByRole('row', { name }));

  async function decide(name: RegExp, action: 'Approve' | 'Reject') {
    const user = userEvent.setup();
    await user.click(issue(name).getByRole('button', { name: action }));
    await user.click(issue(name).getByRole('button', { name: `Yes, ${action.toLowerCase()}` }));
  }

  it('explains a conflict and keeps the punch open, then approves the pair', async () => {
    const { calls } = owner('punch-issues');
    expect(await screen.findByText(/The PIN was wrong/)).toBeInTheDocument();
    await decide(/Clock out/, 'Approve');
    expect(await screen.findByRole('alert')).toHaveTextContent(/does not fit the hours already recorded/);
    expect(issue(/Clock out/).getByRole('button', { name: 'Approve' })).toBeEnabled();

    await decide(/Clock in/, 'Approve');
    const decided = within(await screen.findByRole('region', { name: 'Already decided' }));
    expect(decided.getAllByText('Approved by Olivia Owner')).toHaveLength(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(calls('POST', '/punch-issues').map((r) => [r.path, r.body])).toEqual([
      ['/punch-issues/i-sam-out/approve', undefined],
      ['/punch-issues/i-sam-in/approve', undefined],
    ]);
  });

  it('asks for In or Out before approving an unanswered punch', async () => {
    const user = userEvent.setup();
    const { calls } = owner('punch-issues');
    expect(await screen.findByText(/Nobody answered In or Out/)).toBeInTheDocument();
    const bea = issue(/Bea Barista/);
    expect(bea.getByRole('button', { name: 'Approve' })).toBeDisabled();
    await user.click(bea.getByRole('radio', { name: 'Out' }));
    await user.click(bea.getByRole('button', { name: 'Approve' }));
    expect(bea.getByText(/Approve the clock out for Bea Barista/)).toBeInTheDocument();
    await user.click(bea.getByRole('button', { name: 'Yes, approve' }));
    expect(await screen.findByText('Approved by Olivia Owner')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Clock out for Bea Barista approved');
    expect(calls('POST', '/punch-issues').map((r) => r.body)).toEqual([{ action: 'out' }]);
  });

  it('shows an answer that was saved but not applied, and lets the owner change it', async () => {
    const user = userEvent.setup();
    const { calls } = owner('punch-issues');
    await screen.findByText(/Nobody answered In or Out/);
    await user.click(issue(/Bea Barista/).getByRole('radio', { name: 'In' }));
    await decide(/Bea Barista/, 'Approve');
    // Bea is already clocked in.
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/In was saved for Bea Barista, but it is not applied yet/);
    expect(alert).toHaveTextContent(/What to do next/);
    expect(calls('GET', '/punch-issues')).toHaveLength(2);
    const row = screen.getByRole('row', { name: /Bea Barista/ });
    expect(row).toHaveTextContent(/Clock in.*Saved, not applied yet/);
    expect(issue(/Bea Barista/).getByRole('radio', { name: 'In' })).toBeChecked();

    await user.click(issue(/Bea Barista/).getByRole('radio', { name: 'Out' }));
    await decide(/Bea Barista/, 'Approve');
    const decided = within(await screen.findByRole('region', { name: 'Already decided' }));
    expect(decided.getByRole('row', { name: /Bea Barista Clock out/ })).not.toHaveTextContent(/not applied/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(calls('POST', '/punch-issues').map((r) => r.body)).toEqual([{ action: 'in' }, { action: 'out' }]);
  });

  it('names the held clock out that may be approved with a clock in', async () => {
    const user = userEvent.setup();
    const held = (id: string, staffId: string, action: string, time: string, reason: string) => ({
      id,
      staffId,
      staffName: staffId === 'a' ? 'Ann' : 'Ben',
      action,
      punchedAt: `2026-12-01T${time}:00.000Z`,
      receivedAt: '2026-12-02T00:00:00.000Z',
      deviceId: 'd',
      reason,
      flags: [],
      status: 'open',
      decidedBy: null,
      decidedAt: null,
    });
    owner('punch-issues', (req) =>
      req.path === '/punch-issues'
        ? [
            held('1', 'a', 'out', '00:00', 'UNMATCHED'),
            held('2', 'a', 'unknown', '01:00', 'NO_ACTION'),
            held('3', 'b', 'out', '02:00', 'UNMATCHED'),
            held('4', 'a', 'out', '09:00', 'WRONG_PIN'),
            held('5', 'b', 'in', '10:00', 'OVERLAP'),
          ]
        : undefined,
    );
    expect(await screen.findByText(/It would overlap other hours/)).toBeInTheDocument();
    const unknown = issue(/In or Out not known/);
    await user.click(unknown.getByRole('radio', { name: 'In' }));
    await user.click(unknown.getByRole('button', { name: 'Approve' }));
    const question = unknown.getByText(/Approve the clock in for Ann/);
    expect(question).toHaveTextContent(/clock out on .*5:00.* may be approved too.*The PIN was wrong/);
    await user.click(unknown.getByRole('radio', { name: 'Out' }));
    await user.click(unknown.getByRole('button', { name: 'Approve' }));
    expect(unknown.getByText(/Approve the clock out for Ann/)).not.toHaveTextContent(/may be approved too/);

    const ben = issue(/Ben Clock in/);
    await user.click(ben.getByRole('button', { name: 'Approve' }));
    expect(ben.getByText(/Approve the clock in for Ben/)).not.toHaveTextContent(/may be approved too/);
  });

  it('rejects only after confirmation and keeps the record', async () => {
    const { calls } = owner('punch-issues');
    await screen.findByText(/The PIN was wrong/);
    await userEvent.setup().click(issue(/Clock in/).getByRole('button', { name: 'Reject' }));
    expect(calls('POST', '/punch-issues')).toHaveLength(0);
    await userEvent.setup().click(button('Yes, reject'));
    expect(await screen.findByText('Rejected by Olivia Owner')).toBeInTheDocument();
  });

  it('reloads the list when a punch was already decided elsewhere', async () => {
    const { calls } = owner('punch-issues', (req) => {
      if (req.method === 'POST') throw new ApiError(409, 'ALREADY_DECIDED', 'x');
    });
    await screen.findByText(/The PIN was wrong/);
    await decide(/Clock in/, 'Reject');
    expect(await screen.findByRole('alert')).toHaveTextContent(/already approved or rejected/);
    expect(calls('GET', '/punch-issues')).toHaveLength(2);
  });
});

describe('owner devices', () => {
  it('shows the last sync and how many punches were still on the tablet', async () => {
    const device = { createdAt: '2026-12-01T01:00:00Z', lastSeenAt: null, revoked: false };
    owner('devices', (req) =>
      req.method === 'GET' && req.path === '/devices'
        ? [
            { ...device, id: 'a', name: 'Counter', lastSyncAt: '2026-12-21T01:05:00Z', pendingCount: 3 },
            { ...device, id: 'b', name: 'Kitchen', lastSyncAt: null, pendingCount: null },
          ]
        : undefined,
    );
    const counter = await screen.findByRole('row', { name: /Counter/ });
    expect(counter).toHaveTextContent(/Dec 21, 2026.*9:05.*AM/);
    expect(within(counter).getByRole('cell', { name: '3' })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Kitchen/ })).toHaveTextContent('Unknown');
  });


  it('shows a pairing code with its expiry, then hides it once expired', async () => {
    vi.useFakeTimers();
    owner('devices');
    const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    await tick(0);
    fireEvent.click(button('Create pairing code'));
    await tick(0);
    expect(screen.getByText('123456')).toBeInTheDocument();
    expect(screen.getByText(/Expires at/)).toBeInTheDocument();
    await tick(10 * 60_000);
    expect(screen.queryByText('123456')).not.toBeInTheDocument();
    expect(screen.getByText(/code has expired/)).toBeInTheDocument();
  });

  it('revokes a tablet after confirmation', async () => {
    const { calls } = owner('devices');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Revoke Counter tablet' }));
    expect(calls('DELETE', '/devices')).toHaveLength(0);
    await user.click(button('Yes, revoke'));
    expect(await screen.findByText('Revoked')).toBeInTheDocument();
  });
});

describe('owner staff', () => {
  async function manage(name: string) {
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: `Manage ${name}` }));
    return user;
  }

  it('adds staff and explains a taken email without keeping the password', async () => {
    const { calls } = owner('staff');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add staff' }));
    await user.type(screen.getByLabelText('Name'), 'Nina New');
    await user.type(screen.getByLabelText('Email'), 'staff@cafe.test');
    await user.type(screen.getByLabelText('First password'), 'first-pass');
    await user.click(button('Add'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/already uses this email/);
    expect(screen.getByLabelText('First password')).toHaveValue('');

    await user.clear(screen.getByLabelText('Email'));
    await user.type(screen.getByLabelText('Email'), 'nina@cafe.test');
    await user.type(screen.getByLabelText('First password'), 'first-pass');
    await user.click(button('Add'));
    expect(await screen.findByRole('cell', { name: 'nina@cafe.test' })).toBeInTheDocument();
    expect(calls('POST', '/staff')).toHaveLength(2);
  });

  it('edits details', async () => {
    owner('staff');
    const user = await manage('Sam Staff');
    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'Samuel');
    await user.click(button('Save details'));
    expect(await screen.findByRole('cell', { name: 'Samuel' })).toBeInTheDocument();
  });

  it('validates and sets a PIN, clearing it each time', async () => {
    const { calls } = owner('staff');
    const user = await manage('Sam Staff');
    const pin = screen.getByLabelText(/New kiosk PIN/);
    await user.type(pin, '12a4');
    await user.click(button('Set PIN'));
    expect(screen.getByRole('alert')).toHaveTextContent('4 to 6 digits');
    expect(pin).toHaveValue('');
    expect(calls('PUT', '/staff')).toHaveLength(0);
    await user.type(pin, '4321');
    await user.click(button('Set PIN'));
    expect(await screen.findByRole('status')).toHaveTextContent('New PIN set for Sam Staff.');
    expect(calls('PUT', '/staff/u-staff/pin')[0].body).toEqual({ pin: '4321' });
    expect(pin).toHaveValue('');
  });

  it('resets a password only after confirmation, even with the Enter key', async () => {
    const { calls, container } = owner('staff');
    const user = await manage('Sam Staff');
    const field = screen.getByLabelText(/New password/);
    await user.type(field, 'brand-new-pass{Enter}');
    await user.click(button('Reset password'));
    expect(calls('PUT', '/staff')).toHaveLength(0);
    await user.click(button('Yes, reset'));
    expect(await screen.findByRole('status')).toHaveTextContent(/Sam Staff was signed out of other sessions/);
    expect(calls('PUT', '/staff/u-staff/password')[0].body).toEqual({ newPassword: 'brand-new-pass' });
    expect(field).toHaveValue('');
    expect(container.innerHTML).not.toContain('brand-new-pass');
  });

  it('deactivates only after confirmation, and can cancel', async () => {
    const { calls } = owner('staff');
    const user = await manage('Sam Staff');
    await user.click(button('Deactivate'));
    await user.click(button('Cancel'));
    expect(calls('PUT', '/staff')).toHaveLength(0);
    await user.click(button('Deactivate'));
    await user.click(button('Yes, deactivate'));
    expect(await screen.findByRole('button', { name: 'Make active again' })).toBeInTheDocument();
    expect(calls('PUT', '/staff/u-staff')[0].body).toEqual({ active: false });
  });

  it('refuses to deactivate someone who is clocked in and says what to do', async () => {
    owner('staff');
    const user = await manage('Bea Barista');
    await user.click(button('Deactivate'));
    await user.click(button('Yes, deactivate'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This person is still clocked in. Clock them out first.');
    expect(alert).toHaveTextContent(/kiosk tablet/);
    expect(within(screen.getByRole('row', { name: /Bea Barista/ })).getByText('Active')).toBeInTheDocument();
    expect(button('Deactivate')).toBeEnabled();
  });

  it('offers no actions on the owner account', async () => {
    owner('staff');
    await screen.findByRole('button', { name: 'Manage Sam Staff' });
    expect(screen.queryByRole('button', { name: 'Manage Olivia Owner' })).not.toBeInTheDocument();
  });
});

describe('change my password', () => {
  it('opens from the menu and changes the owner password', async () => {
    const { calls } = renderAs('u-owner', '/owner/shifts');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('link', { name: 'Change password' }));
    await screen.findByRole('heading', { name: 'Change my password' });
    await user.type(screen.getByLabelText('Current password'), 'owner1234');
    await user.type(screen.getByLabelText('New password'), 'better-pass');
    await user.type(screen.getByLabelText('Repeat new password'), 'better-pass');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Your password was changed.');
    expect(calls('PUT', '/me/password')[0].body).toEqual({ currentPassword: 'owner1234', newPassword: 'better-pass' });
  });
});
