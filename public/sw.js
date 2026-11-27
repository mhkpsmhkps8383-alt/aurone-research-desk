// سرویس‌ورکر سبک: پوستهٔ برنامه کش می‌شود تا آیکون و صفحه آفلاین هم بالا بیاید.
// داده‌ها (/api/…) هیچ‌وقت کش نمی‌شوند.
const CACHE = 'assistant-v27';
const SHELL = [
  '/',
  '/style.css?v=27',
  '/app.js?v=27',
  '/summarize.js?v=27',
  '/openalex.js?v=27',
  '/pubchem.js?v=27',
  '/sources.js?v=27',
  '/ocr.js?v=27',
  '/extract.js?v=27',
  '/figures.js?v=27',
  '/chembl.js?v=27',
  '/import.js?v=27',
  '/phrase.js?v=27',
  '/translate.js?v=27',
  '/sketch.js?v=27',
  '/reshiki.js?v=27',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // همیشه مستقیم از سرور
  // ReShiki ده‌ها مگابایت wasm است. اینجا کپیِ بازشده کش می‌شود و سهمیهٔ
  // ذخیره‌سازی را پر می‌کند؛ پس می‌سپاریمش به کش خود مرورگر، که نسخهٔ فشرده
  // را نگه می‌دارد و سرور هم برایش «immutable» فرستاده است.
  if (url.pathname.startsWith('/vendor/')) return;

  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match('/'))),
  );
});
