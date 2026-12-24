import { env } from './env';
import { createApp } from './app';
import { startAutoClose } from './autoClose';
import { getPinKey } from './pinKey';

async function main() {
  await getPinKey(); // made on the first start, so that no tablet has to wait for it
  await startAutoClose();
  createApp().listen(env.port, () => {
    console.log(`API listening on http://localhost:${env.port}`);
  });
}

main().catch((err) => {
  console.error('Startup failed:', err instanceof Error ? err.message : 'unknown');
  process.exit(1);
});
