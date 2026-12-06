
'use strict';

// ROTTA Secure PWA - aggiornamento cache 2.1
// La cache conserva soltanto risorse statiche pubbliche.
const CACHE_NAME = 'rotta-secure-v2-1';

const APP_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './favicon.svg'
];

const ALLOWED_PATHS = new Map(
  APP_ASSETS.map(path => {
    const url = new URL(path, self.registration.scope);
    return [url.pathname, url.href];
  })
);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const resources = APP_ASSETS.map(
      path => new Request(
        new URL(path, self.registration.scope).href,
        {cache: 'reload'}
      )
    );
    await cache.addAll(resources);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter(
        name => name.startsWith('rotta-secure-') &&
                name !== CACHE_NAME
      ).map(name => caches.delete(name))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const canonicalUrl = ALLOWED_PATHS.get(url.pathname);
  if (!canonicalUrl) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request, {
        cache: 'no-store'
      });

      if (!response.ok || response.type !== 'basic') {
        throw new Error(
          `Risposta HTTP non valida: ${response.status}`
        );
      }

      const cache = await caches.open(CACHE_NAME);
      await cache.put(canonicalUrl, response.clone());

      return response;
    } catch (error) {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(canonicalUrl)) ||
             Response.error();
    }
  })());
});
