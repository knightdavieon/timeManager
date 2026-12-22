import { useCallback, useMemo, useState } from 'react';
import { createApi } from '../api';
import type { Transport } from '../api/transport';
import { deviceTokenStore } from './deviceTokenStore';
import { kioskErrorMessage } from './errors';
import { KioskHome } from './KioskHome';
import { PairingScreen } from './PairingScreen';

/** Shared cafe tablet. Runs outside AuthProvider: it only ever uses the device token. */
export function KioskPage({ transport }: { transport: Transport }) {
  const [paired, setPaired] = useState(() => deviceTokenStore.get() !== null);
  const [notice, setNotice] = useState<string | null>(null);
  const api = useMemo(() => createApi(transport, () => null, deviceTokenStore.get), [transport]);

  const onDeviceRejected = useCallback((err: unknown) => {
    deviceTokenStore.clear();
    setNotice(kioskErrorMessage(err));
    setPaired(false);
  }, []);

  async function pair(code: string, name: string) {
    const { deviceToken } = await api.pairDevice(code, name);
    deviceTokenStore.set(deviceToken);
    setNotice(null);
    setPaired(true);
  }

  return paired ? (
    <KioskHome api={api} onDeviceRejected={onDeviceRejected} />
  ) : (
    <PairingScreen notice={notice} onPair={pair} />
  );
}
