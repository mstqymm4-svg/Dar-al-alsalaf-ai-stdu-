/* DAR AL TAWHID — full offline service worker (v9)
 * Separated caches:
 *   - SHELL:      HTML entry & manifest so any route boots offline
 *   - APP_ASSETS: Built JS/CSS, hashed PDF.js worker (.mjs), fonts, cmaps, standard_fonts, local icons/assets
 *   - IMG_CACHE:  Remote/runtime images (bounded so images never evict app code)
 */
const SHELL = "dau-shell-v9";
const APP_ASSETS = "dau-app-v9";
const IMG_CACHE = "dau-img-v9";
const VALID_CACHES = new Set([SHELL, APP_ASSETS, IMG_CACHE]);
const MAX_IMG_ENTRIES = 240;
const NAV_TIMEOUT_MS = 3500;
const PRECACHE_BATCH_SIZE = 6;

const SHELL_URLS = ["/", "/index.html", "/manifest.json"];

async function cacheUrlsInBatches(cacheName, urls) {
  if (!Array.isArray(urls) || urls.length === 0) return;
  const cache = await caches.open(cacheName);
  const unique = Array.from(new Set(urls.filter((u) => typeof u === "string" && u.length > 0)));

  for (let i = 0; i < unique.length; i += PRECACHE_BATCH_SIZE) {
    const batch = unique.slice(i, i + PRECACHE_BATCH_SIZE);
    await Promise.allSettled(
      batch.map(async (rawUrl) => {
        try {
          const hit = await cache.match(rawUrl);
          if (hit) return;
          const res = await fetch(rawUrl, { credentials: "same-origin" });
          if (res && res.ok) {
            await cache.put(rawUrl, res);
          }
        } catch {
          // Best-effort precache — never abort install for a single missing asset
        }
      })
    );
  }
}

async function precacheFromManifest() {
  try {
    const res = await fetch(`/precache-manifest.json?t=${Date.now()}`, {
      cache: "no-store",
      credentials: "same-origin",
    });
    if (!res.ok) return;
    const data = await res.json();
    const urls = Array.isArray(data?.urls) ? data.urls : [];
    const shellUrls = urls.filter((u) => u === "/" || u === "/index.html" || u === "/manifest.json");
    const assetUrls = urls.filter((u) => u !== "/" && u !== "/index.html" && u !== "/manifest.json");
    if (shellUrls.length > 0) await cacheUrlsInBatches(SHELL, shellUrls);
    if (assetUrls.length > 0) await cacheUrlsInBatches(APP_ASSETS, assetUrls);
  } catch {
    // Manifest may not exist during first-time or partial environments
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL);
      await Promise.allSettled(SHELL_URLS.map((u) => shell.add(u)));
      await precacheFromManifest();
    })()
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => !VALID_CACHES.has(k)).map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data.type === "WARM_URLS" && Array.isArray(data.urls) && data.urls.length > 0) {
    event.waitUntil(
      (async () => {
        const appUrls = [];
        const imgUrls = [];
        for (const raw of data.urls) {
          if (typeof raw !== "string" || !raw) continue;
          try {
            const u = new URL(raw, self.location.origin);
            if (u.protocol !== "http:" && u.protocol !== "https:") continue;
            if (isImageUrl(u) && u.origin !== self.location.origin) {
              imgUrls.push(u.href);
            } else if (u.origin === self.location.origin) {
              appUrls.push(u.pathname + u.search);
            }
          } catch {}
        }
        if (appUrls.length > 0) await cacheUrlsInBatches(APP_ASSETS, appUrls);
        if (imgUrls.length > 0) {
          const cache = await caches.open(IMG_CACHE);
          for (let i = 0; i < imgUrls.length; i += 4) {
            const batch = imgUrls.slice(i, i + 4);
            await Promise.allSettled(
              batch.map(async (href) => {
                try {
                  const hit = await cache.match(href);
                  if (hit) return;
                  const res = await fetch(href, { mode: "no-cors" }).catch(() => null);
                  if (res && (res.ok || res.type === "opaque")) {
                    await cache.put(href, res);
                  }
                } catch {}
              })
            );
          }
          trimCache(IMG_CACHE, MAX_IMG_ENTRIES);
        }
      })()
    );
  }
});

// Vite produces immutable content-hashed bundles like /assets/index-Ab12Cd34.js or /assets/pdf.worker.min-Ab12Cd34.mjs
const isImmutableHashedAsset = (url) =>
  url.origin === self.location.origin &&
  url.pathname.startsWith("/assets/") &&
  /-[A-Za-z0-9_-]{6,}\.(js|mjs|css|woff2?|ttf|otf|png|jpe?g|svg|webp)$/i.test(url.pathname);

const isPdfjsStaticAsset = (url) =>
  url.origin === self.location.origin &&
  (url.pathname.startsWith("/pdfjs/cmaps/") || url.pathname.startsWith("/pdfjs/standard_fonts/"));

const isGoogleFont = (url) =>
  url.hostname === "fonts.gstatic.com" || url.hostname === "fonts.googleapis.com";

const isImageUrl = (url, req) =>
  req?.destination === "image" ||
  /\.(png|jpe?g|webp|gif|svg|ico|avif)$/i.test(url.pathname);

const isSameOriginStatic = (url) =>
  url.origin === self.location.origin &&
  (
    /\.(js|mjs|css|woff2?|ttf|otf|png|jpe?g|svg|webp|gif|ico|json|webmanifest)$/i.test(url.pathname) ||
    url.pathname.startsWith("/assets/")
  );

const trimCache = (cacheName, maxEntries) => {
  caches
    .open(cacheName)
    .then((cache) =>
      cache.keys().then((keys) => {
        if (keys.length <= maxEntries) return;
        const excess = keys.length - maxEntries;
        return Promise.all(keys.slice(0, excess).map((k) => cache.delete(k).catch(() => {})));
      })
    )
    .catch(() => {});
};

const putInCache = (cacheName, key, res) => {
  if (!res || (!res.ok && res.type !== "opaque")) return;
  const copy = res.clone();
  caches
    .open(cacheName)
    .then((c) => c.put(key, copy))
    .then(() => {
      if (cacheName === IMG_CACHE) trimCache(IMG_CACHE, MAX_IMG_ENTRIES);
    })
    .catch(() => {});
};

const offlineResponse = () => new Response("", { status: 503, statusText: "Offline" });

async function fetchWithTimeout(req, timeoutMs) {
  if (typeof AbortController === "undefined") return fetch(req);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(req, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // Never intercept API, auth, functions, TWA verification, Vite dev endpoints, or unhashed dev .mjs modules
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/functions/") ||
    url.pathname.startsWith("/.well-known/") ||
    url.pathname.startsWith("/node_modules/") ||
    url.pathname.startsWith("/@") ||
    url.pathname.startsWith("/src/") ||
    url.pathname === "/precache-manifest.json" ||
    url.pathname === "/sw.js" ||
    (/\.mjs$/i.test(url.pathname) && !isImmutableHashedAsset(url))
  ) {
    return;
  }

  // Page navigations: fast network-first with timeout so offline/poor connections boot cached shell immediately
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const res = await fetchWithTimeout(req, NAV_TIMEOUT_MS);
          if (res && res.ok) {
            putInCache(SHELL, "/index.html", res);
            putInCache(SHELL, "/", res);
            return res;
          }
          const cached = (await caches.match("/index.html")) || (await caches.match("/"));
          return cached || res;
        } catch {
          return (
            (await caches.match("/index.html")) ||
            (await caches.match("/")) ||
            offlineResponse()
          );
        }
      })()
    );
    return;
  }

  // Immutable hashed Vite bundles (including pdf.worker*.mjs), PDF.js cmaps/standard_fonts, & Google Fonts:
  // Cache-first in APP_ASSETS (never evicted by images)
  if (isImmutableHashedAsset(url) || isPdfjsStaticAsset(url) || isGoogleFont(url)) {
    event.respondWith(
      (async () => {
        const hit = await caches.match(req);
        if (hit) return hit;
        try {
          const res = await fetch(req);
          putInCache(APP_ASSETS, req, res);
          return res;
        } catch {
          return offlineResponse();
        }
      })()
    );
    return;
  }

  // Same-origin non-hashed static assets (icons, local images, JSON data, manifest): stale-while-revalidate
  if (isSameOriginStatic(url)) {
    event.respondWith(
      (async () => {
        const hit = await caches.match(req);
        const networkPromise = fetch(req)
          .then((res) => {
            putInCache(APP_ASSETS, req, res);
            return res;
          })
          .catch(() => null);
        if (hit) {
          event.waitUntil(networkPromise);
          return hit;
        }
        const fresh = await networkPromise;
        return fresh || offlineResponse();
      })()
    );
    return;
  }

  // Cross-origin images (book covers, video thumbnails, channel logos): cache-first in bounded IMG_CACHE
  if (isImageUrl(url, req)) {
    event.respondWith(
      (async () => {
        const hit = await caches.match(req);
        if (hit) return hit;
        try {
          const res = await fetch(req);
          putInCache(IMG_CACHE, req, res);
          return res;
        } catch {
          return offlineResponse();
        }
      })()
    );
  }
});
