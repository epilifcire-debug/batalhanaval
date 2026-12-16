// Troque a versão a cada deploy para o celular avisar "Nova versão".
const VERSAO = 'batalhanaval-v0.4.3';
const ARQUIVOS = ['/', '/index.html', '/404.html', '/offline.html', '/logic.js?v=0.4.3', '/vendor/three.module.js', '/vendor/OrbitControls.js', '/vendor/Water.js', '/vendor/Sky.js', '/fonts/saira-700.woff2', '/logo.webp', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSAO).then(c => c.addAll(ARQUIVOS))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('batalhanaval-') && k !== VERSAO).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'atualizar') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname === '/ws' || url.pathname === '/version.json') return;
  // rede primeiro para tudo: página e scripts sempre da mesma versão (cache-first deixava o logic.js velho com a página nova)
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && ARQUIVOS.includes(url.pathname)) { const c = r.clone(); caches.open(VERSAO).then(k => k.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request).then(r => r || (e.request.mode === 'navigate' ? caches.match('/index.html').then(i => i || caches.match('/offline.html')) : Response.error()))));
});
