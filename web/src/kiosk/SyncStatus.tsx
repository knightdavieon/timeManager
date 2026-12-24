interface Props {
  link: { pending: number | null; offline: boolean; overdue: boolean };
  /** The tablet has the key it needs to save punches. */
  canSave: boolean;
  storageRefused: boolean;
}

/** Tells the people at the tablet whether punches reach the server, and what is still waiting. */
export function SyncStatus({ link, canSave, storageRefused }: Props) {
  const { pending, offline, overdue } = link;
  // Encryption needs a secure page: HTTPS or localhost.
  const ready = canSave && pending !== null && !!globalThis.crypto?.subtle;
  return (
    <section className="sync-status" aria-label="Tablet sync">
      <p>
        <strong>{offline ? 'No connection to the server' : 'Tablet sync'}</strong> · Unsynced punches:{' '}
        {pending ?? 'unknown'}
      </p>
      {offline && ready && (
        <p className="notice">You can still clock in and out. Punches are saved on this tablet and checked later.</p>
      )}
      {!ready && (
        <p className="notice">
          {pending === null
            ? 'This tablet’s storage cannot be read, so punches cannot be saved without a connection. Tell the owner.'
            : 'This tablet cannot save punches without a connection yet. Connect it to the internet and check that its address starts with https.'}
        </p>
      )}
      {overdue && (
        <p className="notice">
          This tablet has not synced for more than 24 hours. Connect it to the internet and tell the owner.
        </p>
      )}
      {storageRefused && (
        <p className="notice">
          The browser did not promise to keep saved punches if the tablet runs low on space. Install this page as an app
          from the browser menu, and keep some space free.
        </p>
      )}
    </section>
  );
}
