/* Service Worker for Bolo v0.9 */
const CACHE_NAME = 'bolo-shell-v0.9';
const APP_SHELL = [
  './',
  './index.html',
  './landing.html',
  './privacy.html',
  './terms.html',
  './manifest.json',
  './css/app.css',
  './js/app.js',
  './js/db.js',
  './js/sync.js',
  './js/search.js',
  './js/cleanup.js',
  './js/prompts.js',
  './js/llm.js',
  './js/asr/engine.js',
  './js/asr/worker.js',
  './js/asr/threads.js',
  './js/asr/helper.js',
  './js/asr/packs.js',
  './js/asr/tinyasr-core.js',
  './vendor/tinyasr/tinyasr.wasm',
  './vendor/tinyasr/tinyasr-relaxed.wasm',
  './fonts/geist.woff2',
  './fonts/geist-mono.woff2',
  './fonts/instrument-serif.woff2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

function withIsolationHeaders(response) {
  if (!response || response.status === 0) return response;
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return withIsolationHeaders(res);
        })
        .catch(() => cached && withIsolationHeaders(cached));
      return cached ? withIsolationHeaders(cached) : networkFetch;
    })
  );
});
