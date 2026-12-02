'use strict';

const CACHE_NAME = 'dubai-pro-shell-v3';
const SHARED_MEDIA_CACHE = 'dubai-pro-shared-media-v1';
const SHARED_MEDIA_URL = '/__dubai_shared_video__';
const APP_SHELL = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-180.png',
  '/icons/icon-512-maskable.png',
  '/mp4-muxer.js'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME && key !== SHARED_MEDIA_CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.method === 'POST' && url.pathname === '/share-video') {
    event.respondWith((async () => {
      try {
        const data = await request.formData();
        const files = data.getAll('video').filter(file => file && file.size > 0);
        const file = files[0];
        if (!file) {
          const link = String(data.get('url') || data.get('text') || '').trim();
          if (/^https?:\/\//i.test(link)) return Response.redirect('/?sharedUrl=' + encodeURIComponent(link), 303);
          return Response.redirect('/?shareError=storage', 303);
        }
        // Arquivos muito grandes devem voltar pelo seletor do sistema; evita OOM no celular.
        if (file.size > 150 * 1024 * 1024) return Response.redirect('/?shareError=storage', 303);
        const cache = await caches.open(SHARED_MEDIA_CACHE);
        await cache.put(SHARED_MEDIA_URL, new Response(file, {
          headers: {
            'Content-Type': file.type || 'video/mp4',
            'Content-Length': String(file.size),
            'X-Dubai-Filename': encodeURIComponent(file.name || 'video.mp4')
          }
        }));
        return Response.redirect('/?sharedVideo=1', 303);
      } catch (_) {
        return Response.redirect('/?shareError=storage', 303);
      }
    })());
    return;
  }

  if (request.method === 'GET' && url.pathname === SHARED_MEDIA_URL) {
    event.respondWith(caches.open(SHARED_MEDIA_CACHE).then(cache => cache.match(SHARED_MEDIA_URL)).then(response => response || new Response('Arquivo compartilhado não encontrado.', { status: 404 })));
    return;
  }

  if (request.method !== 'GET' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put('/', response.clone())));
      return response;
    }).catch(async () => (await caches.match('/')) || new Response('O DubAI PRO precisa de conexão para processar dublagens. Conecte-se à internet e tente novamente.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })));
    return;
  }

  if (APP_SHELL.includes(url.pathname)) {
    event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
      if (response.ok) event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone())));
      return response;
    })));
  }
});
