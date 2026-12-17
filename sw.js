const cache = 'laundrypro-' + self.registration.scope + '-v2.0-operations'
const files = [
  'index.html',
  'manifest.json',
  'style.css',
  'operations.css',
  'operations.js',
  'assets/illustrations/dryer.svg',
  'assets/illustrations/combo.svg',
  'shared.js',
  'offline.js',
  'printer.js',
  'app.js',
  'pos.js',
  'manage.js',
  'main.js',
  'assets/fonts/inter.woff2',
  'assets/fonts/inter-ext.woff2',
  'assets/images/print-test.png',
  'assets/icons/icons.js',
  'assets/icons/180.png',
  'assets/icons/192.png',
  'assets/icons/512.png',
  'assets/icons/1024.png',
  'assets/illustrations/washer.svg',
  'assets/illustrations/basket.svg',
]
const shell = new Set(files.map((f) => new URL(f, self.registration.scope).href))
self.addEventListener('install', (e) => e.waitUntil(caches.open(cache).then((c) => c.addAll(files))))
self.addEventListener('message', (e) => {
  if (e.data === 'apply') self.skipWaiting()
})
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('laundrypro-' + self.registration.scope + '-') && k !== cache)
            .map((k) => caches.delete(k)),
        ),
      ),
  ),
)
self.addEventListener('fetch', (e) => {
  // The online home page can be the customer tracker. Never cache a private code or order.
  if (e.request.method === 'GET' && e.request.url === self.registration.scope) {
    e.respondWith(fetch(e.request).catch(async () => (await caches.open(cache)).match('index.html')))
    return
  }
  if (e.request.method === 'GET' && shell.has(e.request.url))
    e.respondWith(caches.open(cache).then(async (c) => (await c.match(e.request)) || fetch(e.request)))
})
