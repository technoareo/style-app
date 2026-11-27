const CACHE_PREFIX = "style-studio-";
const CACHE = `${CACHE_PREFIX}shell-v2`;
const SAFE_SHELL_ASSETS = ["/manifest.webmanifest", "/icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SAFE_SHELL_ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
        .map((key) => caches.delete(key))),
    ).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    !SAFE_SHELL_ASSETS.includes(url.pathname)
  ) return;

  event.respondWith(
    caches.match(event.request, { cacheName: CACHE }).then((cached) => cached || fetch(event.request)),
  );
});
