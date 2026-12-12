// Troque a versão a cada deploy para o celular avisar "Nova versão".
const VERSAO = 'batalhanaval-v0.2.0';
const ARQUIVOS = ['/', '/index.html', '/404.html', '/offline.html', '/logic.js', '/vendor/three.module.js', '/vendor/OrbitControls.js', '/vendor/Water.js', '/vendor/Sky.js', '/fonts/saira-700.woff2', '/logo.webp', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSAO).then(c => c.addAll(ARQUIVOS))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('batalhanaval-') && k !== VERSAO).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'atualizar') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname === '/ws' || url.pathname === '/version.json') return;
  // página: rede primeiro (jogo online precisa da versão atual); sem rede, o app em cache (o treino funciona offline)
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/index.html').then(r => r || caches.match('/offline.html'))));
  else e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
