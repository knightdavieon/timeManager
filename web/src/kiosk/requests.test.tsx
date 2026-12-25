import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../App';
import { ApiError } from '../api';
import { createMockTransport, MOCK_KIOSK } from '../api/mock';
import type { ApiRequest, Transport } from '../api/transport';
import { addDays, manilaDay, manilaToUtc } from '../time';
import { deviceTokenStore } from './deviceTokenStore';
import { PIN_IDLE_MS } from './PinPad';
import { punchStore } from './punchStore';
import { FORM_IDLE_MS, SENT_MS } from './RequestFlow';

// 10:00 AM in Manila on Dec 20.
const NOW = new Date('2026-12-20T02:00:00.000Z');

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function openKiosk(override?: (req: ApiRequest) => unknown) {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  deviceTokenStore.set(MOCK_KIOSK.deviceToken);
  const mock = createMockTransport({ delayMs: 0, seedActivity: false });
  const transport = vi.fn<Transport>(async (req) => (await override?.(req)) ?? mock(req));
  const view = render(
    <MemoryRouter initialEntries={['/kiosk']}>
      <App transport={transport} />
    </MemoryRouter>,
  );
  await screen.findByRole('button', { name: 'Sam Staff' });
  const bodies = (path: string) => transport.mock.calls.map(([r]) => r).filter((r) => r.path === path).map((r) => r.body);
  return { ...view, bodies };
}

const button = (name: string) => screen.getByRole('button', { name });
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const next = () => fireEvent.click(button('Next: enter PIN'));

function fillCorrection(values: { day?: string; start?: string; end?: string; reason?: string } = {}) {
  fireEvent.click(button('Fix my hours'));
  fill('Your name', 'u-staff');
  fill('Day you started work', values.day ?? '2026-12-18');
  fill('Clock in', values.start ?? '08:00');
  fill('Clock out', values.end ?? '16:30');
  fill('Reason', values.reason ?? ' Forgot to clock out ');
}

function typePin(pin = '1234') {
  for (const d of pin) fireEvent.click(button(d));
  fireEvent.click(button('Enter'));
}

const failing = (path: string, status: number, code: string) => (req: ApiRequest) => {
  if (req.path === path) throw new ApiError(status, code, 'raw server text');
};

describe('kiosk correction request', () => {
  it('sends Manila times as UTC with the PIN, and stores nothing on the tablet', async () => {
    const { bodies, container } = await openKiosk();
    fillCorrection();
    next();
    expect(screen.getByText(/Enter your PIN to send this request: Fri, Dec 18, 8:00/)).toBeInTheDocument();
    typePin();
    expect(await screen.findByRole('status')).toHaveTextContent('Request sent');
    expect(bodies('/kiosk/corrections')).toEqual([
      {
        staffId: 'u-staff',
        pin: '1234',
        date: '2026-12-18',
        clockIn: '2026-12-18T00:00:00.000Z',
        clockOut: '2026-12-18T08:30:00.000Z',
        reason: 'Forgot to clock out',
      },
    ]);
    expect(await punchStore.count()).toBe(0);
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/1234|Forgot/);
    expect(container.innerHTML).not.toContain('1234');
  });

  it('puts an earlier clock out on the next day', async () => {
    const { bodies } = await openKiosk();
    fillCorrection({ start: '22:00', end: '02:00' });
    expect(screen.getByText(/clock out is on the next day/)).toBeInTheDocument();
    next();
    typePin();
    await screen.findByText('Request sent');
    expect(bodies('/kiosk/corrections')[0]).toMatchObject({
      date: '2026-12-18',
      clockIn: manilaToUtc('2026-12-18', '22:00'),
      clockOut: manilaToUtc('2026-12-19', '02:00'),
    });
  });

  it.each([
    [{ day: '' }, /Choose the day/],
    [{ end: '' }, /Enter both/],
    [{ end: '08:00' }, /must be different/],
    [{ day: '2026-12-20', end: '11:00' }, /not happened yet/],
    [{ reason: '   ' }, /short reason/],
  ])('asks to fix %o before the PIN', async (values, message) => {
    await openKiosk();
    fillCorrection(values);
    next();
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByRole('button', { name: 'Enter' })).not.toBeInTheDocument();
  });

  it('stays on the PIN pad after a wrong PIN and allows a retry', async () => {
    await openKiosk();
    fillCorrection();
    next();
    typePin('9999');
    expect(await screen.findByRole('alert')).toHaveTextContent(/wrong pin/i);
    expect(screen.getByRole('img', { name: '0 digits entered' })).toBeInTheDocument();
    typePin();
    expect(await screen.findByText('Request sent')).toBeInTheDocument();
  });

  it('shares the lockout with punching', async () => {
    await openKiosk();
    fillCorrection();
    next();
    for (let i = 0; i < 5; i++) {
      typePin('9999');
      await waitFor(() => expect(button('1')).toBeEnabled());
    }
    fireEvent.click(button('Back to the form'));
    fireEvent.click(button('Back to names'));
    fireEvent.click(button('Sam Staff'));
    typePin();
    expect(await screen.findByRole('alert')).toHaveTextContent(/too many wrong pins/i);
  });

  it('explains a day outside the pay period and keeps what was typed', async () => {
    await openKiosk();
    fillCorrection({ day: '2026-12-10' });
    next();
    typePin();
    expect(await screen.findByRole('alert')).toHaveTextContent(/not in the current pay period/);
    expect(screen.getByLabelText('Reason')).toHaveValue(' Forgot to clock out ');
  });
});

describe('kiosk leave request', () => {
  it('sends the dates and reason', async () => {
    const { bodies } = await openKiosk();
    fireEvent.click(button('Ask for leave'));
    fill('Your name', 'u-staff2');
    fill('First day', '2026-12-28');
    fill('Last day (included)', '2026-12-27');
    fill('Reason', 'Family');
    next();
    expect(screen.getByRole('alert')).toHaveTextContent(/must not be before/);
    fill('Last day (included)', '2026-12-29');
    next();
    typePin('5678');
    expect(await screen.findByRole('status')).toHaveTextContent(/Request sent.*Dec 28 to .*Dec 29/);
    expect(bodies('/kiosk/leave')).toEqual([
      { staffId: 'u-staff2', pin: '5678', fromDate: '2026-12-28', toDate: '2026-12-29', reason: 'Family' },
    ]);
  });
});

describe('kiosk requests and the connection', () => {
  it('says they need internet and cannot be started offline', async () => {
    await openKiosk();
    act(() => void window.dispatchEvent(new Event('offline')));
    expect(screen.getByText(/need an internet connection/)).toBeInTheDocument();
    expect(button('Fix my hours')).toBeDisabled();
    expect(button('Ask for leave')).toBeDisabled();
  });

  it('sends nothing when the connection drops while the PIN is typed', async () => {
    const { bodies } = await openKiosk();
    fillCorrection();
    next();
    act(() => void window.dispatchEvent(new Event('offline')));
    typePin();
    expect(await screen.findByText(/No internet connection, so this request cannot be sent/)).toBeInTheDocument();
    expect(screen.getByText(/The request was not sent/)).toBeInTheDocument();
    expect(button('Next: enter PIN')).toBeDisabled();
    expect(bodies('/kiosk/corrections')).toHaveLength(0);
    expect(await punchStore.count()).toBe(0);
  });

  it.each([
    ['a timeout', () => { throw new ApiError(0, 'NETWORK_ERROR', 'x'); }],
    ['a server error', () => { throw new ApiError(500, 'INTERNAL', 'x'); }],
    ['an answer in the wrong shape', () => ({ hello: 'wifi login' })],
  ])('does not claim success or failure after %s, and does not resend', async (_name, answer) => {
    const { bodies } = await openKiosk((req) => (req.path === '/kiosk/corrections' ? answer() : undefined));
    fillCorrection();
    next();
    typePin();
    const result = await screen.findByRole('status');
    expect(result).toHaveTextContent('Request not confirmed');
    expect(result).toHaveTextContent(/Ask the owner before you send it again/);
    expect(bodies('/kiosk/corrections')).toHaveLength(1);
    expect(await punchStore.count()).toBe(0);
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/1234|Forgot/);
  });

  it('returns to pairing when the tablet was revoked, saying the request was not sent', async () => {
    await openKiosk(failing('/kiosk/corrections', 401, 'DEVICE_REVOKED'));
    fillCorrection();
    next();
    typePin();
    expect(await screen.findByRole('heading', { name: 'Pair this tablet' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/request for Sam Staff was NOT sent/);
  });
});

it('clears a form, PIN pad or result that was left open', async () => {
  vi.useFakeTimers();
  deviceTokenStore.set(MOCK_KIOSK.deviceToken);
  render(
    <MemoryRouter initialEntries={['/kiosk']}>
      <App transport={createMockTransport({ delayMs: 0, seedActivity: false })} />
    </MemoryRouter>,
  );
  const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  await tick(0);
  const names = () => screen.queryByRole('heading', { name: 'Who are you?' });
  const today = manilaDay(new Date());
  const fillLeave = () => {
    fireEvent.click(button('Ask for leave'));
    fill('Your name', 'u-staff');
    fill('First day', today);
    fill('Last day (included)', addDays(today, 1));
    fill('Reason', 'Private');
    next();
  };
  fillLeave();
  await tick(PIN_IDLE_MS);
  expect(screen.getByRole('heading', { name: 'Ask for leave' })).toBeInTheDocument();
  await tick(FORM_IDLE_MS);
  expect(names()).toBeInTheDocument();
  fireEvent.click(button('Ask for leave'));
  expect(screen.getByLabelText('Reason')).toHaveValue('');
  fireEvent.click(button('Back to names'));

  fillLeave();
  typePin();
  await tick(100);
  expect(screen.getByText('Request sent')).toBeInTheDocument();
  await tick(SENT_MS);
  expect(names()).toBeInTheDocument();
});
