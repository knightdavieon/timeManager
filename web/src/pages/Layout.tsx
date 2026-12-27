import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Brand } from '../branding/Logo';
import { Icon, type IconName } from '../components/Icon';
import { formatManilaDate } from '../time';

export interface NavGroup {
  title?: string;
  items: { to: string; label: string; icon: IconName }[];
}

export function Layout({ nav }: { nav: NavGroup[] }) {
  const { user, logout } = useAuth();
  /** Only matters on narrow screens. Wide ones always show the menu. */
  const [open, setOpen] = useState(false);
  return (
    <div className="page">
      <a className="btn skip" href="#content">
        Skip to the page
      </a>
      <header className="side">
        <div className="side-top">
          <Brand />
          <button
            type="button"
            className="menu-button"
            aria-expanded={open}
            aria-controls="side-menu"
            onClick={() => setOpen(!open)}
          >
            <Icon name="menu" />
            Menu
          </button>
        </div>
        <div id="side-menu" className={open ? 'side-menu open' : 'side-menu'}>
          <nav aria-label="Main">
            {nav.map(({ title, items }) => (
              <div key={title ?? ''} className="nav-group" role={title && 'group'} aria-label={title}>
                {title && (
                  <p className="nav-title" aria-hidden="true">
                    {title}
                  </p>
                )}
                {items.map((n) => (
                  <NavLink key={n.to} to={n.to} className="navlink" onClick={() => setOpen(false)}>
                    <Icon name={n.icon} />
                    {n.label}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
          {user && (
            <div className="account">
              <span>
                {user.name} <span className="badge">{user.role}</span>
              </span>
              <button type="button" onClick={logout}>
                Log out
              </button>
            </div>
          )}
        </div>
      </header>
      <main id="content" tabIndex={-1}>
        <div className="wrap">
          <p className="muted no-print page-date">{formatManilaDate(new Date())}. All times are Manila time.</p>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
