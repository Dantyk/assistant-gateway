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

// Fetch: Cache-first with offline fallback
self.addEventListener('fetch', (e) => {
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
