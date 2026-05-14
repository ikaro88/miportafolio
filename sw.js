/* Service worker para Mi Portafolio
 *
 * Estrategia:
 *  - HTML (navegación): network-first con fallback al cache (así recibes updates si hay red,
 *    pero la app abre offline mostrando lo último que viste).
 *  - Recursos propios (manifest, iconos): cache-first.
 *  - Librerías de CDN (Chart.js, html2canvas): cache-first, se piden una sola vez.
 *  - APIs de precios (stooq, mindicador, twelvedata, etc.): network-only, jamás cachear
 *    porque los precios cambian y deben ser frescos. Si no hay red, la app maneja el error
 *    a nivel JS y permite ingresar precios manualmente.
 *
 * Para forzar un update del SW (por ejemplo si cambias estos paths), incrementa CACHE_VERSION.
 */
const CACHE_VERSION = 'v1';
const STATIC_CACHE  = `portafolio-static-${CACHE_VERSION}`;
const RUNTIME_CACHE = `portafolio-runtime-${CACHE_VERSION}`;

// Recursos locales que precacheamos al instalar
const PRECACHE_URLS = [
  './',
  './portafolio.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable.png',
  './apple-touch-icon.png',
  './favicon.png'
];

// Hostnames de CDN que vale la pena cachear (cache-first, larga vida)
const CDN_HOSTS = new Set([
  'cdn.jsdelivr.net',
  'cdnjs.cloudflare.com'
]);

// Hostnames de API que NUNCA debemos cachear — los precios deben ser frescos
const API_HOSTS = new Set([
  'api.allorigins.win',
  'api.codetabs.com',
  'cors.eu.org',
  'stooq.com',
  'api.twelvedata.com',
  'mindicador.cl',
  'api.frankfurter.app',
  'open.er-api.com'
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names
          .filter((n) => n !== STATIC_CACHE && n !== RUNTIME_CACHE)
          .map((n) => caches.delete(n))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // Solo manejamos GET. Cualquier otra cosa (POST etc.) pasa directo a la red.
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch { return; }

  // 1. APIs de precios: network-only, nunca cachear
  if (API_HOSTS.has(url.hostname)) {
    return; // dejar que el navegador haga el fetch normal
  }

  // 2. Navegación (la pestaña pidiendo el HTML): network-first
  if (req.mode === 'navigate' || (req.destination === 'document')) {
    event.respondWith(networkFirst(req));
    return;
  }

  // 3. CDN externo conocido: cache-first
  if (CDN_HOSTS.has(url.hostname)) {
    event.respondWith(cacheFirst(req, RUNTIME_CACHE));
    return;
  }

  // 4. Same-origin (manifest, iconos, etc.): cache-first
  if (url.origin === self.location.origin) {
    event.respondWith(cacheFirst(req, STATIC_CACHE));
    return;
  }

  // 5. Cualquier otra cosa: pass-through
});

async function networkFirst(req) {
  try {
    const fresh = await fetch(req);
    // Guardar copia en el cache para soporte offline futuro
    const cache = await caches.open(STATIC_CACHE);
    cache.put(req, fresh.clone()).catch(() => {});
    return fresh;
  } catch (err) {
    const cached = await caches.match(req);
    if (cached) return cached;
    // Último fallback: intentar devolver el HTML principal cacheado
    const fallback = await caches.match('./portafolio.html');
    if (fallback) return fallback;
    throw err;
  }
}

async function cacheFirst(req, cacheName) {
  const cached = await caches.match(req);
  if (cached) return cached;
  const fresh = await fetch(req);
  // Solo cacheamos respuestas OK
  if (fresh && fresh.status === 200) {
    const cache = await caches.open(cacheName);
    cache.put(req, fresh.clone()).catch(() => {});
  }
  return fresh;
}
