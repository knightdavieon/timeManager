import { useEffect, useState } from 'react';

const UPDATE_CHECK_MS = 3_600_000;

/**
 * Registers the service worker that lets /kiosk open offline, and applies a new version of the app
 * only while `idle`, so an update never interrupts someone. Does nothing in development.
 */
export function useAppInstall(idle: boolean, enabled: boolean = import.meta.env.PROD) {
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    if (!enabled || !('serviceWorker' in navigator)) return;
    let live = true;
    navigator.serviceWorker.register('/sw.js', { scope: '/kiosk', updateViaCache: 'none' }).then(
      (r) => live && setRegistration(r),
      // Offline use is then not available, but the page itself still works.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [enabled]);

  useEffect(() => {
    if (!registration) return;
    const check = () => setWaiting(registration.waiting);
    const watch = () => registration.installing?.addEventListener('statechange', check);
    check();
    watch();
    registration.addEventListener('updatefound', watch);
    // The tablet stays open for weeks, so do not rely on a page load to look for updates.
    const timer = setInterval(() => void registration.update().catch(() => undefined), UPDATE_CHECK_MS);
    return () => {
      registration.removeEventListener('updatefound', watch);
      clearInterval(timer);
    };
  }, [registration]);

  useEffect(() => {
    if (!idle || !waiting) return;
    // If someone starts a punch before the switch, `idle` turns false and this page is not reloaded.
    // It keeps running the version it already loaded until the next quiet moment.
    const reload = () => window.location.reload();
    if (waiting.state === 'activated') return reload();
    navigator.serviceWorker.addEventListener('controllerchange', reload);
    waiting.postMessage('APPLY_UPDATE');
    return () => navigator.serviceWorker.removeEventListener('controllerchange', reload);
  }, [idle, waiting]);
}

/** Asks the browser not to clear saved punches when space runs low. True when it refused. */
export function useStorageRefused(): boolean {
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      const kept = await (async () => (await navigator.storage.persisted()) || (await navigator.storage.persist()))().catch(
        () => false,
      );
      if (live) setRefused(!kept);
    })();
    return () => {
      live = false;
    };
  }, []);
  return refused;
}
