const CACHE = 'pwa-SUPERENALOTTO_ANALYZER_V6_3-v2';
const CORE = [
  './', './index.html', './styles.css', './app-v63.js', './v63-single.js',
  './data/estrazioni.json', './data/backtest.json', './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './icon-maskable-192.png',
  './icon-maskable-512.png', './apple-touch-icon.png', './favicon.ico'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(fetch(req).then(response => {
    if (response.ok) {
      const isData = url.pathname.endsWith('/data/estrazioni.json') || url.pathname.endsWith('/data/backtest.json');
      const canonicalUrl = isData ? './data/' + url.pathname.split('/').pop() : req;
      caches.open(CACHE).then(cache => cache.put(canonicalUrl, response.clone())).catch(() => {});
    }
    return response;
  }).catch(async () => {
    // Restituisci JSON a richieste JSON, non l'HTML della pagina.
    if (url.pathname.endsWith('/data/estrazioni.json') || url.pathname.endsWith('/data/backtest.json')) {
      return await caches.match('./data/' + url.pathname.split('/').pop()) || Response.error();
    }
    return await caches.match(req, { ignoreSearch: true }) ||
      (req.mode === 'navigate' ? await caches.match('./index.html') : Response.error());
  }));
});
