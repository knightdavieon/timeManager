/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Writes /sw.js with the list of files this build needs offline. */
function kioskWorker(): Plugin {
  return {
    name: 'kiosk-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const built = Object.values(bundle).filter((f) => f.fileName !== 'index.html');
      const entry = built.find((f) => f.type === 'chunk' && f.isEntry);
      if (!entry) this.error('No entry script for the kiosk worker');
      const publicFiles = readdirSync('public');
      const files = [...built.map((f) => f.fileName), ...publicFiles].map((name) => `/${name}`).sort();
      const source = readFileSync('sw/sw.js', 'utf8');
      // Built files have a hash in their name. Public files do not, so their content counts too.
      const version = createHash('sha256').update(source).update(files.join()).update(readFileSync('index.html'));
      for (const name of publicFiles) version.update(readFileSync(`public/${name}`));
      const values: Record<string, unknown> = {
        __VERSION__: version.digest('hex').slice(0, 12),
        __FILES__: files,
        __ENTRY__: `/${entry.fileName}`,
      };
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: source.replace(/__(?:VERSION|FILES|ENTRY)__/g, (name) => JSON.stringify(values[name])),
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), kioskWorker()],
    server: {
      port: 5173,
      // Only used in live mode: forwards /api to the backend. `vite preview` uses it too.
      proxy: { '/api': env.API_PROXY_TARGET || 'http://127.0.0.1:3000' },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
    },
  };
});
