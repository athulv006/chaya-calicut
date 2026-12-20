// Chaya Calicut service worker
// Change the version number whenever you change files, so phones get the update.
const CACHE_NAME = "chaya-v11";

// Files that make up the app itself (the map library is saved inside the app now).
const APP_FILES = [
  "/",
  "/index.html",
  "/style.css",
  "/app.js",
  "/config.js",
  "/manifest.json",
  "/vendor/leaflet/leaflet.css",
  "/vendor/leaflet/leaflet.js",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/data/spots.json",
];

// Save the app files when the service worker is installed.
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_FILES)));
  self.skipWaiting();
});

// Delete old caches when a new version takes over.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

// Network first, saved copy when offline. Used for the spot data and the page itself,
// so you always see the newest version when you have internet.
function networkFirst(request, cacheKey) {
  return fetch(request)
    .then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey || request, copy));
      }
      return response;
    })
    .catch(() => caches.match(cacheKey || request));
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Only handle this app's own files. Map tiles always come from the network
  // (OpenStreetMap asks apps not to bulk-save tiles).
  if (url.origin !== self.location.origin) return;

  // Edit mode check on your Mac: never cache
  if (url.pathname.startsWith("/api/")) return;

  if (url.pathname.endsWith("/data/spots.json")) {
    event.respondWith(networkFirst(request, "/data/spots.json"));
    return;
  }

  // Settings: newest when online
  if (url.pathname.endsWith("/config.js")) {
    event.respondWith(networkFirst(request, "/config.js"));
    return;
  }

  // Your own changes (verified spots etc.): newest when online, saved copy offline
  if (url.pathname.endsWith("/data/my-spots.json")) {
    event.respondWith(networkFirst(request, "/data/my-spots.json"));
    return;
  }

  // Opening the app (including links like /#spot=...): network first, then saved page
  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, "/index.html"));
    return;
  }

  // Everything else: use the saved copy if we have it, otherwise the network.
  event.respondWith(caches.match(request).then((cached) => cached || fetch(request)));
});
