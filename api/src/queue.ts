function createQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const result = tail.then(job);
    tail = result.catch(() => undefined);
    return result;
  };
}

/**
 * Runs jobs one at a time within this process. Everything that opens or closes a
 * time entry, or depends on whether one is open, goes through here, and so do bulk shift
 * changes. Do not nest calls.
 */
export const runExclusive = createQueue();

/**
 * The same for invitations, employee links, applications, owner accounts and own password checks.
 * Apart from the other queue, so that people without a login can never hold up the tablets.
 */
export const runAccountJob = createQueue();
