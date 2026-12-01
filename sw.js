// CanineSense AI - Safe PWA Service Worker (v4)
// Never caches JavaScript chunks; content-hashed assets remain safe to cache.
// NEVER caches private recordings, user data, or /api requests.

const CACHE_PREFIX = "caninesense-shell-";
const CACHE_NAME = `${CACHE_PREFIX}v4`;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) {
              return caches.delete(key);
            }
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // 1. Bypass all API and dynamic data calls immediately to network - NO CACHING
  if (url.pathname.includes("/api/") || event.request.method !== "GET") {
    return;
  }

  // 2. Never retain HTML; a stale shell can reference chunks removed by a rebuild.
  if (event.request.mode === "navigate" || url.pathname.endsWith("/index.html")) {
    event.respondWith(
      fetch(event.request, { cache: "no-store" }).catch(() => {
        return new Response("CanineSense AI is unavailable offline.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      })
    );
    return;
  }

  // 3. Script/module requests must always reach the current deployment.
  if (event.request.destination === "script" || /\.(?:m?js|tsx?)$/i.test(url.pathname)) {
    event.respondWith(fetch(event.request, { cache: "no-store" }));
    return;
  }

  // 4. Content-hashed non-script assets (styles, images, fonts) may use cache-first.
  if (url.pathname.includes("/assets/")) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) => cache.match(event.request)).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        });
      })
    );
    return;
  }

  // 5. Other public resources use network-first without saving dynamic data.
  event.respondWith(
    fetch(event.request).catch(async () => {
      const cached = await caches.open(CACHE_NAME).then((cache) => cache.match(event.request));
      return cached || new Response("This resource is unavailable offline.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    })
  );
});
