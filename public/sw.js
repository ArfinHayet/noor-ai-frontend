const CACHE_NAME = "noor-ai-v3";
const STATIC_ASSETS = ["/", "/favicon.png", "/manifest.json"];

// Install — cache static assets
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)));
  self.skipWaiting();
});

// Activate — clean old caches
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

// Fetch — network first, fallback to cache
self.addEventListener("fetch", (e) => {
  // Skip non-GET and browser-extension requests
  if (e.request.method !== "GET" || !e.request.url.startsWith("http")) return;

  if (/\/api\/v1\/(?:admin\/)?khutbah(?:\/|$)/.test(new URL(e.request.url).pathname)) return;

  e.respondWith(
    fetch(e.request)
      .then((res) => {
        // Cache a copy of the response
        const resClone = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(e.request, resClone));
        return res;
      })
      .catch(() => caches.match(e.request)),
  );
});
