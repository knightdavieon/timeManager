import type { ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import { formatManilaDate } from '../time';

export function Layout({ title, children }: { title: string; children: ReactNode }) {
  const { user, logout } = useAuth();
  return (
    <div className="page">
      <header className="topbar">
        <strong>timeManager</strong>
        <span className="muted">{title}</span>
        <span className="spacer" />
        {user && (
          <>
            <span>
              {user.name} <span className="badge">{user.role}</span>
            </span>
            <button type="button" onClick={logout}>
              Log out
            </button>
          </>
        )}
      </header>
      <main>
        <p className="muted">{formatManilaDate(new Date())} (Manila)</p>
        {children}
      </main>
    </div>
  );
}
