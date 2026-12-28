const CACHE = 'study-orbit-shell-v122';
const SHELL = ['/', '/index.html', '/orbit.css?v=0.9.0', '/orbit-buttons.css?v=0.9.6', '/orbit-archive.css?v=0.9.0', '/orbit-theme.css?v=121', '/orbit.js?v=0.9.13', '/hub-preview/calendar-core.js', '/hub-preview/core.js', '/hub-preview/schedule-amendments.js', '/ledger/core.js', '/orbit-progress.js?v=0.9.3', '/orbit-archive.js?v=0.9.1', '/pwa.js?v=0.9.1', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png', '/icons/apple-touch-icon.png', '/img/logo.webp', '/img/orbit-bg.webp', '/img/tabs/today.webp', '/img/tabs/study.webp', '/img/tabs/books.webp', '/img/tabs/report.webp', '/img/tabs/archive.webp', '/img/tabs/battle.webp'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('study-orbit-shell-') && k !== CACHE).map(k => caches.delete(k)))));
});
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  // Only the public app shell is cached. Auth, config and learning data stay online.
  if (request.method !== 'GET' || url.origin !== self.location.origin || !SHELL.includes(url.pathname + url.search)) return;
  event.respondWith(fetch(request).catch(() => caches.match(request)));
});
