let tail: Promise<unknown> = Promise.resolve();

/**
 * Runs jobs one at a time within this process. Everything that opens or closes a
 * time entry, or depends on whether one is open, goes through here, and so do bulk shift
 * changes. Do not nest calls.
 */
export function runExclusive<T>(job: () => Promise<T>): Promise<T> {
  const result = tail.then(job);
  tail = result.catch(() => undefined);
  return result;
}
