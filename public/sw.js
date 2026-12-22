// IMPORTANTE: Incrementar este número cada vez que actualices la PWA
const VERSION = "1.1.1";
const CACHE_NAME = `fichadas-muni-v${VERSION}`;
const RUNTIME_CACHE = `runtime-${VERSION}`;

const urlsToCache = ["/", "/manifest.json"];

// Instalación: cachear recursos. No se llama skipWaiting: la versión nueva
// espera a que la persona toque "Actualizar" y no recarga una fichada a medias.
self.addEventListener("install", (event) => {
  console.log("[SW] Instalando versión:", VERSION);
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log("[SW] Cacheando recursos");
      return cache.addAll(urlsToCache);
    }),
  );
});

// Activación: limpiar cachés antiguas y tomar control inmediato
self.addEventListener("activate", (event) => {
  console.log("[SW] Activando versión:", VERSION);
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames.map((cacheName) => {
            if (cacheName !== CACHE_NAME && cacheName !== RUNTIME_CACHE) {
              console.log("[SW] Eliminando caché antigua:", cacheName);
              return caches.delete(cacheName);
            }
          }),
        );
      })
      .then(() => self.clients.claim()), // Tomar control de todas las pestañas inmediatamente
  );
});

const NAV_TIMEOUT_MS = 8000;

function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(request, { signal: controller.signal }).finally(() =>
    clearTimeout(timer),
  );
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.status === 200) {
      const copy = response.clone();
      const cache = await caches.open(RUNTIME_CACHE);
      await cache.put(request, copy);
    }
    return response;
  } catch {
    return Response.error();
  }
}

// Los assets de Next tienen hash: se sirven del caché. El resto es Network First.
// La navegación corta a los 8 s para que datos flojos no dejen la página colgada.
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") {
    return;
  }

  if (!event.request.url.startsWith(self.location.origin)) {
    return;
  }

  const url = new URL(event.request.url);
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(event.request));
    return;
  }

  const isNavigation = event.request.mode === "navigate";
  const network = isNavigation
    ? fetchWithTimeout(event.request, NAV_TIMEOUT_MS)
    : fetch(event.request);

  event.respondWith(
    network
      .then((response) => {
        if (response && response.status === 200) {
          const responseToCache = response.clone();
          caches.open(RUNTIME_CACHE).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(event.request, {
          ignoreSearch: true,
        });
        if (cached) return cached;
        if (isNavigation) {
          const home = await caches.match("/");
          if (home) return home;
          return new Response("Sin conexión", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
        return Response.error();
      }),
  );
});

// Mensaje desde el cliente para forzar actualización
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    console.log("[SW] Forzando actualización...");
    self.skipWaiting();
  }
});
