import type { PunchAction, SavedPunch } from '../api';

/**
 * Punches waiting to be sent, in IndexedDB. The PIN in each one is already encrypted.
 *
 * Rules for this file: a punch leaves only through `remove`, which is called only with ids the
 * server listed in `received`. Only the action of a saved punch may ever change, through `setAction`. When raising DB_VERSION, add to the store. Never delete or clear it.
 */
export const DB_NAME = 'tm-kiosk';
const DB_VERSION = 1;
const STORE = 'punches';

function openWith(version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, version);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      // Never hold up a newer version of the app that wants to upgrade.
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
}

async function open(): Promise<IDBDatabase> {
  try {
    return await openWith(DB_VERSION);
  } catch (err) {
    // A newer app version already upgraded the storage. Use it as it is.
    if (err instanceof DOMException && err.name === 'VersionError') return openWith();
    throw err;
  }
}

/** Runs one transaction and resolves only once it is committed. */
async function transact<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      // "strict" waits for the disk, so a punch reported as saved survives a power cut.
      const tx = db.transaction(STORE, mode, { durability: 'strict' });
      const req = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req ? req.result : (undefined as T));
      tx.onabort = () => reject(tx.error ?? new Error('Storage failed'));
    });
  } finally {
    db.close();
  }
}

export const punchStore = {
  /** `add`, not `put`: a saved punch is never overwritten. */
  add: (punch: SavedPunch) => transact('readwrite', (s) => void s.add(punch)),
  /**
   * Fills in the action of a punch saved as "unknown". False when there is no such punch, for example because it
   * was already sent.
   */
  setAction: async (id: string, action: PunchAction): Promise<boolean> => {
    let changed = false;
    await transact('readwrite', (s) => {
      const req: IDBRequest<SavedPunch | undefined> = s.get(id);
      req.onsuccess = () => {
        if (req.result?.action !== 'unknown') return;
        s.put({ ...req.result, action });
        changed = true;
      };
    });
    return changed;
  },
  count: () => transact('readonly', (s) => s.count()),
  /** Oldest first. */
  list: async (): Promise<SavedPunch[]> => {
    const all = await transact<SavedPunch[]>('readonly', (s) => s.getAll());
    return all.sort((a, b) => Date.parse(a.punchedAt) - Date.parse(b.punchedAt));
  },
  remove: (ids: string[]) =>
    transact('readwrite', (s) => {
      for (const id of ids) s.delete(id);
    }),
};
