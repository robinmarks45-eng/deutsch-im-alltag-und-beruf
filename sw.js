const CACHE_NAME = 'dab-cache-v2';
const CORE_ASSETS = [
  './',
  './index.html',
  './css/styles.css',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-192.svg',
  './icons/icon-512.svg',
  './js/app.js',
  './js/store.js',
  './js/srs.js',
  './js/speech.js',
  './js/ui-dashboard.js',
  './js/ui-vocab.js',
  './js/ui-train.js',
  './js/ui-dialogues.js',
  './js/ui-speaking.js',
  './js/ui-roleplay.js',
  './data/manifest.json',
  './data/vocab/everyday.json',
  './data/vocab/work.json',
  './data/vocab/medical.json',
  './data/dialogues.json',
  './data/speaking.json',
  './data/roleplays.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for JSON data so content updates load when online, falling back to cache offline
  if (url.pathname.endsWith('.json')) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          return res;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  // Cache-first for app shell assets
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
