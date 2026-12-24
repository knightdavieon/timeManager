import { describe, expect, it, vi } from 'vitest';
import { createApi, KIOSK_TIMEOUT_MS } from './client';

describe('createApi', () => {
  it('builds query strings and skips empty params', async () => {
    const transport = vi.fn().mockResolvedValue([]);
    const api = createApi(transport, () => 't');
    await api.listShifts({ from: '2026-12-01T00:00:00Z', to: undefined, staffId: '' });
    expect(transport).toHaveBeenCalledWith({
      method: 'GET',
      path: '/shifts?from=2026-12-01T00%3A00%3A00Z',
      body: undefined,
      token: 't',
    });
  });

  it('does not send a bearer token on login or pairing', async () => {
    const transport = vi.fn().mockResolvedValue({});
    const api = createApi(transport, () => 't');
    await api.login('a@b.c', 'pw');
    await api.pairDevice('123456', 'Counter tablet');
    for (const [req] of transport.mock.calls) expect(req.token).toBeUndefined();
  });

  it('uses the device token for kiosk calls', async () => {
    const transport = vi.fn().mockResolvedValue({});
    const api = createApi(transport, () => 'user', () => 'device');
    await api.punch('u1', '1234', 'p1');
    expect(transport).toHaveBeenCalledWith({
      method: 'POST',
      path: '/kiosk/punch',
      body: { id: 'p1', staffId: 'u1', pin: '1234' },
      deviceToken: 'device',
      timeoutMs: KIOSK_TIMEOUT_MS,
    });
  });
});
