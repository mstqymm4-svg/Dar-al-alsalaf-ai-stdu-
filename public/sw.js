/* DAR AL TAWHID — offline service worker (app shell + assets) */
/* v5: strict navigate-only HTML fallback (never returns HTML for JS/CSS/media),
   bypasses /.well-known/ and /api/, network-first for same-origin code. */
const SHELL = "dau-shell-v6";
const ASSETS = "dau-assets-v6";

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

const cacheAndReturn = (cacheName, req, res) => {
  if (res && (res.ok || res.type === "opaque")) {
    caches.open(cacheName).then((c) => c.put(req, res.clone())).catch(() => {});
  }
  return res;
};

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Never intercept API, auth, functions, TWA verification, or PDF.js module workers
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/functions/") ||
    url.pathname.startsWith("/.well-known/") ||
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

  if (isAsset(url)) {
    // Same origin (app code & static assets): network first — NEVER return index.html for missing JS/CSS/images!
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
    // Cross-origin (fonts/images): cache first with network fallback.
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
