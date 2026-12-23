import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, createApi } from '../api';
import type { Transport } from '../api/transport';
import { readDataUrl } from './readDataUrl';

export const APP_NAME = 'TimeManager';

type LogoState = { status: 'loading' | 'none' | 'failed' } | { status: 'ready'; src: string };

interface LogoContextValue {
  logo: LogoState;
  reload: () => Promise<void>;
  /** The browser could not draw the image. */
  onBroken: () => void;
}

const LogoContext = createContext<LogoContextValue | null>(null);

/** Loads the logo once for every screen. It needs no login, so the kiosk can use it too. */
export function LogoProvider({ transport, children }: { transport: Transport; children: ReactNode }) {
  const [logo, setLogo] = useState<LogoState>({ status: 'loading' });
  const latest = useRef(0);
  const api = useMemo(() => createApi(transport), [transport]);

  const reload = useCallback(async () => {
    const id = ++latest.current;
    let next: LogoState;
    try {
      next = { status: 'ready', src: await readDataUrl(await api.getLogo()) };
    } catch (err) {
      next = { status: err instanceof ApiError && err.code === 'NOT_FOUND' ? 'none' : 'failed' };
    }
    if (id === latest.current) setLogo(next);
  }, [api]);

  const onBroken = useCallback(() => setLogo({ status: 'failed' }), []);

  useEffect(() => {
    void reload();
    return () => {
      latest.current++;
    };
  }, [reload]);

  const value = useMemo(() => ({ logo, reload, onBroken }), [logo, reload, onBroken]);
  return <LogoContext.Provider value={value}>{children}</LogoContext.Provider>;
}

export function useLogo(): LogoContextValue {
  const ctx = useContext(LogoContext);
  if (!ctx) throw new Error('useLogo must be used inside <LogoProvider>');
  return ctx;
}

/** The logo, when there is one that works, and always the app name. */
export function Brand({ as: Name = 'strong' }: { as?: 'strong' | 'h1' }) {
  const { logo, onBroken } = useLogo();
  return (
    <div className="brand">
      {logo.status === 'ready' && <img src={logo.src} alt="Cafe logo" onError={onBroken} />}
      <Name>{APP_NAME}</Name>
    </div>
  );
}
