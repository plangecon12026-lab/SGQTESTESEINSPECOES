const CACHE_NAME = 'sgq-pwa-v38-vercel';
const APP_SHELL = [
  '/',
  '/novo-relatorio',
  '/nova-inspecao',
  '/inspecoes',
  '/cronograma',
  '/relatorios',
  '/manifest.webmanifest',
  '/torque-template.xlsx',
  '/topography-template.xlsx',
  '/visual-solda-template.xlsx',
  '/liquido-penetrante-template.xlsx',
  '/fabrica-dimensional-template.xlsx',
  '/fabrica-lp-template.xlsx',
  '/fabrica-visual-solda-template.xlsx',
  '/template.docx',
  '/logo-1.jpeg',
  '/logo-2.png',
  '/icons/sgq-192.png',
  '/icons/sgq-512.png',
  '/icons/sgq-maskable-512.png',
  '/icons/qist-q-64.png',
  '/icons/qist-q-180.png',
  '/icons/qist-q-192.png',
  '/icons/qist-q-512.png',
  '/icons/qist-q-maskable-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => Promise.allSettled(APP_SHELL.map(path => cache.add(new Request(path, {cache: 'reload'}))))));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('sgq-pwa-') && key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gestao/ram'))) return;

  const routePayload = url.pathname.endsWith('.rsc') || url.searchParams.has('_rsc') || request.headers.get('RSC') === '1' || (request.headers.get('Accept') || '').includes('text/x-component');
  if (request.mode === 'navigate' || routePayload) {
    event.respondWith(
      fetch(request, {cache: 'no-store'})
        .then(response => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
          return response;
        })
        .catch(() => caches.match(request).then(cached => cached || (routePayload ? Response.error() : caches.match('/'))))
    );
    return;
  }

  // Arquivos versionados do Next.js, ícones e modelos: cache primeiro (não mudam sem trocar de nome/versão).
  const immutable = url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || /\.(xlsx|docx|png|jpe?g|svg|webmanifest)$/.test(url.pathname);
  if (immutable) {
    event.respondWith(
      caches.match(request).then(cached => cached || fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      }))
    );
    return;
  }

  // Dados de tela do Next.js (RSC) e demais pedidos: rede primeiro, cópia local só sem internet.
  event.respondWith(
    fetch(request)
      .then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request).then(cached => cached || Response.error()))
  );
});
