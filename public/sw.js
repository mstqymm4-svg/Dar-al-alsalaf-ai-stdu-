/* DAR AL TAWHID — offline service worker (app shell + bounded immutable asset cache) */
/* v7: cache-first for content-hashed Vite /assets/* bundles & Google Fonts,
   bounded cache eviction (max 120 asset entries), strict navigate-only HTML fallback,
   and bypass for /api/, /functions/, /.well-known/, and PDF.js module workers. */
const SHELL = "dau-shell-v8";
const ASSETS = "dau-assets-v8";
const MAX_ASSET_ENTRIES = 120;

// App shell: the HTML entry so the app can boot with no network at all.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL).then((c) => c.addAll(["/", "/index.html", "/manifest.json"]).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== SHELL && k !== ASSETS).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

const isAsset = (url) =>
  /\.(js|css|woff2?|ttf|otf|png|jpe?g|svg|webp|gif|ico)$/i.test(url.pathname) ||
  (url.pathname.startsWith("/assets/") && !/\.mjs$/i.test(url.pathname));

// Vite produces immutable content-hashed assets like /assets/index-Ab12Cd34.js
const isImmutableHashedAsset = (url) =>
  url.origin === self.location.origin &&
  url.pathname.startsWith("/assets/") &&
  /-[A-Za-z0-9_-]{6,}\.(js|css|woff2?|png|jpe?g|svg|webp)$/i.test(url.pathname);

const isGoogleFont = (url) =>
  url.hostname === "fonts.gstatic.com" || url.hostname === "fonts.googleapis.com";

const trimCache = (cacheName, maxEntries) => {
  caches.open(cacheName).then((cache) => {
    cache.keys().then((keys) => {
      if (keys.length <= maxEntries) return;
      const excess = keys.length - maxEntries;
      for (let i = 0; i < excess; i++) {
        cache.delete(keys[i]).catch(() => {});
      }
    }).catch(() => {});
  }).catch(() => {});
};

const cacheAndReturn = (cacheName, req, res) => {
  if (res && (res.ok || res.type === "opaque")) {
    caches
      .open(cacheName)
      .then((c) => c.put(req, res.clone()))
      .then(() => {
        if (cacheName === ASSETS) trimCache(ASSETS, MAX_ASSET_ENTRIES);
      })
      .catch(() => {});
  }
  return res;
};

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Never intercept API, auth, functions, TWA verification, Vite dev endpoints, or PDF.js module workers
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/functions/") ||
    url.pathname.startsWith("/.well-known/") ||
    url.pathname.startsWith("/node_modules/") ||
    url.pathname.startsWith("/@") ||
    url.pathname.startsWith("/src/") ||
    /pdf\.worker/i.test(url.pathname) ||
    /\.mjs$/i.test(url.pathname)
  ) {
    return;
  }

  // Page navigations ONLY: network first, fall back to cached HTML shell when offline.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            caches.open(SHELL).then((c) => c.put("/index.html", res.clone())).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match("/index.html"))
    );
    return;
  }

  // Immutable hashed Vite bundles & Google Fonts: cache-first for instant repeat loads
  if (isImmutableHashedAsset(url) || isGoogleFont(url)) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req)
            .then((res) => cacheAndReturn(ASSETS, req, res))
            .catch(() => new Response("", { status: 503, statusText: "Offline" }))
      )
    );
    return;
  }

  if (isAsset(url)) {
    // Non-hashed same-origin assets: network first — NEVER return index.html for missing JS/CSS/images!
    if (url.origin === self.location.origin) {
      event.respondWith(
        fetch(req)
          .then((res) => cacheAndReturn(ASSETS, req, res))
          .catch(() =>
            caches.match(req).then((hit) => hit || new Response("", { status: 503, statusText: "Offline" }))
          )
      );
      return;
    }
    // Other cross-origin images/assets: cache first with network fallback.
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req)
            .then((res) => cacheAndReturn(ASSETS, req, res))
            .catch(() => new Response("", { status: 503, statusText: "Offline" }))
      )
    );
  }
});
