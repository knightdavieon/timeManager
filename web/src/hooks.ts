import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from './errorMessage';

/**
 * Loads data now and whenever `load` changes, so callers must memoise `load`.
 * Answers that arrive after a newer request are ignored.
 */
export function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const id = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const next = await load();
      if (id !== latest.current) return;
      setData(next);
    } catch (err) {
      if (id !== latest.current) return;
      setError(errorMessage(err));
    }
    setLoading(false);
  }, [load]);

  useEffect(() => {
    // Different filters: do not leave the old rows under the new heading.
    setData(null);
    void reload();
    return () => {
      latest.current++;
    };
  }, [reload]);

  return { data, error, loading, reload };
}

/** Runs one save at a time and keeps its busy and error state. Resolves true on success. */
export function useAction(toMessage: (err: unknown) => string = errorMessage) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (err) {
      setError(toMessage(err));
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { busy, error, setError, run };
}
