/* Service Worker for Bolo v1.2
 * App code: network-first (updates show on the next open), cache fallback offline.
 * Fonts, icons and the ~0.9 MB TinyASR wasm: cache-first, and the wasm is only
 * downloaded when offline speech is first used instead of on every first visit.
 * Same-origin asset matches ignore query strings, so ?v= cache busting is no
 * longer needed on three separate hand-edited lists.
 */
const CACHE_NAME = 'bolo-shell-v1.3.4';
const APP_SHELL = [
  './',
  './index.html',
  './landing.html',
  './privacy.html',
  './terms.html',
  './manifest.json',
  './css/app.css',
  './css/effects.css',
  './js/app.js',
  './js/effects.js',
  './js/state.js',
  './js/ui.js',
  './js/db.js',
  './js/sync.js',
  './js/search.js',
  './js/cleanup.js',
  './js/prompts.js',
  './js/llm.js',
  './js/insights.js',
  './js/asr/engine.js',
  './js/asr/worker.js',
  './js/asr/threads.js',
  './js/asr/helper.js',
  './js/asr/packs.js',
  './js/asr/tinyasr-core.js',
  './js/views/notes.js',
  './js/views/ask.js',
  './js/views/journal.js',
  './js/views/insights.js',
  './js/views/settings.js',
  './icons/icon-192.png',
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

  const isStatic = /\.(woff2|wasm|png|jpg|svg)$/.test(url.pathname);
  event.respondWith(isStatic ? cacheFirst(request) : networkFirst(request));
});

async function cacheFirst(request) {
  const cached = await caches.match(request, { ignoreSearch: true });
  if (cached) return withIsolationHeaders(cached);
  const res = await fetch(request);
  if (res && res.ok) {
    const copy = res.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
  }
  return withIsolationHeaders(res);
}

async function networkFirst(request) {
  try {
    // On a slow connection fall back to the cached copy after 4 s.
    const res = await Promise.race([
      fetch(request),
      new Promise((resolve, reject) => setTimeout(async () => {
        const cached = await caches.match(request, { ignoreSearch: true });
        cached ? resolve(cached) : reject(new Error('timeout'));
      }, 4000))
    ]);
    if (res && res.ok) {
      const copy = res.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
    }
    return withIsolationHeaders(res);
  } catch (err) {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return withIsolationHeaders(cached);
    if (request.mode === 'navigate') {
      const shell = await caches.match('./index.html');
      if (shell) return withIsolationHeaders(shell);
    }
    throw err;
  }
}
