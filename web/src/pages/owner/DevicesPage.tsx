import { useEffect, useState } from 'react';
import type { Device, PairingCode } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ConfirmAction } from '../../components/ConfirmAction';
import { ErrorText } from '../../components/ErrorText';
import { useAction, useLoad } from '../../hooks';
import { formatManilaDateTime, formatManilaTime } from '../../time';

export function DevicesPage() {
  const { api } = useAuth();
  const devices = useLoad(api.listDevices);
  const [pairing, setPairing] = useState<PairingCode | null>(null);
  const [expired, setExpired] = useState(false);
  const { busy, error, run } = useAction();

  useEffect(() => {
    if (!pairing) return;
    const timer = setTimeout(
      () => {
        setPairing(null);
        setExpired(true);
      },
      Math.max(0, Date.parse(pairing.expiresAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [pairing]);

  function createCode() {
    void run(async () => {
      const next = await api.createPairingCode();
      setExpired(false);
      setPairing(next);
    });
  }

  function revoke(device: Device) {
    void run(async () => {
      await api.revokeDevice(device.id);
      void devices.reload();
    });
  }

  return (
    <>
      <h1>Devices</h1>
      <section className="card">
        <h2>Pair a tablet</h2>
        <p>Create a code, then open the kiosk page on the tablet and type it in.</p>
        {pairing && (
          <div role="status">
            <p className="pairing-code">{pairing.code}</p>
            <p>Works once. Expires at {formatManilaTime(pairing.expiresAt)}.</p>
          </div>
        )}
        {expired && <p role="status">That code has expired. Create a new one.</p>}
        <button type="button" className="primary" disabled={busy} onClick={createCode}>
          {pairing ? 'Create another code' : 'Create pairing code'}
        </button>
      </section>
      <ErrorText>{error}</ErrorText>
      <section className="card">
        <div className="section-head">
          <h2>Tablets</h2>
          <button type="button" disabled={devices.loading} onClick={() => void devices.reload()}>
            Refresh
          </button>
        </div>
        <ErrorText>{devices.error}</ErrorText>
        {devices.loading && !devices.data && <p className="muted">Loading tablets…</p>}
        {devices.data?.length === 0 && <p className="muted">No tablets paired yet.</p>}
        {!!devices.data?.length && (
          <p className="muted">
            Unsynced punches are those still on the tablet at its last sync. Punches saved since then are not counted.
          </p>
        )}
        {!!devices.data?.length && (
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Paired</th>
                <th>Last seen</th>
                <th>Last sync</th>
                <th>Unsynced punches</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {devices.data.map((d) => (
                <tr key={d.id}>
                  <td>{d.name}</td>
                  <td>{formatManilaDateTime(d.createdAt)}</td>
                  <td>{d.lastSeenAt ? formatManilaDateTime(d.lastSeenAt) : 'Never'}</td>
                  <td>{d.lastSyncAt ? formatManilaDateTime(d.lastSyncAt) : 'Never'}</td>
                  <td>{d.lastSyncAt ? (d.pendingCount ?? 'Unknown') : 'Unknown'}</td>
                  <td>{d.revoked ? 'Revoked' : 'Active'}</td>
                  <td>
                    {!d.revoked && (
                      <ConfirmAction
                        label={`Revoke ${d.name}`}
                        question={`Revoke ${d.name}? Staff cannot clock in or out on it until it is paired again.`}
                        confirmLabel="Yes, revoke"
                        disabled={busy}
                        onConfirm={() => revoke(d)}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
