// very tiny cache
self.addEventListener('install', e => {
  e.waitUntil(caches.open('assistant-v1').then(c => c.addAll([
    '/assistant/',
    '/assistant/index.html',
    '/assistant/app.js',
    '/assistant/manifest.webmanifest'
  ])));
});
self.addEventListener('fetch', e => {
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
