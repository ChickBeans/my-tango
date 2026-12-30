// 電波がなくても開けるように、アプリの部品だけを端末にとっておく（単語データはここには入らない）
const V = 'vb-3c6268b91967';
const FILES = ['./', 'style.css', 'app.js', 'lib.js', 'galaxy.js', 'manifest.webmanifest', 'en-400.woff2', 'en-700.woff2', 'num-600.woff2', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('vb-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(V).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
