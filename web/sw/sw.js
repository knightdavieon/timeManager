/*
 * Service worker for the kiosk. It only controls /kiosk, so the owner and staff pages always
 * load from the server. The build replaces the __NAMES__ below (see kioskWorker in vite.config.ts).
 *
 * It keeps the app's files so /kiosk opens without a connection. It never touches /api, and it
 * never touches IndexedDB, where the saved punches are.
 */
const CACHE_PREFIX = 'tm-app-';
const CACHE = CACHE_PREFIX + __VERSION__;
const SHELL = '/kiosk';
const FILES = __FILES__;
/** The script the page of this version loads. */
const ENTRY = __ENTRY__;

async function install() {
  const cache = await caches.open(CACHE);
  // "reload" skips the browser's own cache, which may hold an older page.
  const get = async (url) => {
    const res = await fetch(url, { cache: 'reload' });
    if (!res.ok || res.redirected) throw new Error(`Cannot store ${url}`);
    return res;
  };
  const shell = await get(SHELL);
  // During a deploy the page and its files can briefly be from different versions. Try again later.
  if (!(await shell.clone().text()).includes(ENTRY)) throw new Error('Page is from another version');
  const files = await Promise.all(
    FILES.map(async (url) => {
      const res = await get(url);
      // Our servers answer a missing file with the page itself.
      if ((res.headers.get('Content-Type') || '').includes('text/html')) throw new Error(`Missing ${url}`);
      return [url, res];
    }),
  );
  await Promise.all([[SHELL, shell], ...files].map(([url, res]) => cache.put(url, res)));
}

async function activate() {
  const names = await caches.keys();
  await Promise.all(names.filter((n) => n.startsWith(CACHE_PREFIX) && n !== CACHE).map((n) => caches.delete(n)));
  await self.clients.claim();
}

async function fromCache(key, request) {
  const cache = await caches.open(CACHE);
  return (await cache.match(key)) || fetch(request);
}

// No skipWaiting here: a new version waits until the kiosk page says nobody is using it.
self.addEventListener('install', (event) => event.waitUntil(install()));
self.addEventListener('activate', (event) => event.waitUntil(activate()));
self.addEventListener('message', (event) => {
  if (event.data === 'APPLY_UPDATE') self.skipWaiting();
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') event.respondWith(fromCache(SHELL, request));
  else if (FILES.includes(url.pathname)) event.respondWith(fromCache(url.pathname, request));
});
