// 搓手对战 · Service Worker（PWA 离线壳）
const VERSION = 'cuoshou-v1.7.1-events-art';
const SHELL = [
  '/', '/index.html', '/style.css', '/app.js', '/rules.js', '/team-ai.js',
  '/manifest.webmanifest', '/favicon.ico', '/icons/favicon-32.png',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-512-maskable.png',
  '/icons/apple-touch-icon.png',
  '/events/sheep-fireworks.jpg', '/events/fireworks.jpg',
];
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(VERSION).then(cache => cache.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
function put(req, res) {
  if (!res || !res.ok) return res;
  const copy = res.clone();
  caches.open(VERSION).then(c => c.put(req, copy)).catch(() => {});
  return res;
}
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/avatars/') || url.pathname === '/healthz') return;
  event.respondWith(
    fetch(req).then(res => put(req, res)).catch(() => caches.match(req).then(cached => {
      if (cached) return cached;
      if (req.mode === 'navigate') return caches.match('/index.html').then(r => r || caches.match('/'));
      return new Response('离线中', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }))
  );
});
