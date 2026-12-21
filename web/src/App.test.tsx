import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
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
    expect(await screen.findByRole('heading', { name: 'Owner dashboard' })).toBeInTheDocument();
    expect(await screen.findByText('Bea Barista')).toBeInTheDocument();
  });

  it('staff lands on staff home', async () => {
    renderAt('/login');
    await logIn(MOCK_CREDENTIALS.staff.email, MOCK_CREDENTIALS.staff.password);
    expect(await screen.findByRole('heading', { name: 'Hi, Sam Staff' })).toBeInTheDocument();
    expect(screen.queryByText('Owner dashboard')).not.toBeInTheDocument();
  });

  it('staff cannot open the owner dashboard', async () => {
    tokenStore.set('mock-token-u-staff');
    renderAt('/owner');
    expect(await screen.findByRole('heading', { name: 'Hi, Sam Staff' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Owner dashboard' })).not.toBeInTheDocument();
  });

  it('shows an error for wrong credentials and stays on login', async () => {
    renderAt('/login');
    await logIn(MOCK_CREDENTIALS.owner.email, 'wrong-password');
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password.');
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
    expect(await screen.findByRole('heading', { name: 'Owner dashboard' })).toBeInTheDocument();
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
