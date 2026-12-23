import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '../../api';
import type { ApiRequest } from '../../api/transport';
import { tokenStore } from '../../auth/tokenStore';
import { renderAs } from '../../test/renderApp';

describe('my shifts', () => {
  it('shows only own shifts, read-only, and moves between weeks', async () => {
    const { calls } = renderAs('u-staff', '/staff/shifts');
    expect(await screen.findByText('Opening')).toBeInTheDocument();
    expect(screen.getAllByText(/8:00.*4:00/)).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /Add shift/ })).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Next week' }));
    await waitFor(() => expect(screen.getAllByText('No shifts')).toHaveLength(7));
    expect(calls('GET', '/shifts').every((r) => !r.path.includes('staffId'))).toBe(true);
  });
});

describe('my hours', () => {
  it('shows when I am clocked in', async () => {
    renderAs('u-staff2', '/staff/hours');
    expect(await screen.findByText(/You are clocked in since/)).toBeInTheDocument();
  });

  it('shows when I am not clocked in, and filters by Manila dates', async () => {
    const { calls } = renderAs('u-staff', '/staff/hours');
    expect(await screen.findByText('You are not clocked in')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('From (Manila date)'), { target: { value: '2020-01-01' } });
    fireEvent.change(screen.getByLabelText('To (Manila date, included)'), { target: { value: '2020-01-01' } });
    expect(await screen.findByText('No time entries for these dates.')).toBeInTheDocument();
    const q = new URLSearchParams(calls('GET', '/me/entries').at(-1)!.path.split('?')[1]);
    expect(q.get('from')).toBe('2019-12-31T16:00:00.000Z');
    expect(q.get('to')).toBe('2020-01-01T16:00:00.000Z');
  });

  it('totals finished entries and marks open ones', async () => {
    const at = { userId: 'u-staff', deviceId: 'd', autoClosed: false };
    renderAs('u-staff', '/staff/hours', (req) =>
      req.path.startsWith('/me/entries')
        ? [
            { ...at, id: '1', clockIn: '2026-12-21T00:00:00Z', clockOut: '2026-12-21T04:30:00Z' },
            { ...at, id: '2', clockIn: '2026-12-22T00:00:00Z', clockOut: null },
          ]
        : undefined,
    );
    await screen.findByText('Not clocked out yet');
    fireEvent.change(screen.getByLabelText('From (Manila date)'), { target: { value: '2026-12-21' } });
    fireEvent.change(screen.getByLabelText('To (Manila date, included)'), { target: { value: '2026-12-22' } });
    expect(await screen.findByText('Total finished time in these dates: 4h 30m')).toBeInTheDocument();
    expect(screen.getByText('Not clocked out yet')).toBeInTheDocument();
  });
});

describe('my hours across midnight', () => {
  it('counts only time inside the dates and flags auto-closed entries', async () => {
    renderAs('u-staff', '/staff/hours', (req) =>
      req.path.startsWith('/me/entries')
        ? [
            {
              id: '1',
              userId: 'u-staff',
              deviceId: 'd',
              clockIn: '2026-12-21T14:00:00Z',
              clockOut: '2026-12-21T18:30:00Z',
              autoClosed: true,
            },
          ]
        : undefined,
    );
    expect(await screen.findByText(/scheduled shift end — review needed/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('From (Manila date)'), { target: { value: '2026-12-22' } });
    fireEvent.change(screen.getByLabelText('To (Manila date, included)'), { target: { value: '2026-12-22' } });
    expect(await screen.findByText('Total finished time in these dates: 2h 30m')).toBeInTheDocument();
    expect(screen.getByText('4h 30m')).toBeInTheDocument();
    expect(screen.getByText(/Tell the owner your real finish/)).toBeInTheDocument();
  });
});

describe('change my password', () => {
  const fields = ['Current password', 'New password', 'Repeat new password'];

  async function change(values: string[], override?: (req: ApiRequest) => unknown) {
    const view = renderAs('u-staff', '/staff/password', override);
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Change my password' });
    for (const [i, label] of fields.entries()) await user.type(screen.getByLabelText(label), values[i]);
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    return view;
  }
  const expectCleared = () => fields.forEach((f) => expect(screen.getByLabelText(f)).toHaveValue(''));

  it('changes the password and clears the fields', async () => {
    const { calls } = await change(['staff1234', 'better-pass', 'better-pass']);
    expect(await screen.findByRole('status')).toHaveTextContent('Your password was changed.');
    expect(calls('PUT', '/me/password')[0].body).toEqual({ currentPassword: 'staff1234', newPassword: 'better-pass' });
    expectCleared();
  });

  it('keeps the user logged in when the current password is wrong', async () => {
    await change(['nope', 'better-pass', 'better-pass']);
    expect(await screen.findByRole('alert')).toHaveTextContent(/current password is wrong/);
    expect(tokenStore.get()).not.toBeNull();
    expectCleared();
  });

  it.each(['UNAUTHORIZED', 'ACCOUNT_DISABLED'])('logs out when the session itself is refused (%s)', async (code) => {
    await change(['staff1234', 'better-pass', 'better-pass'], (req) => {
      if (req.path === '/me/password') throw new ApiError(401, code, 'x');
    });
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeInTheDocument();
    expect(tokenStore.get()).toBeNull();
  });

  it.each([
    [['staff1234', 'short', 'short'], /at least 8/],
    [['staff1234', 'better-pass', 'other-pass'], /do not match/],
  ])('checks the new password before sending', async (values, message) => {
    const { calls } = await change(values);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(calls('PUT', '/me/password')).toHaveLength(0);
  });
});
