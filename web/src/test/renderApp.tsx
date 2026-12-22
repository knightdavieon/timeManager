import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { App } from '../App';
import { createMockTransport } from '../api/mock';
import type { ApiRequest, Transport } from '../api/transport';
import { tokenStore } from '../auth/tokenStore';

/** Renders the app as a mock user. `override` may answer or throw; undefined falls through to the mock. */
export function renderAs(userId: string, path: string, override?: (req: ApiRequest) => unknown) {
  tokenStore.set(`mock-token-${userId}`);
  const mock = createMockTransport({ delayMs: 0 });
  const transport = vi.fn<Transport>(async (req) => (await override?.(req)) ?? mock(req));
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <App transport={transport} />
    </MemoryRouter>,
  );
  const calls = (method: string, prefix: string) =>
    transport.mock.calls.map(([r]) => r).filter((r) => r.method === method && r.path.startsWith(prefix));
  return { ...view, calls };
}
