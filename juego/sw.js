/* Guarda el juego entero en el móvil para que funcione sin conexión.
 * Con conexión usa la versión nueva; si la red falla o tarda más de 2 segundos, la guardada. */
'use strict';
const CACHE = 'mus-juego-4';
const FILES = ['./', 'index.html', 'style.css', 'rules.js', 'brain.js', 'bots.js', 'train.js', 'modelo-1.js', 'personajes.js', 'modelos.js', 'mesa.js', 'partidas.js', 'cartas.js', 'review.js', 'review-worker.js', 'mirror.js', 'mirror-worker.js', 'ui.js',
  'entrenar.html', 'entrenar.js', 'entrenar-worker.js', 'manifest.webmanifest', '../icons/icon-180.png', '../icons/icon-192.png', '../icons/icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((keys) => Promise.all(keys.filter((k) => k.startsWith('mus-juego-') && k !== CACHE).map((k) => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), saved = await cache.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; });
    if (!saved) return net;
    return Promise.race([net.catch(() => saved), new Promise((r) => setTimeout(() => r(saved), 2000))]);
  })());
});
