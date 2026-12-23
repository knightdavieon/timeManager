import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../App';
import { ApiError } from '../api';
import { createMockTransport, MOCK_KIOSK } from '../api/mock';
import { createFetchTransport, type ApiRequest } from '../api/transport';
import { deviceTokenStore } from '../kiosk/deviceTokenStore';
import { MAX_LOGO_BYTES } from '../limits';
import { renderAs } from '../test/renderApp';

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (size = 20) => {
  const bytes = new Uint8Array(size);
  bytes.set(PNG);
  return new File([bytes], 'logo.png', { type: 'image/png' });
};
const withLogo = (req: ApiRequest) => (req.path === '/branding/logo' ? png() : undefined);
const FILE_LABEL = /^Image file/;
const button = (name: string) => screen.getByRole('button', { name });

function renderPublic(path: string, override: (req: ApiRequest) => unknown = () => undefined) {
  const mock = createMockTransport({ delayMs: 0 });
  render(
    <MemoryRouter initialEntries={[path]}>
      <App transport={async (req) => (await override(req)) ?? mock(req)} />
    </MemoryRouter>,
  );
}

describe('logo on screens', () => {
  it.each(['/login', '/kiosk'])('shows the logo and name on %s', async (path) => {
    renderPublic(path, withLogo);
    expect(await screen.findByRole('img', { name: 'Cafe logo' })).toHaveAttribute('src', expect.stringMatching(/^data:image\/png/));
    expect(screen.getByText('TimeManager')).toBeInTheDocument();
  });

  it('shows the logo on the paired kiosk', async () => {
    deviceTokenStore.set(MOCK_KIOSK.deviceToken);
    renderPublic('/kiosk', withLogo);
    expect(await screen.findByRole('img', { name: 'Cafe logo' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Who are you?' })).toBeInTheDocument();
  });

  it('shows the logo to signed-in staff', async () => {
    renderAs('u-staff', '/staff/shifts', withLogo);
    expect(await screen.findByRole('img', { name: 'Cafe logo' })).toBeInTheDocument();
  });

  it('shows only the name when loading fails', async () => {
    const load = vi.fn((req: ApiRequest) => {
      if (req.path === '/branding/logo') throw new ApiError(0, 'NETWORK_ERROR', 'offline');
    });
    renderPublic('/login', load);
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(screen.getByRole('heading', { name: 'TimeManager' })).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('shows only the name when the image is broken', async () => {
    renderPublic('/login', withLogo);
    fireEvent.error(await screen.findByRole('img', { name: 'Cafe logo' }));
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'TimeManager' })).toBeInTheDocument();
  });
});

describe('logo settings', () => {
  it('uploads, replaces and removes the logo', async () => {
    const { calls } = renderAs('u-owner', '/owner/settings');
    const user = userEvent.setup();
    await screen.findByText(/No logo yet/);
    await user.upload(screen.getByLabelText(FILE_LABEL), png(8));
    await user.click(button('Upload logo'));
    expect(await screen.findByRole('img', { name: 'Current logo' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Cafe logo' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Logo saved.');
    expect(calls('PUT', '/settings/logo')[0].body).toEqual({ contentType: 'image/png', data: 'iVBORw0KGgo=' });

    const before = screen.getByRole('img', { name: 'Current logo' }).getAttribute('src');
    await user.upload(screen.getByLabelText(FILE_LABEL), png(30));
    await user.click(button('Replace logo'));
    await waitFor(() => expect(screen.getByRole('img', { name: 'Current logo' }).getAttribute('src')).not.toBe(before));

    await user.click(button('Remove logo'));
    expect(calls('DELETE', '/settings/logo')).toHaveLength(0);
    await user.click(button('Yes, remove'));
    expect(await screen.findByText(/No logo yet/)).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it.each([
    ['a wrong file type', new File(['x'], 'logo.gif', { type: 'image/gif' }), /PNG or JPEG/],
    ['a file over 1 MB', png(MAX_LOGO_BYTES + 1), /over 1 MB/],
  ])('refuses %s without sending it', async (_name, file, message) => {
    const { calls } = renderAs('u-owner', '/owner/settings');
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(await screen.findByLabelText(FILE_LABEL), file);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    await user.click(button('Upload logo'));
    expect(calls('PUT', '/settings/logo')).toHaveLength(0);
  });

  it.each([
    ['LOGO_INVALID', /not a PNG or JPEG/],
    ['LOGO_TOO_LARGE', /over 1 MB/],
  ])('explains %s from the server', async (code, message) => {
    renderAs('u-owner', '/owner/settings', (req) => {
      if (req.path === '/settings/logo') throw new ApiError(400, code, 'raw server text');
    });
    const user = userEvent.setup();
    await user.upload(await screen.findByLabelText(FILE_LABEL), png());
    await user.click(button('Upload logo'));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });
});

describe('logo over the real API path', () => {
  it('reads the image without a login', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(new Uint8Array(PNG), { headers: { 'Content-Type': 'image/png' } }));
    const result = (await createFetchTransport('/api', fetchImpl)({ method: 'GET', path: '/branding/logo', blob: true })) as Blob;
    expect(fetchImpl.mock.calls[0][0]).toBe('/api/branding/logo');
    expect(result.type).toBe('image/png');
    expect(result.size).toBe(PNG.length);
  });

  it('still reports a missing logo as NOT_FOUND', async () => {
    const body = JSON.stringify({ error: { code: 'NOT_FOUND', message: 'none' } });
    const fetchImpl = vi.fn().mockResolvedValue(new Response(body, { status: 404 }));
    await expect(
      createFetchTransport('/api', fetchImpl)({ method: 'GET', path: '/branding/logo', blob: true }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
