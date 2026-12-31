// كاش مستقل للتطبيق ده — عشان ميلمسش كاش أي تطبيق تاني على نفس الدومين
const CACHE = 'alalamia-test-v10';
const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/util.js',
  'js/db.js',
  'js/logic.js',
  'js/ui.js',
  'js/views/home.js',
  'js/views/items.js',
  'js/views/parties.js',
  'js/views/receipts.js',
  'js/views/sales.js',
  'js/views/cash.js',
  'js/views/accounts.js',
  'js/views/count.js',
  'js/views/customers.js',
  'js/views/returns.js',
  'js/views/reports.js',
  'js/views/expiry.js',
  'js/views/live.js',
  'js/views/more.js',
  'js/views/settings.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => (k.indexOf('alalamia-test-') === 0 || k.indexOf('makzani-tawzee-') === 0) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put('index.html', copy));
        return res;
      }).catch(() => caches.open(CACHE).then((c) => c.match('index.html')))
    );
    return;
  }

  e.respondWith(
    caches.open(CACHE).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res && res.ok) { const copy = res.clone(); c.put(req, copy); }
      return res;
    })))
  );
});
