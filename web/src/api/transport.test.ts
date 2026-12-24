import { describe, expect, it, vi } from 'vitest';
import { ApiError, createFetchTransport, parseResponse } from './transport';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('parseResponse', () => {
  it('returns parsed JSON on success', async () => {
    await expect(parseResponse(json(200, { ok: true }))).resolves.toEqual({ ok: true });
  });

  it('returns undefined for 204', async () => {
    await expect(parseResponse(new Response(null, { status: 204 }))).resolves.toBeUndefined();
  });

  it('throws ApiError with the contract error code', async () => {
    const err = await parseResponse(json(401, { error: { code: 'ACCOUNT_DISABLED', message: 'off' } })).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 401, code: 'ACCOUNT_DISABLED', message: 'off' });
  });

  it('falls back to HTTP_ERROR for non-contract error bodies', async () => {
    const err = await parseResponse(new Response('<html>', { status: 502 })).catch((e) => e);
    expect(err).toMatchObject({ status: 502, code: 'HTTP_ERROR' });
  });
});

describe('createFetchTransport', () => {
  it('sends JSON, bearer token and device token headers to /api', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(200, {}));
    const t = createFetchTransport('/api', fetchImpl);
    await t({ method: 'POST', path: '/kiosk/punch', body: { a: 1 }, token: 'tok', deviceToken: 'dev' });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('/api/kiosk/punch');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"a":1}');
    expect(init.headers).toMatchObject({
      'Content-Type': 'application/json',
      Authorization: 'Bearer tok',
      'X-Device-Token': 'dev',
    });
  });

  it('omits auth headers when there is no token', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(200, {}));
    await createFetchTransport('/api', fetchImpl)({ method: 'GET', path: '/me' });
    const headers = fetchImpl.mock.calls[0][1].headers;
    expect(headers.Authorization).toBeUndefined();
    expect(headers['X-Device-Token']).toBeUndefined();
  });

  it('maps network failures to NETWORK_ERROR', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(createFetchTransport('/api', fetchImpl)({ method: 'GET', path: '/me' })).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
  });

  it('gives up after timeoutMs, also while the answer is still arriving', async () => {
    const hang = (_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)));
    const stall = async (_url: unknown, init?: RequestInit) =>
      new Response(
        new ReadableStream({
          start: (c) => init!.signal!.addEventListener('abort', () => c.error(init!.signal!.reason)),
        }),
      );
    for (const fetchImpl of [hang, stall]) {
      await expect(
        createFetchTransport('/api', fetchImpl as typeof fetch)({ method: 'POST', path: '/kiosk/punch', timeoutMs: 20 }),
      ).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
    }
  });
});
