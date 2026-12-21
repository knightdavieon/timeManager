import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import type { Role } from '../api';
import { homePathFor, useAuth } from './AuthContext';

/** Renders children only for a logged-in user with the given role. */
export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { status, user } = useAuth();

  if (status === 'loading') return <p className="muted center">Loading…</p>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== role) return <Navigate to={homePathFor(user.role)} replace />;
  return <>{children}</>;
}
