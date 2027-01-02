import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../App';
import { ApiError } from '../api';
import { createMockTransport, MOCK_KIOSK } from '../api/mock';
import type { ApiRequest, Transport } from '../api/transport';
import { tokenStore } from '../auth/tokenStore';
import { deviceTokenStore } from './deviceTokenStore';
import { RESULT_MS } from './KioskHome';
import { PIN_IDLE_MS } from './PinPad';

function renderKiosk(override?: (req: ApiRequest) => unknown) {
  const mock = createMockTransport({ delayMs: 0, seedActivity: false });
  const transport = vi.fn<Transport>(async (req) => (await override?.(req)) ?? mock(req));
  const view = render(
    <MemoryRouter initialEntries={['/kiosk']}>
      <App transport={transport} />
    </MemoryRouter>,
  );
  const calls = (path: string) => transport.mock.calls.map(([r]) => r).filter((r) => r.path === path);
  return { ...view, calls };
}

const pairedKiosk = (override?: (req: ApiRequest) => unknown) => {
  deviceTokenStore.set(MOCK_KIOSK.deviceToken);
  return renderKiosk(override);
};

const button = (name: string) => screen.getByRole('button', { name });

async function enterPin(name: string, pin: string) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name }));
  await typePin(pin);
}

async function typePin(pin: string) {
  const user = userEvent.setup();
  for (const d of pin) await user.click(button(d));
  await user.click(button('Enter'));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const failPunch = (status: number, code: string) => (req: ApiRequest) => {
  if (req.path === '/kiosk/punch') throw new ApiError(status, code, 'raw server text');
};

afterEach(() => {
  vi.useRealTimers();
});

describe('kiosk pairing', () => {
  it('pairs, stores the token without showing it, and uses it for kiosk calls only', async () => {
    tokenStore.set('mock-token-u-owner');
    const { container, calls } = renderKiosk();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Pairing code'), ` ${MOCK_KIOSK.pairingCode} `);
    await user.type(screen.getByLabelText('Tablet name'), 'Counter');
    await user.click(button('Pair tablet'));

    expect(await screen.findByRole('button', { name: 'Sam Staff' })).toBeInTheDocument();
    expect(calls('/devices/pair')[0].body).toEqual({ code: MOCK_KIOSK.pairingCode, name: 'Counter' });
    expect(calls('/kiosk/staff')[0].deviceToken).toBe(MOCK_KIOSK.deviceToken);
    expect(calls('/kiosk/staff')[0].token).toBeUndefined();
    expect(calls('/me')).toHaveLength(0);
    expect(container.innerHTML).not.toContain(MOCK_KIOSK.deviceToken);
  });

  it.each([
    ['999999', 'That code is not correct. Check it and try again, or ask the owner for a new code.'],
    [MOCK_KIOSK.expiredCode, 'That code has expired. Ask the owner for a new code.'],
    [MOCK_KIOSK.usedCode, 'That code has already been used. Ask the owner for a new code.'],
  ])('explains why code %s did not work', async (code, message) => {
    renderKiosk();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Pairing code'), code);
    await user.type(screen.getByLabelText('Tablet name'), 'Counter');
    await user.click(button('Pair tablet'));
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect(deviceTokenStore.get()).toBeNull();
  });

  it.each([
    [MOCK_KIOSK.revokedDeviceToken, /access was removed/i],
    ['unknown', /not paired/i],
  ])('returns to pairing when the device is rejected (%s)', async (token, message) => {
    deviceTokenStore.set(token);
    renderKiosk();
    expect(await screen.findByRole('heading', { name: 'Pair this tablet' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(deviceTokenStore.get()).toBeNull();
  });
});

describe('kiosk punch', () => {
  it('lists only the names the API supplies', async () => {
    pairedKiosk();
    expect(await screen.findByRole('button', { name: 'Bea Barista' })).toBeInTheDocument();
    expect(screen.queryByText('Ian Inactive')).not.toBeInTheDocument();
  });

  it('clocks in then out and refreshes who is in', async () => {
    const { calls } = pairedKiosk();
    await enterPin('Sam Staff', '1234');
    expect(await screen.findByText('Clocked in')).toBeInTheDocument();
    const list = screen.getByRole('region', { name: 'Who is in' });
    expect(await within(list).findByText('Sam Staff')).toBeInTheDocument();
    expect(calls('/kiosk/punch')[0].body).toEqual({ id: expect.stringMatching(UUID), staffId: 'u-staff', pin: '1234' });

    await userEvent.setup().click(button('Done'));
    await enterPin('Sam Staff', '1234');
    expect(await screen.findByText('Clocked out')).toBeInTheDocument();
    expect(await within(list).findByText('Nobody is clocked in.')).toBeInTheDocument();
  });

  it('shows server times in Manila time', async () => {
    pairedKiosk((req) => {
      if (req.path === '/kiosk/punch') return { staffName: 'Sam Staff', action: 'in', at: '2026-12-31T20:30:00Z' };
      if (req.path === '/kiosk/who-is-in') return [{ name: 'Bea Barista', since: '2026-12-31T19:15:00Z' }];
    });
    expect(await screen.findByText(/since Jan 1, 2027.*3:15/)).toBeInTheDocument();
    await enterPin('Sam Staff', '1234');
    expect(await screen.findByRole('status')).toHaveTextContent(/Jan 1, 2027.*4:30/);
  });

  it('never shows the PIN and requires 4 to 6 digits', async () => {
    const { calls } = pairedKiosk();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Sam Staff' }));
    for (const d of '123') await user.click(button(d));
    expect(button('Enter')).toBeDisabled();
    for (const d of '4567') await user.click(button(d));
    expect(screen.getByRole('img', { name: '6 digits entered' })).toHaveTextContent('●●●●●●');
    await user.click(button('Enter'));
    await waitFor(() => expect(calls('/kiosk/punch')).toHaveLength(1));
    expect((calls('/kiosk/punch')[0].body as { pin: string }).pin).toBe('123456');
  });

  it('clears a wrong PIN, allows a retry, then reports the lockout', async () => {
    pairedKiosk();
    await enterPin('Sam Staff', '9999');
    expect(await screen.findByRole('alert')).toHaveTextContent(/wrong pin/i);
    expect(screen.getByRole('img', { name: '0 digits entered' })).toBeInTheDocument();
    for (let i = 0; i < 4; i++) {
      await typePin('9999');
      await screen.findByRole('alert');
    }
    await typePin('1234');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/too many wrong pins/i));
  });

  it('returns to refreshed names when the staff member is inactive', async () => {
    const { calls } = pairedKiosk(failPunch(403, 'STAFF_INACTIVE'));
    await enterPin('Sam Staff', '1234');
    expect(await screen.findByRole('alert')).toHaveTextContent(/not active/i);
    expect(screen.getByRole('heading', { name: 'Who are you?' })).toBeInTheDocument();
    expect(calls('/kiosk/staff')).toHaveLength(2);
  });

  it('sends someone who has not signed to their own phone', async () => {
    const { calls } = pairedKiosk(failPunch(403, 'SIGNATURE_REQUIRED'));
    await enterPin('Sam Staff', '1234');
    expect(await screen.findByRole('alert')).toHaveTextContent(/not clocked in.*sign your documents.*own phone/);
    expect(screen.getByRole('heading', { name: 'Who are you?' })).toBeInTheDocument();
    expect(screen.queryByText('Clocked in')).not.toBeInTheDocument();
    expect(calls('/kiosk/punches/sync').every((r) => (r.body as { punches: unknown[] }).punches.length === 0)).toBe(true);
  });

  it('says a punch was kept for the owner, and leaves the PIN pad so it is not sent again', async () => {
    const { calls } = pairedKiosk(failPunch(409, 'PUNCH_HELD'));
    await enterPin('Sam Staff', '1234');
    const result = await screen.findByRole('status');
    expect(result).toHaveTextContent('Saved for an owner to review. You are not clocked in.');
    expect(result).toHaveTextContent(
      'An earlier punch of yours is also waiting for the owner. Next time you start work, clock in as usual.',
    );
    expect(result).not.toHaveTextContent(/your earlier clock in/i);
    expect(screen.queryByRole('button', { name: 'Enter' })).not.toBeInTheDocument();
    await userEvent.setup().click(button('Done'));
    expect(screen.getByRole('heading', { name: 'Who are you?' })).toBeInTheDocument();
    expect(calls('/kiosk/punch')).toHaveLength(1);
  });

  // With a PIN key the punch is saved first: see offline.test.tsx.
  it('returns to pairing when revoked at punch time, saying the punch was not saved without a PIN key', async () => {
    pairedKiosk((req) => {
      if (req.path === '/kiosk/config') throw new ApiError(0, 'NETWORK_ERROR', 'x');
      return failPunch(401, 'DEVICE_REVOKED')(req);
    });
    await enterPin('Sam Staff', '1234');
    expect(await screen.findByRole('heading', { name: 'Pair this tablet' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/punch for Sam Staff was NOT saved/);
  });

  it('goes straight from the name to the PIN, without asking In or Out', async () => {
    pairedKiosk();
    fireEvent.click(await screen.findByRole('button', { name: 'Sam Staff' }));
    expect(screen.getByText('Enter your PIN to clock in or out.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Clock (in|out)$/ })).not.toBeInTheDocument();
  });

  it('has a manual refresh that recovers from a failed who-is-in load', async () => {
    let fail = true;
    pairedKiosk((req) => {
      if (fail && req.path === '/kiosk/who-is-in') throw new ApiError(0, 'NETWORK_ERROR', 'x');
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(/cannot reach the server/i);
    fail = false;
    await userEvent.setup().click(button('Refresh list'));
    expect(await screen.findByText('Nobody is clocked in.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('goes back to the names after an idle PIN pad and after a result', async () => {
    vi.useFakeTimers();
    pairedKiosk();
    const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    await tick(0);
    fireEvent.click(button('Sam Staff'));
    fireEvent.click(button('1'));
    await tick(PIN_IDLE_MS);
    expect(screen.getByRole('heading', { name: 'Who are you?' })).toBeInTheDocument();

    fireEvent.click(button('Sam Staff'));
    for (const d of '1234') fireEvent.click(button(d));
    fireEvent.click(button('Enter'));
    await tick(100);
    expect(screen.getByText('Clocked in')).toBeInTheDocument();
    await tick(RESULT_MS);
    expect(screen.getByRole('heading', { name: 'Who are you?' })).toBeInTheDocument();
  });
});
