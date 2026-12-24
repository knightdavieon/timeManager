import type { KioskStaff, PinKey, WhoIsIn } from '../api';

/** What the kiosk needs to open without a connection. Nothing here is a PIN or a punch. */
function item<T>(key: string) {
  return {
    get(): T | null {
      try {
        return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
      } catch {
        return null;
      }
    },
    set(value: T) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        // Storage is full or blocked. The screen still works while online.
      }
    },
    clear: () => localStorage.removeItem(key),
  };
}

export type CacheItem<T> = ReturnType<typeof item<T>>;

export const kioskCache = {
  staff: item<KioskStaff[]>('tm.kiosk.staff'),
  whoIsIn: item<WhoIsIn[]>('tm.kiosk.whoIsIn'),
  pinKey: item<PinKey>('tm.kiosk.pinKey'),
  /** Last successful sync, or when this tablet first started waiting for one. */
  syncedAt: item<number>('tm.kiosk.syncedAt'),
};
