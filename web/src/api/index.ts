import { createFetchTransport, type Transport } from './transport';
import { createMockTransport } from './mock';

export type ApiMode = 'mock' | 'live';

export const apiMode: ApiMode = import.meta.env.VITE_API_MODE === 'live' ? 'live' : 'mock';

export function createDefaultTransport(mode: ApiMode = apiMode): Transport {
  return mode === 'live' ? createFetchTransport('/api') : createMockTransport();
}

export { createApi, type Api } from './client';
export { ApiError } from './transport';
export * from './types';
