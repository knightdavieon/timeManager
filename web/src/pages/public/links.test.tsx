import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../../App';
import { ApiError, type JoinInput } from '../../api';
import { createMockTransport } from '../../api/mock';
import { MOCK_LINKS } from '../../api/mockPeople';
import type { ApiRequest, Transport } from '../../api/transport';
import { tokenStore } from '../../auth/tokenStore';
import { cafeName } from '../../cafeName';

/** Opens a page in mock mode. `override` may answer or throw; undefined falls through to the mock. */
function open(path: string, override?: (req: ApiRequest) => unknown) {
  const mock = createMockTransport({ delayMs: 0 });
  const transport = vi.fn<Transport>(async (req) => (await override?.(req)) ?? mock(req));
  render(
    <MemoryRouter initialEntries={[path]}>
      <App transport={transport} />
    </MemoryRouter>,
  );
  const sent = (route: string) => transport.mock.calls.map(([r]) => r).filter((r) => r.path === route);
  return { sent, mock, transport };
}

const JOIN = `/join#${MOCK_LINKS.join}`;
const DETAILS = {
  Name: '<b>Ed</b> New',
  Email: 'ed@cafe.test',
  Phone: '0917 555 0000',
  Address: '1 Street',
  'Emergency contact name': 'Mum',
  'Emergency contact phone': '+63 2 555 000',
};
const SECRETS = {
  'Password (at least 8 characters)': 'edward12',
  'Password again': 'edward12',
  'PIN for the cafe tablet (4 to 6 digits)': '9876',
  'PIN again': '9876',
};

async function fill(values: Record<string, string>) {
  const user = userEvent.setup();
  for (const [label, text] of Object.entries(values)) {
    const box = await screen.findByLabelText(label);
    await user.clear(box);
    if (text) await user.type(box, text);
  }
  return user;
}
const send = () => userEvent.setup().click(screen.getByRole('button', { name: 'Send' }));
const offline = () => new ApiError(0, 'NETWORK_ERROR', 'x');

afterEach(() => vi.unstubAllEnvs());

describe('new employee form', () => {
  it('sends the form once and says what happens next, without touching a session on this phone', async () => {
    tokenStore.set('mock-token-u-staff');
    const log = vi.spyOn(console, 'log');
    const { sent, mock, transport } = open(JOIN);
    await fill({ ...DETAILS, ...SECRETS });
    await send();
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Sent. The owner will check your details. You cannot clock in yet.',
    );
    const body = sent('/join')[0].body as JoinInput;
    expect(body).toEqual({
      token: MOCK_LINKS.join,
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      name: '<b>Ed</b> New',
      email: 'ed@cafe.test',
      password: 'edward12',
      pin: '9876',
      phone: '0917 555 0000',
      address: '1 Street',
      emergencyName: 'Mum',
      emergencyPhone: '+63 2 555 000',
    });
    expect(transport.mock.calls.every(([r]) => !r.token && !r.path.includes(MOCK_LINKS.join))).toBe(true);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/demo-join|edward12/);
    expect(log).not.toHaveBeenCalled();
    expect(tokenStore.get()).toBe('mock-token-u-staff');
    await expect(mock({ method: 'GET', path: '/applications', token: 'mock-token-u-owner' })).resolves.toHaveLength(2);
  });

  it('names each problem at its field, sends nothing and keeps all but the password and PIN', async () => {
    const { sent } = open(JOIN);
    await fill({
      ...DETAILS,
      'Emergency contact phone': '',
      ...SECRETS,
      'Password (at least 8 characters)': 'seven77',
      'PIN for the cafe tablet (4 to 6 digits)': '123',
    });
    await send();
    expect(screen.getByLabelText('Emergency contact phone')).toHaveAccessibleDescription(/emergency contact phone/);
    expect(screen.getByLabelText(/^Password \(/)).toHaveAccessibleDescription('Use at least 8 characters.');
    expect(screen.getByLabelText(/^PIN for/)).toHaveAccessibleDescription('Use 4 to 6 digits.');
    expect(screen.getByLabelText('Name')).toHaveValue(DETAILS.Name);
    for (const label of Object.keys(SECRETS)) expect(screen.getByLabelText(label)).toHaveValue('');
    expect(screen.getByLabelText('Emergency contact phone')).toHaveFocus();
    expect(sent('/join')).toHaveLength(0);

    await fill({ 'Emergency contact phone': '555 0000', ...SECRETS, 'Password again': 'edward13', 'PIN again': '9875' });
    await send();
    expect(screen.getByLabelText('Password again')).toHaveAccessibleDescription('The two passwords are different.');
    expect(screen.getByLabelText('PIN again')).toHaveAccessibleDescription('The two PINs are different.');
    expect(sent('/join')).toHaveLength(0);
  });

  it('repeats the same id after a lost answer, and a new one when the form changed', async () => {
    let fail = 2;
    const { sent, mock } = open(JOIN, async (req) => {
      if (req.path !== '/join' || fail-- <= 0) return undefined;
      // The first one arrives, but its answer is lost.
      if (fail === 1) await mock(req);
      throw offline();
    });
    await fill({ ...DETAILS, ...SECRETS });
    await send();
    expect(await screen.findByRole('alert')).toHaveTextContent(/do not know yet.*saved only once/);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Password again')).toHaveValue('edward12');
    await send();
    await waitFor(() => expect(sent('/join')).toHaveLength(2));
    await screen.findByRole('alert');
    const ids = () => sent('/join').map((r) => (r.body as JoinInput).requestId);
    expect(ids()[1]).toBe(ids()[0]);

    // Saying "sent" here would be untrue: the server has the earlier address.
    await fill({ Address: '2 Street' });
    await send();
    expect(await screen.findByText(/form for this link was already sent/)).toBeInTheDocument();
    expect(screen.getByText('What you typed just now was not saved.')).toBeInTheDocument();
    expect(ids()[2]).not.toBe(ids()[0]);
  });

  it('sends once when tapped twice on a slow connection', async () => {
    let answer = () => {};
    const { sent } = open(JOIN, (req) =>
      req.path === '/join' ? new Promise<object>((resolve) => (answer = () => resolve({}))) : undefined,
    );
    const user = await fill({ ...DETAILS, ...SECRETS });
    await user.dblClick(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('button', { name: 'Sending…' })).toBeDisabled();
    expect(screen.queryByText(/^Sent\./)).not.toBeInTheDocument();
    answer();
    expect(await screen.findByText(/^Sent\./)).toBeInTheDocument();
    expect(sent('/join')).toHaveLength(1);
  });

  it('asks for another email without saying whose it is, and the link still works', async () => {
    open(JOIN);
    await fill({ ...DETAILS, ...SECRETS, Email: 'staff@cafe.test' });
    await send();
    await waitFor(() =>
      expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(
        'This email cannot be used here. Use another one or ask the owner.',
      ),
    );
    await fill({ Email: 'ed@cafe.test', ...SECRETS });
    await send();
    expect(await screen.findByText(/^Sent\./)).toBeInTheDocument();
  });

  it('says why when the link is cancelled while filling in the form', async () => {
    open(JOIN, (req) => {
      if (req.path === '/join') throw new ApiError(410, 'LINK_CANCELLED', 'x');
    });
    await fill({ ...DETAILS, ...SECRETS });
    await send();
    expect(await screen.findByRole('alert')).toHaveTextContent(/cancelled/);
    expect(screen.getByText('What you typed just now was not saved.')).toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });

  it.each([
    ['/join#demo-sent', /already sent/],
    ['/join#made-up', /not valid/],
    ['/join', /not valid/],
  ])('shows no form and no details for %s', async (path, text) => {
    open(path);
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/Dina/);
  });

  it.each([
    ['LINK_EXPIRED', 410, /expired/],
    ['TOO_MANY_ATTEMPTS', 429, /Wait 15 minutes/],
  ])('explains %s', async (code, status, text) => {
    open(JOIN, (req) => {
      if (req.path === '/links/check') throw new ApiError(status, code, 'x');
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
  });

  it('can check the link again after a lost connection', async () => {
    let broken = true;
    open(JOIN, (req) => {
      if (broken && req.path === '/links/check') throw offline();
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be checked/);
    broken = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('form', { name: 'Your details' })).toBeInTheDocument();
  });

  it('puts the cafe’s name in the privacy text, and never brackets', async () => {
    vi.stubEnv('VITE_CAFE_LEGAL_NAME', 'Liza Coffee Inc.');
    open(JOIN);
    expect(await screen.findByText(/^Liza Coffee Inc\. uses these details to set up your account/)).toBeInTheDocument();
    for (const name of [undefined, '', '  ', '[Café legal name]']) expect(cafeName(name || '')).toBe('This cafe');
  });
});

describe('co-owner invitation', () => {
  const OWNER = `/join-owner#${MOCK_LINKS.owner}`;
  const right = {
    Email: MOCK_LINKS.ownerEmail,
    '6-digit code': MOCK_LINKS.ownerCode,
    'Your new password (at least 8 characters)': 'nina-chose',
  };
  const accept = () => userEvent.setup().click(screen.getByRole('button', { name: 'Accept' }));

  it('shows no email, explains a wrong code, then accepts', async () => {
    const { sent } = open(OWNER);
    await screen.findByRole('form', { name: 'Accept the invitation' });
    expect(document.body).not.toHaveTextContent(/nina/i);
    await fill({ ...right, '6-digit code': '111111' });
    await accept();
    expect(await screen.findByRole('alert')).toHaveTextContent(/email or the code is not right/);
    await fill({ '6-digit code': MOCK_LINKS.ownerCode });
    await accept();
    expect(await screen.findByRole('status')).toHaveTextContent('You are now a co-owner.');
    expect(sent('/owner-invitations/accept')[1].body).toEqual({
      token: MOCK_LINKS.owner,
      email: MOCK_LINKS.ownerEmail,
      code: MOCK_LINKS.ownerCode,
      password: 'nina-chose',
    });
  });

  it('claims nothing after a lost answer, and then says the link was used', async () => {
    let lost = true;
    const { mock } = open(OWNER, async (req) => {
      if (!lost || req.path !== '/owner-invitations/accept') return undefined;
      lost = false;
      await mock(req);
      throw offline();
    });
    await fill(right);
    await accept();
    expect(await screen.findByRole('alert')).toHaveTextContent(/do not know yet/);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await accept();
    expect(await screen.findByText(/already been used. If you used it, log in/)).toBeInTheDocument();
  });

  it('checks the code and password before sending', async () => {
    const { sent } = open(OWNER);
    await fill({ ...right, '6-digit code': '12' });
    await accept();
    expect(screen.getByRole('alert')).toHaveTextContent(/6-digit code/);
    await fill({ ...right, 'Your new password (at least 8 characters)': 'short' });
    await accept();
    expect(screen.getByRole('alert')).toHaveTextContent(/at least 8/);
    expect(sent('/owner-invitations/accept')).toHaveLength(0);
  });
});

it('tells someone waiting for approval to wait, and only with the right password', async () => {
  open('/login');
  await fill({ Email: 'dina@cafe.test', Password: 'wrong-one' });
  await userEvent.setup().click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password.');
  await fill({ Password: 'dina1234' });
  await userEvent.setup().click(screen.getByRole('button', { name: 'Log in' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/not approved your account yet/));
  expect(tokenStore.get()).toBeNull();
});
