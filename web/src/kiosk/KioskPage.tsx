import { useCallback, useMemo, useState } from 'react';
import { createApi } from '../api';
import type { Transport } from '../api/transport';
import { deviceTokenStore } from './deviceTokenStore';
import { kioskErrorMessage } from './errors';
import { kioskCache } from './kioskCache';
import { KioskHome } from './KioskHome';
import { PairingScreen } from './PairingScreen';

/** Shared cafe tablet. Runs outside AuthProvider: it only ever uses the device token. */
export function KioskPage({ transport }: { transport: Transport }) {
  const [paired, setPaired] = useState(() => deviceTokenStore.get() !== null);
  const [notice, setNotice] = useState<string | null>(null);
  const api = useMemo(() => createApi(transport, () => null, deviceTokenStore.get), [transport]);

  const onDeviceRejected = useCallback((err: unknown, note?: string) => {
    // Saved punches stay on the tablet and are sent after it is paired again.
    deviceTokenStore.clear();
    kioskCache.staff.clear();
    kioskCache.whoIsIn.clear();
    setNotice([kioskErrorMessage(err), note].filter(Boolean).join(' '));
    setPaired(false);
  }, []);

  async function pair(code: string, name: string) {
    const { deviceToken, pinKey } = await api.pairDevice(code, name);
    deviceTokenStore.set(deviceToken);
    if (pinKey) kioskCache.pinKey.set(pinKey);
    setNotice(null);
    setPaired(true);
  }

  return paired ? (
    <KioskHome api={api} onDeviceRejected={onDeviceRejected} />
  ) : (
    <PairingScreen notice={notice} onPair={pair} />
  );
}
