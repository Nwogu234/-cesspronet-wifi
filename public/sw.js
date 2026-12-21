// Cesspro Networks service worker: makes the site installable as an app, shows an offline page,
// and shows push notifications. Pages and payments always come from the network; only the
// offline page and app icons are cached.
const CACHE = 'cesspro-v1';
const OFFLINE = '/offline';
const PRECACHE = [OFFLINE, '/icon-192.png', '/logo-white.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.mode !== 'navigate' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(fetch(req).catch(async () => (await caches.match(OFFLINE)) || Response.error()));
});

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(d.title || 'Cesspro Networks', {
    body: d.body || '',
    icon: '/icon-192.png',
    badge: '/badge.png',
    tag: d.tag,
    data: { url: d.url || '/wifi' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = (event.notification.data && event.notification.data.url) || '/wifi';
  const url = new URL(path.startsWith('/') ? path : '/wifi', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) if (new URL(w.url).origin === self.location.origin && 'focus' in w) { await w.navigate(url); return w.focus(); }
    return self.clients.openWindow(url);
  })());
});
