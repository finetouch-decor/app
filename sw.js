// Service worker do PWA do ERP Fine Touch.
//
// Rede primeiro, e so para icone/logo/manifest. Nunca guarda HTML, CSS, JS de
// pagina, nem nada de /api/ ou de outro dominio (Supabase incluido). Pagina de
// ERP mostra dado financeiro: uma copia velha e pior do que ficar sem rede.
const CACHE_NAME = 'ft-erp-shell-v2';

function isStaticIcon(url) {
  return url.pathname === '/manifest.json'
    || url.pathname.startsWith('/icons/')
    || /^\/logo-.*\.(png|jpg|jpeg|svg|webp|ico)$/i.test(url.pathname);
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (req.destination === 'document' || url.pathname.endsWith('.html') || url.pathname.endsWith('.js') || url.pathname.endsWith('.css')) return;
  if (!isStaticIcon(url)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const res = await fetch(req);
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const cached = await cache.match(req);
      if (cached) return cached;
      throw err;
    }
  })());
});
