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

async function enterPin(name: string, pin: string, action = 'Clock in') {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name }));
  await user.click(button(action));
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
    await enterPin('Sam Staff', '1234', 'Clock out');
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
    await user.click(button('Clock in'));
    for (const d of '123') await user.click(button(d));
    expect(button('Enter')).toBeDisabled();
    for (const d of '4567') await user.click(button(d));
    expect(screen.getByRole('img', { name: '6 digits entered' })).toHaveTextContent('●●●●●●');
    await user.click(button('Enter'));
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

  it('returns to pairing when the device is revoked at punch time', async () => {
    pairedKiosk(failPunch(401, 'DEVICE_REVOKED'));
    await enterPin('Sam Staff', '1234');
    expect(await screen.findByRole('heading', { name: 'Pair this tablet' })).toBeInTheDocument();
  });

  it('says so when the server recorded the other action', async () => {
    pairedKiosk();
    await enterPin('Sam Staff', '1234', 'Clock out');
    const result = await screen.findByRole('status');
    expect(result).toHaveTextContent('Clocked in');
    expect(result).toHaveTextContent(/You tapped Clock out, but you were not clocked in.*recorded as a clock in/);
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
    await tick(PIN_IDLE_MS);
    fireEvent.click(button('Sam Staff'));
    fireEvent.click(button('Clock in'));
    fireEvent.click(button('1'));
    await tick(PIN_IDLE_MS);
    expect(screen.getByRole('heading', { name: 'Who are you?' })).toBeInTheDocument();

    fireEvent.click(button('Sam Staff'));
    fireEvent.click(button('Clock in'));
    for (const d of '1234') fireEvent.click(button(d));
    fireEvent.click(button('Enter'));
    await tick(100);
    expect(screen.getByText('Clocked in')).toBeInTheDocument();
    await tick(RESULT_MS);
    expect(screen.getByRole('heading', { name: 'Who are you?' })).toBeInTheDocument();
  });
});
