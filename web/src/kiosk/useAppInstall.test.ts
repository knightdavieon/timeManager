import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useAppInstall } from './useAppInstall';

function fakeBrowser() {
  const worker = Object.assign(new EventTarget(), { state: 'installed', postMessage: vi.fn() });
  const registration = Object.assign(new EventTarget(), { waiting: worker, installing: null, update: vi.fn() });
  const register = vi.fn(async () => registration);
  const container = Object.assign(new EventTarget(), { register });
  const reload = vi.fn();
  vi.stubGlobal('navigator', { serviceWorker: container });
  vi.stubGlobal('location', { reload });
  vi.spyOn(window, 'location', 'get').mockReturnValue({ reload } as unknown as Location);
  return { worker, container, register, reload };
}

afterEach(() => {
  // Before the fake browser goes away: unmounting removes listeners from it.
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => undefined);

describe('app updates', () => {
  it('waits until nobody is using the kiosk, then reloads once', async () => {
    const { worker, container, register, reload } = fakeBrowser();
    const { rerender } = renderHook(({ idle }) => useAppInstall(idle, true), { initialProps: { idle: false } });
    await settle();
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/kiosk', updateViaCache: 'none' });
    expect(worker.postMessage).not.toHaveBeenCalled();

    rerender({ idle: true });
    expect(worker.postMessage).toHaveBeenCalledWith('APPLY_UPDATE');
    expect(reload).not.toHaveBeenCalled();
    container.dispatchEvent(new Event('controllerchange'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload if someone starts a punch before the switch, and does so afterwards', async () => {
    const { worker, container, reload } = fakeBrowser();
    const { rerender } = renderHook(({ idle }) => useAppInstall(idle, true), { initialProps: { idle: true } });
    await settle();
    rerender({ idle: false });
    worker.state = 'activated';
    container.dispatchEvent(new Event('controllerchange'));
    expect(reload).not.toHaveBeenCalled();
    rerender({ idle: true });
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
