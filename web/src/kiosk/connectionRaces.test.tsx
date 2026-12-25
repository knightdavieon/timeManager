import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../App';
import { ApiError, type Api } from '../api';
import { createMockTransport, MOCK_KIOSK } from '../api/mock';
import type { Transport } from '../api/transport';
import { deviceTokenStore } from './deviceTokenStore';
import { useSync } from './useSync';

afterEach(() => {
  vi.restoreAllMocks();
});

const fire = (event: 'online' | 'offline') => act(() => void window.dispatchEvent(new Event(event)));

describe('a sync that is still running when the connection drops', () => {
  async function dropDuringSync() {
    const replies: (() => void)[] = [];
    const syncPunches = vi.fn(() => new Promise((resolve) => replies.push(() => resolve({ received: [] }))));
    const api = { syncPunches } as unknown as Api;
    const noop = () => undefined;
    const { result } = renderHook(() => useSync(api, noop, noop));
    await waitFor(() => expect(syncPunches).toHaveBeenCalledTimes(1));
    fire('offline');
    expect(result.current.offline).toBe(true);
    /** Answers the nth sync and waits until the hook has dealt with it. */
    const reply = (n: number) =>
      act(async () => {
        const done = result.current.sync();
        replies[n]();
        await done;
      });
    return { result, syncPunches, reply };
  }

  it('does not mark the tablet as connected again', async () => {
    const { result, syncPunches, reply } = await dropDuringSync();
    await reply(0);
    expect(result.current.offline).toBe(true);
    expect(result.current.isOffline()).toBe(true);
    expect(syncPunches).toHaveBeenCalledTimes(1);
  });

  it('is followed by a new sync when the connection came back meanwhile', async () => {
    const { result, syncPunches, reply } = await dropDuringSync();
    fire('online');
    await reply(0);
    await waitFor(() => expect(syncPunches).toHaveBeenCalledTimes(2));
    await reply(1);
    expect(result.current.offline).toBe(false);
  });
});

it('keeps the first message when another request is refused as the tablet returns to pairing', async () => {
  deviceTokenStore.set(MOCK_KIOSK.deviceToken);
  let refuseSync!: (err: unknown) => void;
  const mock = createMockTransport({ delayMs: 0, seedActivity: false });
  const transport = vi.fn<Transport>(async (req) => {
    if (req.path === '/kiosk/punches/sync') return new Promise((_, reject) => (refuseSync = reject));
    if (req.path === '/kiosk/leave') throw new ApiError(401, 'DEVICE_REVOKED', 'x');
    return mock(req);
  });
  render(
    <MemoryRouter initialEntries={['/kiosk']}>
      <App transport={transport} />
    </MemoryRouter>,
  );
  await screen.findByRole('button', { name: 'Sam Staff' });
  await waitFor(() => expect(refuseSync).toBeDefined());
  // The token is gone, but the pairing screen is not up yet.
  const clear = deviceTokenStore.clear;
  vi.spyOn(deviceTokenStore, 'clear').mockImplementation(() => {
    clear();
    refuseSync(new ApiError(401, 'DEVICE_NOT_PAIRED', 'x'));
  });

  const button = (name: string) => screen.getByRole('button', { name });
  const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(button('Ask for leave'));
  fill('Your name', 'u-staff');
  fill('First day', '2026-12-28');
  fill('Last day (included)', '2026-12-28');
  fill('Reason', 'Family');
  fireEvent.click(button('Next: enter PIN'));
  for (const d of '1234') fireEvent.click(button(d));
  fireEvent.click(button('Enter'));

  await screen.findByRole('heading', { name: 'Pair this tablet' });
  expect(screen.getByRole('alert')).toHaveTextContent(/access was removed.*request for Sam Staff was NOT sent/);
});
