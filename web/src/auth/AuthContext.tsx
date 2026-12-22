import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, createApi, type Api, type Role, type SessionUser } from '../api';
import type { Transport } from '../api/transport';
import { tokenStore } from './tokenStore';

type Status = 'loading' | 'authenticated' | 'anonymous';

interface AuthState {
  status: Status;
  user: SessionUser | null;
  api: Api;
  login: (email: string, password: string) => Promise<SessionUser>;
  logout: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

/** The token itself was refused, rather than something in the request. */
export function isSessionError(err: ApiError): boolean {
  return err.status === 401 && (err.code === 'UNAUTHORIZED' || err.code === 'ACCOUNT_DISABLED');
}

function endsSession(path: string, err: ApiError): boolean {
  return path === '/me/password' ? isSessionError(err) : err.status === 401;
}

export function homePathFor(role: Role): string {
  return role === 'owner' ? '/owner' : '/staff';
}

export function AuthProvider({ transport, children }: { transport: Transport; children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [status, setStatus] = useState<Status>(() => (tokenStore.get() ? 'loading' : 'anonymous'));

  const logout = useCallback(() => {
    tokenStore.clear();
    setUser(null);
    setStatus('anonymous');
  }, []);

  // Any 401 from a logged-in request (expired token, ACCOUNT_DISABLED) ends the session,
  // except a wrong current password while changing it.
  const api = useMemo(() => {
    const guarded: Transport = async (req) => {
      try {
        return await transport(req);
      } catch (err) {
        if (req.token && err instanceof ApiError && endsSession(req.path, err)) logout();
        throw err;
      }
    };
    return createApi(guarded, tokenStore.get);
  }, [transport, logout]);

  // Restore a saved session on load.
  useEffect(() => {
    if (!tokenStore.get()) return;
    let cancelled = false;
    api
      .me()
      .then((me) => {
        if (cancelled) return;
        setUser({ id: me.id, name: me.name, role: me.role });
        setStatus('authenticated');
      })
      .catch(() => {
        if (!cancelled) logout();
      });
    return () => {
      cancelled = true;
    };
  }, [api, logout]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await api.login(email, password);
      tokenStore.set(res.token);
      setUser(res.user);
      setStatus('authenticated');
      return res.user;
    },
    [api],
  );

  const value = useMemo(() => ({ status, user, api, login, logout }), [status, user, api, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
