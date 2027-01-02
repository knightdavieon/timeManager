import { env } from './env';
import { createApp } from './app';
import { startAutoClose } from './autoClose';
import { startClockOutAlerts } from './clockOutAlerts';
import { overwriteErasedData } from './db';
import { getPinKey } from './pinKey';

async function main() {
  await overwriteErasedData(); // first: everything after this may save something
  await getPinKey(); // made on the first start, so that no tablet has to wait for it
  await startAutoClose();
  createApp().listen(env.port, env.host, () => {
    console.log(`API listening on ${env.host} port ${env.port}`);
  });
  startClockOutAlerts(); // not awaited: Telegram must never hold up the API
}

main().catch((err) => {
  console.error('Startup failed:', err instanceof Error ? err.message : 'unknown');
  process.exit(1);
});
