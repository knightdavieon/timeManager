import { useEffect, useState } from 'react';
import type { LoginLock } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { DataTable } from '../../components/DataTable';
import { ErrorText } from '../../components/ErrorText';
import { useAction, useLoad } from '../../hooks';
import { formatManilaDateTime, formatManilaTime } from '../../time';

/** Locks start and end by themselves, so the list keeps itself up to date. */
export const LOCKS_REFRESH_MS = 30_000;

const SCOPES: Record<LoginLock['scope'], string> = { one_place: 'Locked for one place', everywhere: 'Locked everywhere' };

export function LocksPage() {
  const { api } = useAuth();
  const locks = useLoad(api.listLocks);
  const records = useLoad(api.listUnlocks);
  const [message, setMessage] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const { reload } = locks;

  useEffect(() => {
    const timer = setInterval(() => void reload(), LOCKS_REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);

  async function unlock(name: string, target: { deviceId: string } | { userId: string }) {
    setMessage(null);
    await run(async () => {
      const { unlocked } = await api.unlock(target);
      setMessage(
        unlocked
          ? `${name} is unlocked.`
          : `${name} was already unlocked. The lock ended by itself, or another owner unlocked it first.`,
      );
    });
    // Also after an error: the unlock may have arrived.
    void locks.reload();
    void records.reload();
  }

  // After a failed load an old list could say that nothing is locked.
  const shown = locks.error ? null : locks.data;
  return (
    <>
      <h1>Locks</h1>
      <p className="muted">
        Unlock lifts a lock early. It changes no password, PIN or limit, so more wrong tries lock it again. This list
        updates every 30 seconds.
      </p>
      {message && <p role="status">{message}</p>}
      <ErrorText>{error}</ErrorText>
      <ErrorText>{locks.error && `The locks could not be loaded, so something may be locked. ${locks.error}`}</ErrorText>
      {locks.error && (
        <button type="button" onClick={() => void locks.reload()}>
          Try again
        </button>
      )}
      {locks.loading && !locks.data && <p className="muted">Loading locks…</p>}
      {shown && (
        <>
          <section className="card" aria-label="Locked tablets">
            <h2>Locked tablets</h2>
            {shown.tablets.length === 0 ? (
              <p className="muted">No tablet is locked.</p>
            ) : (
              <>
                <p className="notice">
                  After 5 wrong PINs a tablet is locked for everyone. Nobody can clock in or out on it, not only the
                  person who typed them.
                </p>
                <DataTable heads={['Tablet', 'Locked until', 'Action']}>
                  {shown.tablets.map((t) => (
                    <tr role="row" key={t.deviceId}>
                      <td role="cell">{t.name}</td>
                      <td role="cell">{formatManilaTime(t.lockedUntil)}</td>
                      <td role="cell">
                        <button type="button" disabled={busy} onClick={() => void unlock(t.name, { deviceId: t.deviceId })}>
                          Unlock {t.name}
                        </button>
                      </td>
                    </tr>
                  ))}
                </DataTable>
              </>
            )}
          </section>
          <section className="card" aria-label="Locked logins">
            <h2>Locked logins</h2>
            {shown.logins.length === 0 && <p className="muted">No login is locked.</p>}
            {shown.logins.some((l) => l.scope === 'everywhere') && (
              <p className="notice">
                <strong>This may be an attack.</strong> Someone may be guessing the password of a login that is locked
                everywhere. After you unlock it, it can lock again within seconds. You can unlock it as often as you need.
                People who are already logged in stay logged in.
              </p>
            )}
            {shown.logins.length > 0 && (
              <DataTable heads={['Name', 'Email', 'Lock', 'Wrong tries', 'Action']}>
                {shown.logins.map((l) => (
                  <tr role="row" key={l.userId}>
                    <td role="cell">{l.name}</td>
                    <td role="cell">{l.email}</td>
                    <td role="cell">
                      {SCOPES[l.scope]} until {formatManilaTime(l.lockedUntil)}
                    </td>
                    <td role="cell">{l.wrongTries}</td>
                    <td role="cell">
                      <button type="button" disabled={busy} onClick={() => void unlock(l.name, { userId: l.userId })}>
                        Unlock {l.name}
                      </button>
                    </td>
                  </tr>
                ))}
              </DataTable>
            )}
          </section>
        </>
      )}
      <section className="card" aria-label="Unlock record">
        <h2>Unlock record</h2>
        <ErrorText>{records.error}</ErrorText>
        {records.error && (
          <button type="button" aria-label="Try again: unlock record" onClick={() => void records.reload()}>
            Try again
          </button>
        )}
        {records.loading && !records.data && <p className="muted">Loading the record…</p>}
        {records.data?.length === 0 && <p className="muted">Nothing was unlocked yet.</p>}
        {!!records.data?.length && (
          <DataTable heads={['When', 'Unlocked by', 'What']}>
            {[...records.data]
              .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
              .map((r, i) => (
                <tr role="row" key={i}>
                  <td role="cell">{formatManilaDateTime(r.at)}</td>
                  <td role="cell">{r.by}</td>
                  <td role="cell">{r.kind === 'tablet' ? `Tablet ${r.name}` : `Login of ${r.name}`}</td>
                </tr>
              ))}
          </DataTable>
        )}
      </section>
    </>
  );
}
