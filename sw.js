// Offline cache for Alung Violin. Bump VERSION when files change.
const VERSION = 'alung-violin-v25';
const CORE = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/app.js', 'js/audio.js', 'js/practice.js', 'js/musicxml.js', 'js/tuner.js', 'js/metronome.js', 'js/fingerboard.js', 'js/library.js', 'js/viewer.js',
  'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs',
  'icons/icon-192.png', 'icons/apple-touch-icon.png',
];
const PIANO = 'alung-samples-v2'; // recorded piano + violin
const PIANO_FILES = [];
for (let o = 1; o <= 7; o++) for (const n of ['C', 'Ds', 'Fs', 'A']) PIANO_FILES.push(`vendor/piano/${n}${o}.mp3`);
PIANO_FILES.push('vendor/piano/C8.mp3');
for (const n of ['G3', 'A3', 'C4', 'E4', 'G4', 'A4', 'C5', 'E5', 'G5', 'A5', 'C6', 'E6', 'G6', 'A6', 'C7']) PIANO_FILES.push(`vendor/violin/${n}.mp3`);

self.addEventListener('install', (e) => {
  e.waitUntil(Promise.all([
    caches.open(VERSION).then((c) => c.addAll(CORE)),
    // piano samples live in their own cache so app updates do not re-download them
    caches.open(PIANO).then(async (c) => { for (const u of PIANO_FILES) if (!(await c.match(u))) await c.add(u).catch(() => {}); }),
  ]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== PIANO).map((k) => caches.delete(k))))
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
    const cache = await caches.open(/\/vendor\/(piano|violin)\//.test(req.url) ? PIANO : VERSION);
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
