// Offline cache for Alung Violin. Bump VERSION when files change.
const VERSION = 'alung-violin-v7';
const CORE = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/app.js', 'js/audio.js', 'js/practice.js', 'js/musicxml.js', 'js/tuner.js', 'js/metronome.js', 'js/fingerboard.js', 'js/library.js', 'js/viewer.js',
  'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs',
  'icons/icon-192.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Network first for the app shell (so updates arrive), cache fallback when offline.
// Big vendor files (pdf.js, fonts, cmaps) are cache first.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const isVendor = req.url.includes('/vendor/');
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    if (isVendor) {
      const hit = await cache.match(req);
      if (hit) return hit;
    }
    try {
      // revalidate with the server so updates are not held back by the HTTP cache
      const res = await fetch(req, isVendor ? {} : { cache: 'no-cache' });
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch {
      return (await cache.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? cache.match('index.html') : Response.error());
    }
  })());
});
