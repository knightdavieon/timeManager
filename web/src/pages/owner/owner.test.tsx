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
    expect(form.getByText(/Ends the next day/)).toBeInTheDocument();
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
                { id: '1', userId: 'u-staff', clockIn: '2026-12-21T00:00:00Z', clockOut: '2026-12-21T08:00:00Z', deviceId: 'd' },
                { id: '2', userId: 'u-staff', clockIn: '2026-12-22T00:00:00Z', clockOut: null, deviceId: 'd' },
              ],
            },
          ]
        : undefined,
    );
    const sam = within(await screen.findByRole('region', { name: 'Sam Staff' }));
    expect(sam.getByText('Total: 8h 0m (480 minutes)')).toBeInTheDocument();
    expect(sam.getByText(/Dec 21, 2026.*8:00.*AM/i)).toBeInTheDocument();
    expect(sam.getByText('Not clocked out yet')).toBeInTheDocument();
    expect(sam.getByText(/total is not final/)).toBeInTheDocument();
  });

  it('filters by date and staff, and does not query an invalid range', async () => {
    const { calls } = owner('timesheet');
    await screen.findByRole('region', { name: 'Sam Staff' });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-02' } });
    await userEvent.setup().selectOptions(screen.getByLabelText('Show staff'), 'Bea Barista');
    await waitFor(() => {
      const q = query(calls('GET', '/timesheet').at(-1)!);
      expect(Object.fromEntries(q)).toEqual({
        from: '2026-11-30T16:00:00.000Z',
        to: '2026-12-02T15:59:59.999Z',
        staffId: 'u-staff2',
      });
    });
    const before = calls('GET', '/timesheet').length;
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-09' } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/must not be after/);
    expect(calls('GET', '/timesheet')).toHaveLength(before);
  });
});

describe('owner devices', () => {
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
    expect(await screen.findByRole('status')).toHaveTextContent(/Password reset for Sam Staff/);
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

  it('offers no actions on the owner account', async () => {
    owner('staff');
    await screen.findByRole('button', { name: 'Manage Sam Staff' });
    expect(screen.queryByRole('button', { name: 'Manage Olivia Owner' })).not.toBeInTheDocument();
  });
});
