import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App';
import { createMockTransport, MOCK_CREDENTIALS } from './api/mock';
import { tokenStore } from './auth/tokenStore';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App transport={createMockTransport({ delayMs: 0 })} />
    </MemoryRouter>,
  );
}

async function logIn(email: string, password: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', { name: 'Log in' }));
}

describe('login and role routing', () => {
  it('sends anonymous users to the login page', async () => {
    renderAt('/owner');
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeInTheDocument();
  });

  it('owner lands on the owner dashboard', async () => {
    renderAt('/');
    await logIn(MOCK_CREDENTIALS.owner.email, MOCK_CREDENTIALS.owner.password);
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Timesheet' })).toBeInTheDocument();
  });

  it('groups the owner menu, and opens and closes it on a phone', async () => {
    tokenStore.set('mock-token-u-owner');
    renderAt('/owner');
    const user = userEvent.setup();
    const menu = await screen.findByRole('button', { name: 'Menu' });
    const groups = within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('group');
    expect(
      groups.map((g) => [g.getAttribute('aria-label'), ...within(g).getAllByRole('link').map((l) => l.textContent)]),
    ).toEqual([
      ['Overview', 'Dashboard'],
      ['Time', 'Timesheet', 'Punch issues', 'Requests'],
      ['Schedule', 'Shifts', 'Bulk'],
      ['Pay', 'Payroll', 'Pay settings'],
      ['Team', 'Staff', 'New employees', 'Documents', 'Owners'],
      ['Settings', 'Devices', 'Locks', 'Logo', 'Change password'],
    ]);
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    await user.click(menu);
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    await user.click(screen.getByRole('link', { name: 'Shifts' }));
    expect(await screen.findByRole('heading', { name: 'Shifts' })).toBeInTheDocument();
    expect(menu).toHaveAttribute('aria-expanded', 'false');
  });

  it('staff lands on staff home', async () => {
    renderAt('/login');
    await logIn(MOCK_CREDENTIALS.staff.email, MOCK_CREDENTIALS.staff.password);
    expect(await screen.findByRole('heading', { name: 'My shifts' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Timesheet' })).not.toBeInTheDocument();
  });

  it.each(['dashboard', 'shifts', 'timesheet', 'timesheet/print', 'staff', 'documents', 'documents/signed/u-staff/sig-1', 'devices', 'locks', 'owners', 'new-employees', 'password'])('staff cannot open /owner/%s', async (page) => {
    tokenStore.set('mock-token-u-staff');
    renderAt(`/owner/${page}`);
    expect(await screen.findByRole('heading', { name: 'My shifts' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Shifts' })).not.toBeInTheDocument();
  });

  it.each(['shifts', 'hours', 'documents', 'password'])('owners are sent away from /staff/%s', async (page) => {
    tokenStore.set('mock-token-u-owner');
    renderAt(`/staff/${page}`);
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'My hours' })).not.toBeInTheDocument();
  });

  it('shows an error for wrong credentials and stays on login', async () => {
    renderAt('/login');
    await logIn(MOCK_CREDENTIALS.owner.email, 'wrong-password');
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password.');
    expect(tokenStore.get()).toBeNull();
  });

  it('says to try again later after too many wrong passwords', async () => {
    const transport = createMockTransport({ delayMs: 0 });
    const { email, password } = MOCK_CREDENTIALS.owner;
    for (let i = 0; i < 5; i++) {
      await transport({ method: 'POST', path: '/auth/login', body: { email, password: 'nope' } }).catch(() => undefined);
    }
    render(
      <MemoryRouter initialEntries={['/login']}>
        <App transport={transport} />
      </MemoryRouter>,
    );
    await logIn(email, password);
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Try again later.');
    expect(tokenStore.get()).toBeNull();
  });

  it('shows a disabled-account message', async () => {
    renderAt('/login');
    await logIn(MOCK_CREDENTIALS.inactive.email, MOCK_CREDENTIALS.inactive.password);
    expect(await screen.findByRole('alert')).toHaveTextContent(/disabled/i);
  });

  it('restores a saved session and logs out', async () => {
    tokenStore.set('mock-token-u-owner');
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeInTheDocument();
    expect(tokenStore.get()).toBeNull();
  });

  it('drops an invalid saved token', async () => {
    tokenStore.set('garbage');
    renderAt('/staff');
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeInTheDocument();
    expect(tokenStore.get()).toBeNull();
  });
});
