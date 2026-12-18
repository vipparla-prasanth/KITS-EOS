const CACHE_NAME = 'kits-eos-public-v3';

const PRECACHE_ASSETS = [
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  '/college_logo.png',
  '/sounds/registration-success.mp3'
];

function isValidCachedAsset(url, response) {
  if (!response || !response.ok || response.status !== 200) {
    return false;
  }
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const path = url.pathname.toLowerCase();

  // Never serve HTML SPA fallback as a JS/CSS/font/image asset
  if (contentType.includes('text/html')) {
    return false;
  }
  if ((path.endsWith('.js') || path.endsWith('.mjs')) && !contentType.includes('javascript')) {
    return false;
  }
  if (path.endsWith('.css') && !contentType.includes('text/css')) {
    return false;
  }
  return true;
}

// Install: Precache non-HTML static icons/media resiliently and activate immediately
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        PRECACHE_ASSETS.map((asset) =>
          cache.add(asset).catch((err) => {
            console.warn('[SW-PUBLIC] Precache individual asset notice:', asset, err);
          })
        )
      );
    })
  );
});

// Activate: Enable navigation preload, evict old caches from previous deployments and claim clients
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable().catch(() => {});
      }
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

// Message: Support programmatic skipWaiting and cache invalidation on chunk recovery
self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event.data.type === 'CLEAR_CACHES') {
    event.waitUntil(
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('kits-eos'))
            .map((key) => caches.delete(key))
        )
      )
    );
  }
});

// Fetch: Strict security and network-first HTML navigation (never serve stale HTML while online)
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') {
    return;
  }

  const url = new URL(event.request.url);

  // STRICT SECURITY BOUNDARY:
  // Never intercept or cache Supabase Auth, REST, Storage, RPCs, or Functions
  if (
    url.hostname.includes('supabase.co') ||
    url.hostname.includes('supabase.in') ||
    url.pathname.includes('/rest/v1') ||
    url.pathname.includes('/auth/v1') ||
    url.pathname.includes('/storage/v1') ||
    url.pathname.includes('/functions/v1')
  ) {
    return;
  }

  // Never intercept Google OAuth or identity provider endpoints
  if (
    url.hostname.includes('google') ||
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('gstatic.com')
  ) {
    return;
  }

  // Never intercept or cache authenticated requests
  if (event.request.headers.has('Authorization')) {
    return;
  }

  // Never intercept version.json or sw.js — allow native browser network fetch
  if (url.origin === self.location.origin && (url.pathname === '/version.json' || url.pathname === '/sw.js')) {
    return;
  }

  // SPA Navigation requests: Strict Network-First (never time out into stale HTML from an older build)
  if (event.request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const preloadResponse = await event.preloadResponse;
          if (preloadResponse && preloadResponse.ok) {
            const ct = (preloadResponse.headers.get('content-type') || '').toLowerCase();
            if (ct.includes('text/html')) {
              const clone = preloadResponse.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', clone)).catch(() => {});
            }
            return preloadResponse;
          }

          const networkRes = await fetch(event.request, { cache: 'no-store' });
          if (networkRes && networkRes.ok) {
            const ct = (networkRes.headers.get('content-type') || '').toLowerCase();
            if (ct.includes('text/html')) {
              const clone = networkRes.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', clone)).catch(() => {});
            }
          }
          return networkRes;
        } catch {
          // Offline fallback only when network genuinely fails
          const cachedIndex = await caches.match('/index.html');
          if (cachedIndex) return cachedIndex;

          const cachedRoot = await caches.match('/');
          if (cachedRoot) return cachedRoot;

          return new Response(
            '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Offline - KITS EOS</title></head><body style="font-family:sans-serif;text-align:center;padding:2rem;"><h2>Offline</h2><p>Unable to connect to the network. Please check your internet connection.</p></body></html>',
            {
              status: 503,
              statusText: 'Service Unavailable',
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            }
          );
        }
      })()
    );
    return;
  }

  // 1. Hashed, immutable bundle assets in /assets/: Cache-first with strict content-type validation
  if (url.origin === self.location.origin && url.pathname.startsWith('/assets/')) {
    event.respondWith(
      (async () => {
        const cachedResponse = await caches.match(event.request);
        if (cachedResponse) {
          if (isValidCachedAsset(url, cachedResponse)) {
            return cachedResponse;
          }
          // Evict any poisoned cache entry (e.g. HTML cached under an asset URL)
          caches.open(CACHE_NAME).then((cache) => cache.delete(event.request)).catch(() => {});
        }

        const networkResponse = await fetch(event.request);
        if (isValidCachedAsset(url, networkResponse)) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseClone)).catch(() => {});
        }
        return networkResponse;
      })()
    );
    return;
  }

  // 2. Other same-origin static assets: Network-first with cache fallback
  const isStaticAsset =
    /\.(?:js|css|png|jpg|jpeg|svg|ico|webp|webmanifest|woff|woff2|ttf|eot|mp3)$/i.test(url.pathname) ||
    ['script', 'style', 'image', 'font', 'audio'].includes(event.request.destination);

  if (url.origin === self.location.origin && isStaticAsset) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (isValidCachedAsset(url, response)) {
            const responseClone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseClone)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cachedAsset = await caches.match(event.request);
          if (cachedAsset && isValidCachedAsset(url, cachedAsset)) {
            return cachedAsset;
          }

          return new Response('', {
            status: 504,
            statusText: 'Gateway Timeout',
          });
        })
    );
  }
});
