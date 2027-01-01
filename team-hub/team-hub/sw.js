// Network-first service worker: works offline for the app shell, always fetches fresh when online.
const CACHE = 'teamhub-v20';
const MAPS = 'teamhub-maps-v1'; // minimap pictures and callouts from valorant-api.com, kept so maps still show if that site is slow or down
const SHELL = ['./', 'index.html', 'styles.css?v=20261130-redesign2', 'app.js?v=20261130-redesign2', 'config.js', 'manifest.webmanifest', 'icons/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method === 'GET' && /(^|\.)valorant-api\.com$/.test(url.hostname)) {
    e.respondWith(caches.open(MAPS).then(c => c.match(e.request).then(hit => {
      const net = fetch(e.request).then(r => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; }).catch(() => hit || Response.error());
      return hit || net;
    })));
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // never cache Supabase API calls
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});
