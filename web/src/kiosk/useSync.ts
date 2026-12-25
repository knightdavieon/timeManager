import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type Api } from '../api';
import { wasRejected } from './errors';
import { kioskCache } from './kioskCache';
import { punchStore } from './punchStore';
import { sendSaved } from './sync';

export const SYNC_EVERY_MS = 60_000;
export const SYNC_WARNING_MS = 24 * 3_600_000;

/** Number of punches on this tablet, or null when its storage cannot be read. */
export function usePendingCount() {
  const [pending, setPending] = useState<number | null>(0);
  const recount = useCallback(async () => setPending(await punchStore.count().catch(() => null)), []);
  useEffect(() => void recount(), [recount]);
  return { pending, recount };
}

function isOverdue(): boolean {
  const since = kioskCache.syncedAt.get();
  if (since === null) kioskCache.syncedAt.set(Date.now());
  return since !== null && Date.now() - since > SYNC_WARNING_MS;
}

/** Keeps saved punches moving to the server: on start, when the connection returns, and every minute. */
export function useSync(api: Api, onError: (err: unknown) => void, onSent: () => void) {
  const { pending, recount } = usePendingCount();
  const [offline, setOfflineState] = useState(false);
  const [overdue, setOverdue] = useState(isOverdue);
  const offlineRef = useRef(false);
  /** A punch whose In or Out question is showing. Only in memory, so a reload lets it sync. */
  const heldRef = useRef<string | null>(null);
  const running = useRef<Promise<unknown> | null>(null);
  /** How often the browser reported a lost connection. */
  const drops = useRef(0);

  const setOffline = useCallback((value: boolean) => {
    offlineRef.current = value;
    setOfflineState(value);
  }, []);

  /** One sync at a time; callers during a sync share it. Resolves with the error, or null. */
  const sync = useCallback((): Promise<unknown> => {
    running.current ??= (async () => {
      const dropsBefore = drops.current;
      try {
        const sent = await sendSaved(api, () => heldRef.current);
        kioskCache.syncedAt.set(Date.now());
        // An answer to a request from before a drop does not mean the connection is back.
        if (drops.current === dropsBefore) setOffline(false);
        if (sent) onSent();
        return null;
      } catch (err) {
        // A refusal still proves the server can be reached, and a storage problem says nothing about it.
        if (err instanceof ApiError && !wasRejected(err)) setOffline(true);
        onError(err);
        return err;
      } finally {
        running.current = null;
        setOverdue(isOverdue());
        void recount();
      }
    })();
    return running.current;
  }, [api, onError, onSent, recount, setOffline]);

  useEffect(() => {
    const start = () => void sync();
    const lost = () => {
      drops.current++;
      setOffline(true);
    };
    const back = () => {
      // A sync from before the drop cannot tell that the connection is back, so follow it with a new one.
      if (running.current && offlineRef.current) void running.current.then(() => offlineRef.current && sync());
      else start();
    };
    const visible = () => {
      if (document.visibilityState === 'visible') start();
    };
    start();
    const timer = setInterval(start, SYNC_EVERY_MS);
    window.addEventListener('online', back);
    window.addEventListener('offline', lost);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', back);
      window.removeEventListener('offline', lost);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [sync, setOffline]);

  const isOffline = useCallback(() => offlineRef.current, []);
  const onUnclear = useCallback(() => setOffline(true), [setOffline]);
  const hold = useCallback((id: string | null) => {
    heldRef.current = id;
  }, []);
  return { pending, recount, offline, overdue, sync, isOffline, onUnclear, hold };
}
