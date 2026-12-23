import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Brand } from '../branding/Logo';
import { formatManilaDate } from '../time';

export interface NavItem {
  to: string;
  label: string;
}

export function Layout({ nav }: { nav: NavItem[] }) {
  const { user, logout } = useAuth();
  return (
    <div className="page">
      <header className="topbar">
        <Brand />
        <nav aria-label="Main">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to}>
              {n.label}
            </NavLink>
          ))}
        </nav>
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
        <p className="muted">{formatManilaDate(new Date())}. All times are Manila time.</p>
        <Outlet />
      </main>
    </div>
  );
}
