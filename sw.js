// IronLog service worker: makes the app work offline and keeps it up to date.
//
// RELEASING A CHANGE: bump VERSION below AND `APP_VERSION` near the top of the
// <script> in index.html to the same number. Phones pick the new version up the
// next time the app is opened or brought back to the foreground.
const VERSION = '4';
const CACHE_VERSION = 'ironlog-v' + VERSION;

const INDEX_URL = new URL('./index.html', self.location).href;
const SCOPE_PATH = new URL('./', self.location).pathname; // e.g. /IronLogs/
const NAV_TIMEOUT_MS = 3000;

const APP_SHELL = [
  './index.html',
  './manifest.webmanifest',
  './icons/logo-96.png',
  './icons/icon-maskable-512.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

// Third-party scripts/styles the page loads from CDNs.
const CDN_ASSETS = [
  'https://cdn.tailwindcss.com/3.4.17',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js',
  'https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js',
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap'
];

const RUNTIME_HOSTS = new Set([
  'cdn.tailwindcss.com',
  'cdn.jsdelivr.net',
  'unpkg.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
]);

async function precacheCdn(cache, url) {
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'reload' });
    if (res.ok) return cache.put(url, res);
  } catch (e) {
    // fall through to no-cors
  }
  try {
    const res = await fetch(url, { mode: 'no-cors', credentials: 'omit', cache: 'reload' });
    await cache.put(url, res);
  } catch (e) {
    // Offline during install: it will be cached on first successful load instead.
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      // cache: 'reload' skips the browser's HTTP cache (GitHub Pages sends max-age=600),
      // so the new version is filled with the new files, not stale copies of the old ones.
      await cache.addAll(APP_SHELL.map((u) => new Request(u, { cache: 'reload' })));
      await Promise.all(CDN_ASSETS.map((url) => precacheCdn(cache, url)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('ironlog-') && k !== CACHE_VERSION).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

function isHtml(res) {
  return (res.headers.get('Content-Type') || '').toLowerCase().startsWith('text/html');
}

// The app page: network first (so a deploy shows up right away), falling back to the
// cached copy when offline or when the network takes longer than NAV_TIMEOUT_MS.
async function handleAppNavigation(event) {
  const cache = await caches.open(CACHE_VERSION);
  // no-cache: always ask the server (a cheap 304 when nothing changed) instead of
  // trusting the browser's HTTP cache.
  const network = fetch(event.request.url, { cache: 'no-cache', credentials: 'same-origin' });
  const stored = network
    .then((res) => (res.ok && !res.redirected && isHtml(res) ? cache.put(INDEX_URL, res.clone()) : null))
    .catch(() => {});
  event.waitUntil(stored);

  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(resolve, NAV_TIMEOUT_MS, null);
  });
  try {
    const res = await Promise.race([network, timeout]);
    // (a redirected response can't be handed to a navigation as-is)
    if (res && res.ok) return res.redirected ? new Response(res.body, res) : res;
  } catch (e) {
    // offline: use the cache
  } finally {
    clearTimeout(timer);
  }

  const cached = (await cache.match(INDEX_URL)) || (await caches.match(INDEX_URL));
  if (cached) return cached;
  try {
    return await network;
  } catch (e) {
    return new Response('Offline', { status: 503, statusText: 'Offline' });
  }
}

// Files the page uses: answer from cache immediately (fast on bad gym Wi-Fi) and
// refresh the cache in the background.
async function handleAsset(event, sameOrigin) {
  const req = event.request;
  const cache = await caches.open(CACHE_VERSION);
  const cached = await cache.match(req);

  const network = fetch(req, sameOrigin ? { cache: 'no-cache' } : undefined)
    .then((res) => {
      // Never replace a good copy with an error. Opaque (no-cors) responses hide their
      // status, so they are only stored when nothing is cached yet.
      if (res && (res.ok || (res.type === 'opaque' && !cached))) {
        return cache.put(req, res.clone()).catch(() => {}).then(() => res);
      }
      return res;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  const res = await network;
  return res || new Response('Offline', { status: 503, statusText: 'Offline' });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;

  if (req.mode === 'navigate') {
    // Only the app itself is cached as a page. Anything else (e.g. opening
    // manifest.webmanifest directly) goes straight to the network.
    if (sameOrigin && (url.pathname === SCOPE_PATH || url.pathname === SCOPE_PATH + 'index.html')) {
      event.respondWith(handleAppNavigation(event));
    }
    return;
  }

  if (!sameOrigin && !RUNTIME_HOSTS.has(url.hostname)) return;
  event.respondWith(handleAsset(event, sameOrigin));
});
