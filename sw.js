// CadetFlow service worker: makes the site installable and lets it open without a connection.
// - The page itself is fetched from the network first, so every push to GitHub shows up straight
//   away; the saved copy is used only when offline.
// - Libraries and fonts from CDNs are served from the cache and refreshed in the background.
// - Supabase (data and sign-in) is never cached.
// - Shows notifications pushed by the Supabase function cadetflow-api; tapping one opens the
//   parade (?parade=id) or page (?page=uniform) it is about.
const VERSION = 'cadetflow-v12';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/favicon-48.png', './icons/badge-96.png', './icons/emblem.png', './cadetflow.css', './lib/supabase-2.121.0.js'];
const SLOW_MS = 3000; // on a weak signal, show the saved page after this long instead of waiting for the network
const CDN_HOSTS = ['cdn.sheetjs.com', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    // Libraries carry their version in the name, so a saved copy never goes stale.
    if (url.pathname.includes('/lib/')) {
      event.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
        return res;
      })));
      return;
    }
    // Network first: fresh page when online, saved copy when offline or when the network is slow (the
    // answer still refreshes the saved copy). `no-cache` asks GitHub whether the page changed (cheap
    // when it hasn't) instead of trusting its 10-minute cache.
    const saved = () => caches.match(req, { ignoreSearch: true }).then(hit => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined));
    const fresh = fetch(req.url, { method: req.method, cache: 'no-cache', credentials: 'same-origin' })
      .then(async res => {
        if (res.ok) { const c = await caches.open(VERSION); await c.put(req, res.clone()); }
        return res;
      });
    event.waitUntil(fresh.catch(() => {}));
    const slow = new Promise(resolve => setTimeout(resolve, SLOW_MS)).then(saved).then(hit => hit || fresh);
    event.respondWith((req.mode === 'navigate' ? Promise.race([fresh, slow]) : fresh)
      .catch(() => saved().then(hit => hit || Response.error())));
    return;
  }

  if (CDN_HOSTS.includes(url.hostname)) {
    // Cache first, refresh in the background.
    event.respondWith(
      caches.open(VERSION).then(cache => cache.match(req).then(hit => {
        const fresh = fetch(req)
          .then(res => { if (res.ok || res.type === 'opaque') cache.put(req, res.clone()); return res; })
          .catch(() => hit || Response.error());
        return hit || fresh;
      }))
    );
  }
  // Everything else (Supabase etc.) goes straight to the network.
});

// ---- Push notifications ------------------------------------------------------------------
// Payload from cadetflow-api: { title, body, tag, url } (url relative to the site, e.g. ./?parade=id)
self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (_) { d = { body: event.data && event.data.text() }; }
  event.waitUntil(Promise.all([
    self.registration.showNotification(d.title || 'CadetFlow', {
      body: d.body || '',
      icon: './icons/icon-192.png',
      badge: './icons/badge-96.png',
      tag: d.tag || 'cadetflow',
      renotify: true,
      data: { url: d.url || './' }
    }),
    // An open page updates the bell (the notification inbox) at once.
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => list.forEach(c => c.postMessage({ type: 'pushed' })))
  ]));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || './', self.registration.scope);
  const paradeId = url.searchParams.get('parade'), page = url.searchParams.get('page');
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    // CadetFlow already open: bring it forward and show the parade or page there.
    const open = list.find(c => c.url.startsWith(self.registration.scope));
    if (open) {
      if (paradeId) open.postMessage({ type: 'open-parade', id: paradeId });
      else if (page) open.postMessage({ type: 'open-page', page });
      return open.focus();
    }
    return self.clients.openWindow(url.href);
  }));
});
