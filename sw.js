// Service worker: network-first for everything on this origin, cache as the offline fallback.
// With network-first there is no need to bump a version for every content change: online users
// always get the newest files, offline users get the last copy they saw.
const CACHE_NAME = 'dab-cache-v20';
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
  './js/text.js',
  './js/search.js',
  './js/cloze.js',
  './js/srs.js',
  './js/speech.js',
  './js/daily.js',
  './js/ui-daily.js',
  './js/ui-practice.js',
  './js/ui-dashboard.js',
  './js/ui-vocab.js',
  './js/ui-train.js',
  './js/ui-dialogues.js',
  './js/ui-speaking.js',
  './js/ui-roleplay.js',
  './js/ui-settings.js',
  './js/genus.js',
  './js/ui-genus.js',
  './js/reports.js',
  './js/texts.js',
  './js/ui-texts.js',
  './js/ward.js',
  './js/ui-ward.js',
  './data/manifest.json',
  './data/vocab/everyday.json',
  './data/vocab/everyday-2.json',
  './data/vocab/everyday-3.json',
  './data/vocab/everyday-4.json',
  './data/vocab/everyday-5.json',
  './data/vocab/everyday-6.json',
  './data/vocab/everyday-7.json',
  './data/vocab/everyday-8.json',
  './data/vocab/everyday-9.json',
  './data/vocab/everyday-10.json',
  './data/vocab/everyday-11.json',
  './data/vocab/everyday-12.json',
  './data/vocab/everyday-13.json',
  './data/vocab/everyday-14.json',
  './data/vocab/everyday-15.json',
  './data/vocab/everyday-16.json',
  './data/vocab/everyday-17.json',
  './data/vocab/everyday-18.json',
  './data/vocab/everyday-19.json',
  './data/vocab/everyday-20.json',
  './data/vocab/everyday-21.json',
  './data/vocab/everyday-22.json',
  './data/vocab/work.json',
  './data/vocab/work-2.json',
  './data/vocab/work-3.json',
  './data/vocab/work-4.json',
  './data/vocab/work-5.json',
  './data/vocab/work-6.json',
  './data/vocab/work-7.json',
  './data/vocab/work-8.json',
  './data/vocab/work-9.json',
  './data/vocab/work-10.json',
  './data/vocab/work-11.json',
  './data/vocab/work-12.json',
  './data/vocab/medical.json',
  './data/vocab/medical-2.json',
  './data/vocab/medical-3.json',
  './data/vocab/medical-4.json',
  './data/vocab/medical-5.json',
  './data/vocab/medical-6.json',
  './data/vocab/medical-7.json',
  './data/vocab/medical-8.json',
  './data/vocab/medical-9.json',
  './data/vocab/medical-10.json',
  './data/vocab/medical-11.json',
  './data/vocab/medical-12.json',
  './data/vocab/medical-13.json',
  './data/vocab/medical-14.json',
  './data/vocab/medical-15.json',
  './data/vocab/medical-16.json',
  './data/vocab/medical-17.json',
  './data/vocab/medical-18.json',
  './data/vocab/medical-19.json',
  './data/vocab/medical-20.json',
  './data/vocab/medical-21.json',
  './data/vocab/medical-22.json',
  './data/vocab/medical-23.json',
  './data/vocab/medical-24.json',
  './data/vocab/c1-1.json',
  './data/vocab/c1-2.json',
  './data/dialogues.json',
  './data/speaking.json',
  './data/roleplays.json',
  './data/daily.json',
  './data/texts.json',
  './data/ward.json'
];
const NETWORK_TIMEOUT_MS = 4000;

// Install caches the files one by one: with cache.addAll a single failed download (a flaky connection
// during the 12 MB of vocabulary) would abort the whole install. A file that fails here is copied from
// the previous cache if it is there, and is cached anyway the next time it is fetched online.
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const failed = [];
    await Promise.all(CORE_ASSETS.map(async (url) => {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) throw new Error(String(res.status));
        await cache.put(url, res);
      } catch (e) { failed.push(url); }
    }));
    for (const url of failed) {
      const old = await caches.match(url);
      if (old) await cache.put(url, old);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function fetchWithTimeout(request) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), NETWORK_TIMEOUT_MS);
    // no-cache = always revalidate with the server. Without it the browser's own HTTP cache (GitHub Pages
    // allows ~10 minutes) can hand out an old app.js next to a new index.html, which breaks navigation.
    fetch(request, { cache: 'no-cache' }).then((res) => { clearTimeout(timer); resolve(res); }, (err) => { clearTimeout(timer); reject(err); });
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // AI requests etc. are never cached

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const res = await fetchWithTimeout(req);
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) return cached;
      if (req.mode === 'navigate') {
        const shell = await cache.match('./index.html');
        if (shell) return shell;
      }
      return new Response('Offline and not cached yet.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
    }
  })());
});
