import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '../../api';
import { MOCK_CREDENTIALS } from '../../api/mock';
import type { ApiRequest } from '../../api/transport';
import { renderAs } from '../../test/renderApp';
import { LOCKS_REFRESH_MS } from './LocksPage';

type Override = (req: ApiRequest) => unknown;
const owner = (page: string, override?: Override) => renderAs('u-owner', `/owner/${page}`, override);
const click = (name: string | RegExp) => userEvent.setup().click(screen.getByRole('button', { name }));
const type = async (label: string, text: string) => {
  const user = userEvent.setup();
  const box = screen.getByLabelText(label);
  await user.clear(box);
  await user.type(box, text);
};
const fails = (method: string, path: string, status: number, code: string): Override => (req) => {
  if (req.method === method && req.path === path) throw new ApiError(status, code, 'x');
};
const OWN = MOCK_CREDENTIALS.owner.password;

afterEach(() => vi.useRealTimers());

describe('locks', () => {
  const until = '2027-01-04T01:05:00Z';
  const locked = {
    tablets: [{ deviceId: 'd1', name: 'Counter', lockedUntil: until }],
    logins: [
      { userId: 'a', name: 'Ana', email: 'ana@x', scope: 'one_place', lockedUntil: '2027-01-04T01:15:00Z', wrongTries: 5 },
      { userId: 'b', name: 'Ben', email: 'ben@x', scope: 'everywhere', lockedUntil: until, wrongTries: 20 },
    ],
  };
  const list: Override = (req) => (req.path === '/locks' ? locked : undefined);

  it('says who is stopped, until when in Manila, and warns about an attack', async () => {
    owner('locks', list);
    const tablets = within(await screen.findByRole('region', { name: 'Locked tablets' }));
    expect(tablets.getByText(/locked for everyone/)).toBeInTheDocument();
    expect(tablets.getByText(/9:05.*AM/)).toBeInTheDocument();
    const logins = within(screen.getByRole('region', { name: 'Locked logins' }));
    expect(logins.getByText(/Locked for one place until 9:15.*AM/)).toBeInTheDocument();
    expect(logins.getByText(/Locked everywhere until 9:05.*AM/)).toBeInTheDocument();
    expect(logins.getByText('20')).toBeInTheDocument();
    expect(logins.getByText('This may be an attack.')).toBeInTheDocument();
  });

  it('unlocks at once and loads the list and record again', async () => {
    const { calls } = owner('locks', (req) => (req.path === '/locks/unlock' ? { unlocked: true } : list(req)));
    await screen.findByText('Counter');
    await click('Unlock Counter');
    expect(await screen.findByText('Counter is unlocked.')).toBeInTheDocument();
    await click('Unlock Ben');
    expect(await screen.findByText('Ben is unlocked.')).toBeInTheDocument();
    expect(calls('POST', '/locks/unlock').map((r) => r.body)).toEqual([{ deviceId: 'd1' }, { userId: 'b' }]);
    expect(calls('GET', '/unlocks')).toHaveLength(3);
  });

  it('says when the lock had already ended, without an error', async () => {
    owner('locks', (req) => (req.path === '/locks/unlock' ? { unlocked: false } : list(req)));
    await screen.findByText('Counter');
    await click('Unlock Counter');
    expect(await screen.findByText(/already unlocked/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not claim an unlock that failed', async () => {
    owner('locks', (req) => fails('POST', '/locks/unlock', 0, 'NETWORK_ERROR')(req) ?? list(req));
    await screen.findByText('Counter');
    await click('Unlock Counter');
    expect(await screen.findByRole('alert')).toHaveTextContent(/Cannot reach the server/);
    expect(screen.queryByText('Counter is unlocked.')).not.toBeInTheDocument();
  });

  it('never says "nothing is locked" when the list cannot load', async () => {
    let broken = true;
    owner('locks', (req) => (broken ? fails('GET', '/locks', 500, 'INTERNAL')(req) : undefined));
    expect(await screen.findByRole('alert')).toHaveTextContent(/something may be locked/);
    expect(screen.queryByText(/No tablet is locked/)).not.toBeInTheDocument();
    broken = false;
    await click('Try again');
    expect(await screen.findByText('No tablet is locked.')).toBeInTheDocument();
  });

  it('keeps the list up to date by itself', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let now: unknown = locked;
    owner('locks', (req) => (req.path === '/locks' ? now : undefined));
    await screen.findByText('Counter');
    now = { tablets: [], logins: [] };
    act(() => void vi.advanceTimersByTime(LOCKS_REFRESH_MS));
    expect(await screen.findByText('No tablet is locked.')).toBeInTheDocument();
  });

  it('shows who unlocked what, newest first', async () => {
    owner('locks', (req) =>
      req.path === '/unlocks'
        ? [
            { at: '2027-01-04T01:03:00Z', by: 'Liza', kind: 'tablet', name: 'Counter' },
            { at: '2027-01-05T01:03:00Z', by: 'Marco', kind: 'login', name: 'Ana' },
          ]
        : undefined,
    );
    const rows = within(await screen.findByRole('region', { name: 'Unlock record' }));
    await rows.findByText('Tablet Counter');
    expect(rows.getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual([
      expect.stringMatching(/Jan 5, 2027.*9:03.*MarcoLogin of Ana/),
      expect.stringMatching(/Jan 4, 2027.*9:03.*LizaTablet Counter/),
    ]);
  });
});

describe('owners', () => {
  async function fillInvite(over: Record<string, string> = {}) {
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Add co-owner' }));
    const values = { Name: 'Pat', Email: 'pat@cafe.test', 'Email again': 'PAT@cafe.test', 'Your own password': OWN, ...over };
    for (const [label, text] of Object.entries(values)) await type(label, text);
  }

  it('marks who is who, and gives a co-owner no controls', async () => {
    renderAs('u-owner2', '/owner/owners');
    const list = within(await screen.findByRole('region', { name: 'Owner accounts' }));
    expect(await list.findByText('Main owner')).toBeInTheDocument();
    expect(list.getByText('Co-owner')).toBeInTheDocument();
    expect(list.getByText('Invited')).toBeInTheDocument();
    expect(list.getByText(/Only the main owner can/)).toBeInTheDocument();
    expect(list.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add co-owner' })).not.toBeInTheDocument();
  });

  it('shows the link and code once, then cancels the invitation', async () => {
    const { calls } = owner('owners');
    await fillInvite();
    await click('Make invitation');
    const made = within(await screen.findByRole('region', { name: 'Invitation for Pat' }));
    expect(made.getByLabelText('Link')).toHaveDisplayValue(/^http.*\/join-owner#[0-9a-f-]{36}$/);
    expect(made.getByText(/^\d{6}$/)).toBeInTheDocument();
    expect(made.getByText(/Tell the code by phone/)).toBeInTheDocument();
    expect(calls('POST', '/owner-invitations')[0].body).toEqual({ name: 'Pat', email: 'pat@cafe.test', password: OWN });
    expect(JSON.stringify({ ...localStorage })).not.toContain((made.getByLabelText('Link') as HTMLTextAreaElement).value.split('#')[1]);

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Cancel invitation for Pat' }));
    expect(await screen.findByText(/invitation for Pat was cancelled/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Invitation for Pat' })).not.toBeInTheDocument();
    expect(await screen.findByText('Invitation cancelled')).toBeInTheDocument();
  });

  it('makes no invitation when the emails differ', async () => {
    const { calls } = owner('owners');
    await fillInvite({ 'Email again': 'pta@cafe.test' });
    await click('Make invitation');
    expect(screen.getByRole('alert')).toHaveTextContent(/two emails are different/);
    expect(calls('POST', '/owner-invitations')).toHaveLength(0);
  });

  it.each([
    [400, 'INVALID_CURRENT_PASSWORD', /own password is wrong. No invitation/],
    [429, 'TOO_MANY_ATTEMPTS', /Wait 15 minutes/],
    [409, 'EMAIL_TAKEN', /already uses this email/],
    [409, 'OWNER_REMOVED', /Restore them/],
    [0, 'NETWORK_ERROR', /do not know if the invitation was made/],
  ])('explains %s %s, forgets the password and shows no link', async (status, code, text) => {
    owner('owners', fails('POST', '/owner-invitations', status, code));
    await fillInvite();
    await click('Make invitation');
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.getByLabelText('Your own password')).toHaveValue('');
    expect(screen.getByLabelText('Email')).toHaveValue('pat@cafe.test');
    expect(screen.queryByRole('region', { name: /Invitation for/ })).not.toBeInTheDocument();
  });

  it('removes and restores a co-owner with the password and their email', async () => {
    owner('owners');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Remove Marco Coowner' }));
    const form = within(screen.getByRole('form', { name: 'Remove Marco Coowner' }));
    expect(form.getByText(/staff passwords and PINs they know/)).toBeInTheDocument();
    expect(form.getByText(/tablets they paired/)).toBeInTheDocument();
    expect(form.getByText(/Telegram alerts/)).toBeInTheDocument();
    const submit = (verb: string) =>
      userEvent.setup().click(within(screen.getByRole('form')).getByRole('button', { name: `${verb} Marco Coowner` }));
    await type('Type the email of Marco Coowner', 'marko@cafe.test');
    await type('Your own password', OWN);
    await submit('Remove');
    expect(await screen.findByRole('alert')).toHaveTextContent(/not this person’s email. Nothing was changed/);
    await type('Type the email of Marco Coowner', 'marco@cafe.test');
    await type('Your own password', OWN);
    await submit('Remove');
    expect(await screen.findByText(/was removed and logged out everywhere/)).toBeInTheDocument();

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Restore Marco Coowner' }));
    expect(screen.getByText(/reset it first with the server command/)).toBeInTheDocument();
    await type('Type the email of Marco Coowner', 'marco@cafe.test');
    await type('Your own password', OWN);
    await submit('Restore');
    expect(await screen.findByText(/is a co-owner again/)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Remove Marco Coowner' })).toBeInTheDocument();
  });

  it('says so when the invited person accepted first', async () => {
    owner('owners', fails('DELETE', '/owner-invitations/inv-nina', 409, 'ALREADY_DECIDED'));
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Cancel invitation for Nina New' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/now a co-owner/);
  });
});

describe('new employees', () => {
  const dina = async () => {
    const title = await screen.findByText(/^Dina Dizon.*sent/);
    await userEvent.setup().click(title);
    return within(screen.getByRole('region', { name: 'Waiting for approval' }));
  };

  it('counts the waiting people on the dashboard', async () => {
    owner('dashboard');
    expect(await screen.findByRole('link', { name: 'New employees 1' })).toHaveAttribute('href', '/owner/new-employees');
  });

  it('makes a link shown once, and cancels it', async () => {
    const { calls } = owner('new-employees');
    await screen.findByText('Evening barista');
    await type('Label (optional), such as “Dina, barista”', 'Ed');
    await click('Make link');
    expect(await screen.findByLabelText('Link for Ed')).toHaveDisplayValue(/^http.*\/join#[0-9a-f-]{36}$/);
    expect(calls('POST', '/employee-links')[0].body).toEqual({ label: 'Ed' });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Cancel link for Ed' }));
    expect(await screen.findByText(/link was cancelled/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Link for Ed')).not.toBeInTheDocument();
  });

  it('explains a link that could not be confirmed, and one filled in before the cancel', async () => {
    owner('new-employees', (req) => {
      fails('POST', '/employee-links', 0, 'NETWORK_ERROR')(req);
      fails('DELETE', '/employee-links/l-open', 409, 'ALREADY_DECIDED')(req);
    });
    await screen.findByText('Evening barista');
    await click('Make link');
    expect(await screen.findByRole('alert')).toHaveTextContent(/do not know if the link was made/);
    await click('Cancel link for Evening barista');
    expect(await screen.findByText(/already filled in/)).toBeInTheDocument();
  });

  it('names what is missing, then approves with the rate in centavos', async () => {
    const { calls } = owner('new-employees');
    const waiting = await dina();
    expect(waiting.getByText('8 Rizal Ave, Quezon City')).toBeInTheDocument();
    expect(waiting.getByText('Set by the person, not shown')).toBeInTheDocument();
    expect(waiting.getByText(/really the person you sent the link to/)).toBeInTheDocument();
    await type('Position', 'Barista');
    await click('Approve Dina Dizon');
    expect(waiting.getByRole('alert')).toHaveTextContent(/start date, employment type, daily rate/);
    expect(calls('POST', '/applications')).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2027-01-16' } });
    await userEvent.setup().selectOptions(screen.getByLabelText('Employment type'), 'probationary');
    await type('Daily rate (₱)', '600');
    await click('Approve Dina Dizon');
    expect(await screen.findByText(/Dina Dizon is approved/)).toBeInTheDocument();
    expect(calls('POST', '/applications/l-dina/approve')[0].body).toEqual({
      position: 'Barista',
      startDate: '2027-01-16',
      employmentType: 'probationary',
      dailyRate: 60000,
    });
    expect(await screen.findByText('Nobody is waiting.')).toBeInTheDocument();
  });

  it('rejects only after the warning about erasing', async () => {
    const { calls } = owner('new-employees');
    const waiting = await dina();
    await click('Reject Dina Dizon');
    expect(waiting.getByText(/are erased and cannot be brought back/)).toBeInTheDocument();
    expect(calls('POST', '/applications')).toHaveLength(0);
    await click('Yes, reject and erase');
    expect(await screen.findByText(/Dina Dizon was rejected/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('8 Rizal Ave, Quezon City')).not.toBeInTheDocument());
  });

  it.each([
    [409, 'EMAIL_TAKEN', /still waiting/],
    [409, 'ALREADY_DECIDED', /already decided/],
    [500, 'INTERNAL', /do not know if this was saved/],
  ])('explains %s %s without claiming success', async (status, code, text) => {
    owner('new-employees', fails('POST', '/applications/l-dina/reject', status, code));
    await dina();
    await click('Reject Dina Dizon');
    await click('Yes, reject and erase');
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByText(/was rejected/)).not.toBeInTheDocument();
  });
});

describe('personal details', () => {
  const manage = async (name: string) =>
    userEvent.setup().click(await screen.findByRole('button', { name: `Manage ${name}` }));

  it('shows "not set" for earlier staff, checks a phone and saves', async () => {
    const { calls } = owner('staff');
    await manage('Bea Barista');
    const form = within(await screen.findByRole('form', { name: 'Personal details' }));
    expect(form.getByLabelText('Phone')).toHaveAttribute('placeholder', 'Not set');
    await type('Phone', '123');
    await userEvent.setup().click(form.getByRole('button', { name: 'Save personal details' }));
    expect(form.getByLabelText('Phone')).toHaveAccessibleDescription(/at least 7 digits.*at most 20 characters/);
    expect(calls('PUT', '/staff')).toHaveLength(0);
    await type('Phone', '0917 555 0000');
    await userEvent.setup().click(form.getByRole('button', { name: 'Save personal details' }));
    expect(await screen.findByText('Personal details saved for Bea Barista.')).toBeInTheDocument();
    expect(calls('PUT', '/staff/u-staff2/personal')[0].body).toEqual({
      phone: '0917 555 0000',
      address: null,
      emergencyName: null,
      emergencyPhone: null,
    });
  });

  it('shows no empty form when loading fails, so nothing is wiped', async () => {
    owner('staff', fails('GET', '/staff/u-staff/personal', 500, 'INTERNAL'));
    await manage('Sam Staff');
    expect(await screen.findByRole('button', { name: 'Load personal details again' })).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Personal details' })).not.toBeInTheDocument();
  });

  it('lets staff see only their own, without editing', async () => {
    const { calls } = renderAs('u-staff', '/staff/details');
    expect(await screen.findByText('12 Mabini St, Manila')).toBeInTheDocument();
    expect(screen.getByText(/Ask an owner to correct them/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(calls('GET', '/me/personal')).toHaveLength(1);
  });

  it('shows "Not set" to staff without details', async () => {
    renderAs('u-staff2', '/staff/details');
    expect(await screen.findAllByText('Not set')).toHaveLength(4);
  });
});
