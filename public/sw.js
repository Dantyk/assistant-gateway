// PWA Service Worker with lifecycle management
const CACHE = 'agw-cache-v1';  // Increment version to force update
const ASSETS = [
  '/assistant/',
  '/assistant/index.html',
  '/assistant/app.js',
  '/assistant/manifest.webmanifest'
];

// Install: Cache assets and activate immediately
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();  // Activate new service worker immediately
});

// Activate: Clean up old caches and take control of pages
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();  // Take control of all pages immediately
});

// Fetch: Network-first for API, cache-first for assets
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  
  // API routes: network-first with cache fallback
  if (url.pathname.startsWith('/api/')) {
    e.respondWith(
      fetch(e.request)
        .then((r) => {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
          return r;
        })
        .catch(async () => {
          const cached = await caches.match(e.request);
          return cached || Response.error();
        })
    );
    return;
  }
  
  // Static assets & app shell: cache-first with network fallback
  e.respondWith(
    caches.match(e.request).then((response) => {
      if (response) return response;
      
      return fetch(e.request).catch(() => {
        // Offline fallback for navigation requests
        if (e.request.mode === 'navigate') {
          return caches.match('/assistant/index.html');
        }
      });
    })
  );
});
