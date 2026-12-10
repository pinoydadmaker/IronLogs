// IronLogs service worker: makes the app work offline and keeps it up to date.
//
// RELEASING A CHANGE: bump VERSION below AND the `?v=` number on the styles.css
// <link> in index.html (the app version) to the same number. Phones pick the new
// version up the next time the app is opened or brought back to the foreground.
const VERSION = '15';
const CACHE_VERSION = 'ironlog-v' + VERSION;

const INDEX_URL = new URL('./index.html', self.location).href;
const SCOPE_PATH = new URL('./', self.location).pathname; // e.g. /IronLogs/
const NAV_TIMEOUT_MS = 3000;

// Everything the app needs, all served from this site (no CDNs).
// Add new files here when you add them to the repo.
// styles.css and the chart file are requested with ?v=<version> so a new page always
// gets matching files. The font never changes (if you replace it, give it a new file name).
const APP_SHELL = [
  './index.html',
  './styles.css?v=' + VERSION,
  './fonts/inter-latin-wght-normal.woff2',
  './vendor/chart.umd.js?v=' + VERSION,
  './manifest.webmanifest',
  './icons/logo-96.png',
  './icons/icon-maskable-512.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      // cache: 'reload' skips the browser's HTTP cache (GitHub Pages sends max-age=600),
      // so the new version is filled with the new files, not stale copies of the old ones.
      await cache.addAll(APP_SHELL.map((u) => new Request(u, { cache: 'reload' })));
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

// The page asks which version is in charge, to know whether it needs to reload
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: VERSION });
  }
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
    const res = await network;
    return res.redirected ? new Response(res.body, res) : res; // same unwrapping as above
  } catch (e) {
    return new Response('Offline', { status: 503, statusText: 'Offline' });
  }
}

// Files the page uses: answer from cache immediately (fast on bad gym Wi-Fi) and
// refresh the cache in the background.
async function handleAsset(event) {
  const req = event.request;
  const cache = await caches.open(CACHE_VERSION);
  const cached = await cache.match(req);

  // no-cache: revalidate with the server instead of trusting the HTTP cache
  const network = fetch(req, { cache: 'no-cache' })
    .then((res) => {
      // Never replace a good copy with an error response.
      if (res && res.ok && res.type === 'basic') {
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

  if (!sameOrigin) return;
  event.respondWith(handleAsset(event));
});

// "Rest over" notification from the IronLogs push service (push/ in the repo): sent when a rest ends
// while the app is in the background. The text is fixed here; the message only says which rest it was.
const REST_TAG = 'ironlogs-rest';
self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification('Rest over', {
      body: 'Time for your next set 💪',
      tag: REST_TAG,
      renotify: true,
      icon: './icons/icon-192.png',
      badge: './icons/logo-96.png'
    })
  );
});

// Tapping the notification opens the app (or brings it to the front)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const app = windows.find((c) => new URL(c.url).pathname.startsWith(SCOPE_PATH));
      if (app) {
        try {
          return await app.focus();
        } catch (e) {
          // fall through and open a new window
        }
      }
      return self.clients.openWindow(SCOPE_PATH);
    })()
  );
});
