import type { ApiErrorBody } from './types';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface ApiRequest {
  method: HttpMethod;
  /** Path below /api, e.g. "/auth/login". May include a query string. */
  path: string;
  body?: unknown;
  /** Bearer token for user endpoints. */
  token?: string | null;
  /** X-Device-Token for kiosk endpoints. */
  deviceToken?: string | null;
  /** Resolve with the raw response as a Blob, for images and CSV files. */
  blob?: boolean;
  /** Give up after this long, with NETWORK_ERROR. The server may still have acted on the request. */
  timeoutMs?: number;
}

/** A transport performs one request and resolves with the parsed JSON body (undefined for 204), or a Blob if asked. */
export type Transport = (req: ApiRequest) => Promise<unknown>;

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

function isErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null) return false;
  const err = (value as { error?: unknown }).error;
  return (
    typeof err === 'object' &&
    err !== null &&
    typeof (err as { code?: unknown }).code === 'string' &&
    typeof (err as { message?: unknown }).message === 'string'
  );
}

/** Turns an HTTP response into a value or an ApiError. Exported for tests. */
export async function parseResponse(res: Response): Promise<unknown> {
  if (res.status === 204) return undefined;
  const text = await res.text();
  let data: unknown = undefined;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = undefined;
    }
  }
  if (!res.ok) {
    if (isErrorBody(data)) {
      throw new ApiError(res.status, data.error.code, data.error.message);
    }
    throw new ApiError(res.status, 'HTTP_ERROR', `Request failed (${res.status})`);
  }
  return data;
}

export function createFetchTransport(baseUrl = '/api', fetchImpl: typeof fetch = fetch): Transport {
  return async (req) => {
    const headers: Record<string, string> = { Accept: req.blob ? 'image/*, text/csv' : 'application/json' };
    if (req.body !== undefined) headers['Content-Type'] = 'application/json';
    if (req.token) headers['Authorization'] = `Bearer ${req.token}`;
    if (req.deviceToken) headers['X-Device-Token'] = req.deviceToken;

    const unreachable = () => new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection.');
    let res: Response;
    try {
      res = await fetchImpl(baseUrl + req.path, {
        method: req.method,
        headers,
        body: req.body === undefined ? undefined : JSON.stringify(req.body),
        // A replaced logo or a changed report keeps its address, so check for a newer one.
        ...(req.blob ? { cache: 'no-cache' as const } : {}),
        ...(req.timeoutMs ? { signal: AbortSignal.timeout(req.timeoutMs) } : {}),
      });
    } catch {
      throw unreachable();
    }
    if (req.blob && res.ok) return res.blob();
    try {
      return await parseResponse(res);
    } catch (err) {
      // The connection dropped, or time ran out, part way through the answer.
      throw err instanceof ApiError ? err : unreachable();
    }
  };
}
