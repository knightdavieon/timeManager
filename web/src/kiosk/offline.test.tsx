import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../App';
import { ApiError, createApi, type PinKey, type SavedPunch, type SyncInput } from '../api';
import { createMockTransport, MOCK_KIOSK } from '../api/mock';
import type { ApiRequest, Transport } from '../api/transport';
import { deviceTokenStore } from './deviceTokenStore';
import { ASK_MS } from './KioskHome';
import { kioskCache } from './kioskCache';
import { DB_NAME, punchStore } from './punchStore';
import { sendSaved } from './sync';
import { SYNC_WARNING_MS } from './useSync';

const PIN = '1234';
let pinKey: PinKey;
let privateKey: CryptoKey;

const pair = crypto.subtle.generateKey(
  { name: 'RSA-OAEP', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
  false,
  ['encrypt', 'decrypt'],
);

beforeEach(async () => {
  const keys = await pair;
  privateKey = keys.privateKey;
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', keys.publicKey));
  pinKey = { id: 'k1', publicKey: btoa(String.fromCharCode(...spki)) };
  deviceTokenStore.set(MOCK_KIOSK.deviceToken);
  kioskCache.pinKey.set(pinKey);
  kioskCache.staff.set([{ id: 'u-staff', name: 'Sam Staff' }]);
  kioskCache.whoIsIn.set([]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const unreachable = () => {
  throw new ApiError(0, 'NETWORK_ERROR', 'x');
};

/** A kiosk whose server is reached through `answer`; undefined falls through to the mock server. */
function openKiosk(answer: (req: ApiRequest) => unknown = unreachable) {
  const mock = createMockTransport({ delayMs: 0, seedActivity: false });
  const state = { answer };
  const transport = vi.fn<Transport>(async (req) => (await state.answer(req)) ?? mock(req));
  const view = render(
    <MemoryRouter initialEntries={['/kiosk']}>
      <App transport={transport} />
    </MemoryRouter>,
  );
  const bodies = <T,>(path: string) =>
    transport.mock.calls.map(([r]) => r).filter((r) => r.path === path).map((r) => r.body as T);
  return { ...view, state, bodies };
}

const button = (name: string) => screen.getByRole('button', { name });
const syncText = () => screen.getByRole('region', { name: 'Tablet sync' });

/** `action` is tapped before the PIN, as the kiosk asks for it only without a connection. */
async function makePunch(action?: string) {
  if (action) await waitFor(() => expect(syncText()).toHaveTextContent('No connection to the server'));
  fireEvent.click(await screen.findByRole('button', { name: 'Sam Staff' }));
  if (action) fireEvent.click(button(action));
  for (const d of PIN) fireEvent.click(button(d));
  fireEvent.click(button('Enter'));
}

const saved = (n: number): SavedPunch => ({
  id: `p${n}`,
  staffId: 'u-staff',
  action: 'in',
  punchedAt: new Date(Date.UTC(2026, 11, 1, 0, n)).toISOString(),
  pinKeyId: 'k1',
  encryptedPin: 'x',
});

const apiWith = (answer: (body: SyncInput) => unknown) =>
  createApi((async (req) => answer(req.body as SyncInput)) as Transport);

describe('punching without a connection', () => {
  it('shows the clock', async () => {
    openKiosk();
    await waitFor(() => expect(syncText()).toHaveTextContent('No connection to the server'));
    expect(screen.getByRole('group', { name: 'Time in Manila' })).toHaveTextContent(/\d:\d\d:\d\d/);
  });

  it('opens from saved names and saves the punch with an encrypted PIN, claiming nothing', async () => {
    const logs = (['log', 'info', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m));
    openKiosk();
    await makePunch('Clock in');
    const result = await screen.findByRole('status');
    expect(result).toHaveTextContent('Clock in saved on this tablet');
    expect(result).toHaveTextContent('Not checked yet');
    expect(screen.queryByText('Clocked in')).not.toBeInTheDocument();
    await waitFor(() => expect(syncText()).toHaveTextContent('Unsynced punches: 1'));

    const [punch] = await punchStore.list();
    expect(Object.keys(punch).sort()).toEqual(['action', 'encryptedPin', 'id', 'pinKeyId', 'punchedAt', 'staffId']);
    expect(punch).toMatchObject({ staffId: 'u-staff', action: 'in', pinKeyId: 'k1' });
    expect(JSON.stringify({ punch: { ...punch, id: '', punchedAt: '', encryptedPin: '' }, local: { ...localStorage, 'tm.kiosk.pinKey': '', 'tm.kiosk.syncedAt': '' } })).not.toContain(PIN);
    const sealed = Uint8Array.from(atob(punch.encryptedPin), (c) => c.charCodeAt(0));
    const opened = await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, privateKey, sealed);
    expect(new TextDecoder().decode(opened)).toBe(PIN);
    for (const log of logs) expect(JSON.stringify(log.mock.calls)).not.toContain(PIN);
  });

  it.each([
    ['a timeout', unreachable],
    ['a server error', () => { throw new ApiError(502, 'HTTP_ERROR', 'x'); }],
    ['a refusal that is not from our server', () => { throw new ApiError(403, 'HTTP_ERROR', 'x'); }],
    ['an answer in the wrong shape', () => ({ hello: 'wifi login' })],
  ])('asks In or Out and saves under the same id after %s', async (_name, fail) => {
    const { bodies } = openKiosk((req) => (req.path === '/kiosk/punch' ? fail() : undefined));
    await makePunch();
    expect(await screen.findByRole('heading', { name: 'Sam Staff, were you clocking in or out?' })).toBeInTheDocument();
    const [unanswered] = await punchStore.list();
    expect(unanswered.action).toBe('unknown');
    const enteredBy = Date.now();
    await new Promise((r) => setTimeout(r, 20));
    fireEvent.click(button('Clock out'));
    fireEvent.click(button('Clock out'));
    expect(await screen.findByText('Clock out saved on this tablet')).toBeInTheDocument();
    expect(await punchStore.count()).toBe(1);
    expect(Date.parse((await punchStore.list())[0].punchedAt)).toBeLessThanOrEqual(enteredBy);
    expect(JSON.stringify({ ...localStorage, 'tm.kiosk.pinKey': '', 'tm.kiosk.syncedAt': '' })).not.toContain(PIN);
    const [punch] = await punchStore.list();
    expect(punch).toEqual({ ...unanswered, action: 'out' });
    expect(bodies<{ id: string }>('/kiosk/punch').map((b) => b.id)).toEqual([punch.id]);
  });

  it('does not save a punch the server clearly refused', async () => {
    openKiosk((req) => {
      if (req.path === '/kiosk/punch') throw new ApiError(401, 'INVALID_PIN', 'x');
    });
    await makePunch();
    expect(await screen.findByRole('alert')).toHaveTextContent(/wrong pin/i);
    expect(await punchStore.count()).toBe(0);
  });

  it.each([
    ['there is no key', () => kioskCache.pinKey.clear()],
    ['storage fails', () => void vi.spyOn(punchStore, 'add').mockRejectedValue(new Error('full'))],
  ])('says plainly that the punch was not saved when %s', async (_name, breakIt) => {
    breakIt();
    openKiosk();
    await makePunch('Clock in');
    expect(await screen.findByText(/The punch for Sam Staff was NOT saved/)).toHaveTextContent(/tell the owner/);
    expect(screen.queryByText(/saved on this tablet$/)).not.toBeInTheDocument();
  });

  it('asks after the PIN when the connection drops while it is typed', async () => {
    const { bodies } = openKiosk(() => undefined);
    fireEvent.click(await screen.findByRole('button', { name: 'Sam Staff' }));
    act(() => void window.dispatchEvent(new Event('offline')));
    for (const d of PIN) fireEvent.click(button(d));
    fireEvent.click(button('Enter'));
    fireEvent.click(await screen.findByRole('button', { name: 'Clock in' }));
    expect(await screen.findByText('Clock in saved on this tablet')).toBeInTheDocument();
    expect(bodies('/kiosk/punch')).toHaveLength(0);
  });

  it('stops asking when the server is back before the PIN', async () => {
    let online = false;
    openKiosk(() => (online ? undefined : unreachable()));
    await waitFor(() => expect(syncText()).toHaveTextContent('No connection to the server'));
    fireEvent.click(await screen.findByRole('button', { name: 'Sam Staff' }));
    expect(button('Clock in')).toBeInTheDocument();
    online = true;
    act(() => void window.dispatchEvent(new Event('online')));
    expect(await screen.findByText('Enter your PIN to clock in or out.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clock in' })).not.toBeInTheDocument();
  });

  it('keeps the punch for the owner to check when nobody answers In or Out', async () => {
    const timers = vi.spyOn(globalThis, 'setTimeout');
    openKiosk((req) => (req.path === '/kiosk/punch' ? unreachable() : undefined));
    await makePunch();
    await screen.findByRole('heading', { name: /were you clocking in or out/ });
    // React shows the question first and starts its timer just after, so wait for the timer too.
    const giveUp = await waitFor(() => {
      const timer = timers.mock.calls.filter(([, ms]) => ms === ASK_MS).at(-1);
      expect(timer).toBeDefined();
      return timer![0] as () => void;
    });
    act(() => giveUp());
    expect(await screen.findByText('Punch saved for the owner to check')).toBeInTheDocument();
    expect(screen.queryByText(/not saved/i)).not.toBeInTheDocument();
    expect((await punchStore.list()).map((p) => p.action)).toEqual(['unknown']);
  });

  it('does not sync a punch while its question is showing, then sends the answer', async () => {
    const { bodies } = openKiosk((req) => (req.path === '/kiosk/punch' ? unreachable() : undefined));
    const syncs = () => bodies<SyncInput>('/kiosk/punches/sync');
    await makePunch();
    await screen.findByRole('heading', { name: /were you clocking in or out/ });
    const before = syncs().length;
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(syncs()).toHaveLength(before + 1));
    expect(syncs().at(-1)).toMatchObject({ pendingCount: 1, punches: [] });
    await waitFor(() => expect(syncText()).toHaveTextContent('Unsynced punches: 1'));

    fireEvent.click(button('Clock in'));
    await screen.findByText('Clock in saved on this tablet');
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(async () => expect(await punchStore.count()).toBe(0));
    expect(syncs().flatMap((b) => b.punches.map((p) => p.action))).toEqual(['in']);
  });

  it('sends the punch as unknown after a reload during the question', async () => {
    const first = openKiosk((req) => (req.path === '/kiosk/punch' ? unreachable() : undefined));
    await makePunch();
    await screen.findByRole('heading', { name: /were you clocking in or out/ });
    first.unmount();
    expect(await punchStore.count()).toBe(1);
    const { bodies } = openKiosk(() => undefined);
    await waitFor(async () => expect(await punchStore.count()).toBe(0));
    expect(bodies<SyncInput>('/kiosk/punches/sync').flatMap((b) => b.punches.map((p) => p.action))).toEqual(['unknown']);
  });

  it('says the owner will check it when the answer cannot be stored', async () => {
    vi.spyOn(punchStore, 'setAction').mockRejectedValue(new Error('full'));
    openKiosk((req) => (req.path === '/kiosk/punch' ? unreachable() : undefined));
    await makePunch();
    fireEvent.click(await screen.findByRole('button', { name: 'Clock in' }));
    expect(await screen.findByText('Punch saved for the owner to check')).toBeInTheDocument();
    expect((await punchStore.list())[0].action).toBe('unknown');
  });

  it('sends saved punches before a new one', async () => {
    await punchStore.add(saved(1));
    const order: string[] = [];
    let block = true;
    openKiosk((req) => {
      if (req.path === '/kiosk/punches/sync') {
        if (block) throw new ApiError(400, 'VALIDATION_ERROR', 'x');
        order.push('sync');
        return { received: (req.body as SyncInput).punches.map((p) => p.id) };
      }
      if (req.path === '/kiosk/punch') order.push('punch');
    });
    await waitFor(() => expect(syncText()).toHaveTextContent('Unsynced punches: 1'));
    block = false;
    await makePunch();
    expect(await screen.findByText('Clocked in')).toBeInTheDocument();
    expect(order).toEqual(['sync', 'punch']);
  });
});

describe('sync', () => {
  it('sends oldest first, 100 at a time, and says how many remain', async () => {
    for (let n = 229; n >= 0; n--) await punchStore.add(saved(n));
    const sent: SyncInput[] = [];
    const count = await sendSaved(
      apiWith((body) => {
        sent.push(body);
        return { received: body.punches.map((p) => p.id) };
      }),
    );
    expect(count).toBe(230);
    expect(sent.map((b) => [b.punches.length, b.pendingCount])).toEqual([[100, 130], [100, 30], [30, 0]]);
    expect(sent.flatMap((b) => b.punches.map((p) => p.id))).toEqual(Array.from({ length: 230 }, (_, n) => `p${n}`));
    expect(await punchStore.count()).toBe(0);
  });

  it('checks in with an empty request', async () => {
    const answer = vi.fn((_body: SyncInput) => ({ received: [] }));
    await sendSaved(apiWith(answer));
    expect(answer.mock.calls[0][0]).toEqual({ sentAt: expect.any(String), pendingCount: 0, punches: [] });
  });

  it('deletes only the ids in received', async () => {
    for (const n of [1, 2, 3]) await punchStore.add(saved(n));
    await sendSaved(apiWith(() => ({ received: ['p2', 'someone-else'] })));
    expect((await punchStore.list()).map((p) => p.id)).toEqual(['p1', 'p3']);
  });

  it.each([
    ['network', () => unreachable()],
    ['server', () => { throw new ApiError(500, 'INTERNAL', 'x'); }],
    ['revoked', () => { throw new ApiError(401, 'DEVICE_REVOKED', 'x'); }],
    ['unknown answer', () => undefined],
  ])('keeps every punch after an error (%s)', async (_name, answer) => {
    await punchStore.add(saved(1));
    await expect(sendSaved(apiWith(answer))).rejects.toThrow();
    expect(await punchStore.count()).toBe(1);
  });

  it('sends saved punches when the connection returns and applies them once', async () => {
    kioskCache.pinKey.clear();
    let online = true;
    openKiosk(() => (online ? undefined : unreachable()));
    await waitFor(() => expect(kioskCache.pinKey.get()).not.toBeNull());
    online = false;
    act(() => void window.dispatchEvent(new Event('offline')));
    await makePunch('Clock in');
    await screen.findByText('Clock in saved on this tablet');
    online = true;
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(syncText()).toHaveTextContent('Unsynced punches: 0'));
    expect(syncText()).not.toHaveTextContent('No connection');
    expect(await screen.findByText(/^since/)).toBeInTheDocument();
  });

  it('keeps punches through a revoked device and sends them after pairing again', async () => {
    await punchStore.add(saved(1));
    let revoked = true;
    const { bodies } = openKiosk((req) => {
      if (revoked && req.path.startsWith('/kiosk/')) throw new ApiError(401, 'DEVICE_REVOKED', 'x');
    });
    expect(await screen.findByText(/1 saved punch is still on this tablet/)).toBeInTheDocument();
    expect(kioskCache.staff.get()).toBeNull();
    revoked = false;
    fireEvent.change(screen.getByLabelText('Pairing code'), { target: { value: MOCK_KIOSK.pairingCode } });
    fireEvent.change(screen.getByLabelText('Tablet name'), { target: { value: 'Counter' } });
    fireEvent.click(button('Pair tablet'));
    await waitFor(async () => expect(await punchStore.count()).toBe(0));
    expect(bodies<SyncInput>('/kiosk/punches/sync').at(-1)!.punches.map((p) => p.id)).toEqual(['p1']);
  });

  it('saves the punch being made when the device turns out to be revoked', async () => {
    openKiosk((req) => {
      if (req.path === '/kiosk/punch') throw new ApiError(401, 'DEVICE_REVOKED', 'x');
    });
    await makePunch();
    fireEvent.click(await screen.findByRole('button', { name: 'Clock in' }));
    expect(await screen.findByRole('heading', { name: 'Pair this tablet' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/punch for Sam Staff is saved/);
    expect(await punchStore.count()).toBe(1);
  });
});

describe('warnings', () => {
  it.each([
    [SYNC_WARNING_MS + 60_000, true],
    [SYNC_WARNING_MS - 60_000, false],
  ])('after %i ms without a sync, warning shown: %s', async (age, shown) => {
    kioskCache.syncedAt.set(Date.now() - age);
    openKiosk();
    await waitFor(() => expect(syncText()).toHaveTextContent('No connection to the server'));
    expect(/not synced for more than 24 hours/.test(syncText().textContent!)).toBe(shown);
  });

  it.each([
    [true, false],
    [false, true],
  ])('persistent storage granted %s: warning shown %s', async (granted, shown) => {
    const persist = vi.fn(async () => granted);
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { storage: { persisted: async () => false, persist } }));
    openKiosk(() => undefined);
    await waitFor(() => expect(persist).toHaveBeenCalled());
    await act(async () => undefined);
    expect(/did not promise to keep/.test(syncText().textContent!)).toBe(shown);
    vi.unstubAllGlobals();
  });
});

describe('saved punch storage', () => {
  it('still works, with its punches, after a newer app version upgraded it', async () => {
    await punchStore.add(saved(1));
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 7);
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
      req.onerror = () => reject(req.error);
    });
    await punchStore.add(saved(2));
    expect((await punchStore.list()).map((p) => p.id)).toEqual(['p1', 'p2']);
  });

  it('changes only the action, and only of an unanswered punch', async () => {
    const unknown: SavedPunch = { ...saved(1), action: 'unknown' };
    await punchStore.add(unknown);
    expect(await punchStore.setAction('p1', 'out')).toBe(true);
    expect(await punchStore.setAction('p1', 'in')).toBe(false);
    expect(await punchStore.setAction('gone', 'in')).toBe(false);
    expect(await punchStore.list()).toEqual([{ ...unknown, action: 'out' }]);
  });

  it('never overwrites a saved punch', async () => {
    await punchStore.add(saved(1));
    await expect(punchStore.add({ ...saved(1), action: 'out' })).rejects.toBeTruthy();
    expect((await punchStore.list())[0].action).toBe('in');
  });
});
