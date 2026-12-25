/**
 * offlineSync — Sync manager for Dar Al-Uloom offline mode
 *
 * Responsibilities:
 * 1. Sync book metadata + cover images from API → IndexedDB
 * 2. Download individual PDFs for offline reading
 * 3. Check for updates when online
 * 4. Sync pending favorite operations
 * 5. Provide offline-aware data access for pages
 */

import { appClient, fetchFirestorePdfBuffer } from "@/api/appClient";
import { entities } from "@/lib/dataSource";
import * as db from "@/lib/offlineDB";
import { getSetting } from "@/lib/settingsStore";
import { getAccountEmail } from "@/lib/activeUser";
import { getCurrentT } from "@/lib/i18n";
import { normalizeCloudAssetUrl, isMultipartManifestUrl, shouldPreferPdfProxy } from "@/lib/cloudLinks";
import { apiUrl } from "@/lib/apiBase";

// ─── Online status ────────────────────────────────────────────────────────────
export function isOnline() {
  return navigator.onLine;
}

export function isOfflineModeEnabled() {
  return getSetting("offline_mode") === "true";
}

// Bounded concurrency pool so image pre-caching runs 4x faster without saturating mobile sockets
async function runWithConcurrency(items, workerFn, concurrency = 4) {
  if (!Array.isArray(items) || items.length === 0) return;
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await workerFn(items[idx], idx);
    }
  });
  await Promise.all(workers);
}

const _favReconcileAtByEmail = new Map();
const FAV_RECONCILE_TTL_MS = 30 * 1000;

// ─── Book metadata sync ───────────────────────────────────────────────────────
/**
 * Sync all books from API to local IndexedDB.
 * Also caches cover images.
 * Returns { total, new, updated, imagesCached }
 */
export async function syncBooks(onProgress) {
  const allBooks = await entities.Book.list('-created_date', 1000);
  const cached = await db.getCachedBooks();
  const cachedMap = {};
  cached.forEach(b => { cachedMap[b.id] = b; });

  let newCount = 0, updatedCount = 0;
  const toCache = [];

  for (const book of allBooks) {
    const old = cachedMap[book.id];
    if (!old) {
      newCount++;
      toCache.push(book);
    } else if (old.updated_date !== book.updated_date) {
      updatedCount++;
      toCache.push(book);
    } else {
      // unchanged — still update in cache to keep it fresh
      toCache.push(book);
    }
  }

  await db.replaceCachedBooks(allBooks);

  // Cache cover images in background with bounded 4-way concurrency
  let imagesCached = 0;
  const booksWithCovers = allBooks.filter((b) => b && b.cover_image);
  await runWithConcurrency(booksWithCovers, async (book) => {
    const existing = await db.getCachedImage(book.cover_image);
    if (!existing) {
      try {
        const res = await fetch(book.cover_image);
        if (res.ok) {
          const blob = await res.blob();
          await db.cacheImage(book.cover_image, blob);
          imagesCached++;
          onProgress?.({ imagesCached, total: allBooks.length });
        }
      } catch(e) { /* skip failed image */ }
    }
  }, 4);

  await db.setMeta("lastSync", Date.now());
  await db.setMeta("booksCount", allBooks.length);

  return { total: allBooks.length, new: newCount, updated: updatedCount, imagesCached };
}

// ─── PDF download ─────────────────────────────────────────────────────────────
/**
 * Download a book's PDF for offline reading.
 * Fetches as ArrayBuffer and stores in IndexedDB.
 */
export async function downloadBookPdf(book, onProgress) {
  if (!book.pdf_url) throw new Error(getCurrentT().offlineErrNoPdf);

  // Check if already downloaded
  const existing = await db.getCachedPdf(book.pdf_url);
  if (existing) return { alreadyCached: true, size: existing.size };

  if (String(book.pdf_url).startsWith("firestore://book_files/")) {
    const buffer = await fetchFirestorePdfBuffer(book.pdf_url, onProgress, {
      bookId: book.id,
      title: book.title,
    });
    await db.cachePdf(book.pdf_url, buffer, book.id, book.title);
    return { alreadyCached: false, size: buffer.byteLength };
  }

  if (isMultipartManifestUrl(book.pdf_url)) {
    const manifestRes = await fetch(book.pdf_url);
    if (!manifestRes.ok) throw new Error(getCurrentT().offlineErrDownloadFailed);
    const manifest = await manifestRes.json();
    const parts = Array.isArray(manifest?.parts) ? manifest.parts : [];
    const totalSize = Number(manifest?.totalSize || parts.reduce((acc, p) => acc + Number(p?.size || 0), 0));
    if (parts.length === 0 || totalSize <= 0) {
      throw new Error(getCurrentT().offlineErrDownloadFailed);
    }
    const combined = new Uint8Array(totalSize);
    let offset = 0;
    for (const part of parts) {
      const partRes = await fetch(part.url);
      if (!partRes.ok) throw new Error(getCurrentT().offlineErrDownloadFailed);
      const partBuf = new Uint8Array(await partRes.arrayBuffer());
      combined.set(partBuf, offset);
      offset += partBuf.byteLength;
      onProgress?.({ received: offset, total: totalSize, percent: Math.round((offset / totalSize) * 100) });
    }
    await db.cachePdf(book.pdf_url, combined.buffer.slice(0, offset), book.id, book.title);
    return { alreadyCached: false, size: offset };
  }

  const targetUrl = /^https?:\/\//i.test(book.pdf_url)
    ? normalizeCloudAssetUrl(book.pdf_url, "pdf")
    : book.pdf_url;

  let res = null;
  if (!shouldPreferPdfProxy(targetUrl)) {
    try {
      res = await fetch(targetUrl);
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!res.ok || ct.includes("text/html")) {
        res = null;
      }
    } catch {
      res = null;
    }
  }
  if (!res && /^https?:\/\//i.test(targetUrl)) {
    res = await fetch(apiUrl(`/api/proxy-pdf?url=${encodeURIComponent(targetUrl)}`));
  }
  if (!res || !res.ok) throw new Error(getCurrentT().offlineErrDownloadFailed);

  const reader = res.body?.getReader();
  const contentLength = +res.headers.get('Content-Length') || 0;
  let received = 0;
  const chunks = [];

  if (reader && contentLength > 0) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      onProgress?.({ received, total: contentLength, percent: Math.round(received / contentLength * 100) });
    }
    const buffer = new Uint8Array(received);
    let pos = 0;
    for (const chunk of chunks) { buffer.set(chunk, pos); pos += chunk.length; }
    await db.cachePdf(book.pdf_url, buffer.buffer, book.id, book.title);
  } else {
    // Fallback: no streaming support
    const buffer = await res.arrayBuffer();
    await db.cachePdf(book.pdf_url, buffer, book.id, book.title);
    onProgress?.({ received: buffer.byteLength, total: buffer.byteLength, percent: 100 });
  }

  return { alreadyCached: false, size: received || contentLength };
}

/**
 * Download multiple book PDFs.
 */
export async function downloadMultiplePdfs(books, onProgress) {
  let done = 0, failed = 0;
  for (const book of books) {
    try {
      await downloadBookPdf(book);
      done++;
    } catch(e) {
      failed++;
    }
    onProgress?.({ done, failed, total: books.length });
  }
  return { done, failed };
}

// ─── Videos sync ──────────────────────────────────────────────────────────────
export async function syncVideos(onProgress) {
  const allVideos = await entities.Video.list('-created_date', 1000);
  const visibleVideos = allVideos.filter(v => v.visible !== false);
  await db.replaceCachedVideos(visibleVideos);

  // Cache thumbnails with bounded 4-way concurrency
  const vidsWithThumbs = visibleVideos.filter((v) => v && v.thumbnail);
  await runWithConcurrency(vidsWithThumbs, async (v) => {
    const existing = await db.getCachedImage(v.thumbnail);
    if (!existing) {
      try {
        const res = await fetch(v.thumbnail);
        if (res.ok) {
          const blob = await res.blob();
          await db.cacheImage(v.thumbnail, blob);
        }
      } catch(e) {}
    }
  }, 4);

  await db.setMeta("videosCount", visibleVideos.length);
  return { total: visibleVideos.length };
}

/**
 * Get all videos — from fast memory/cache + background sync.
 */
export async function getVideos() {
  try {
    const videos = await entities.Video.list('-sort_order', 1000);
    return (videos || []).filter(v => v.visible !== false);
  } catch (e) {
    return db.getCachedVideos();
  }
}

// ─── Video Channels sync ──────────────────────────────────────────────────────
export async function syncVideoChannels(onProgress) {
  const allChannels = await entities.VideoChannel.list('-sort_order', 1000);
  const visibleChannels = allChannels.filter(c => c.visible !== false);
  await db.replaceCachedVideoChannels(visibleChannels);

  // Cache channel logos
  for (const c of visibleChannels) {
    if (!c.channel_logo) continue;
    const existing = await db.getCachedImage(c.channel_logo);
    if (!existing) {
      try {
        const res = await fetch(c.channel_logo);
        if (res.ok) {
          const blob = await res.blob();
          await db.cacheImage(c.channel_logo, blob);
        }
      } catch(e) {}
    }
  }

  await db.setMeta("channelsCount", visibleChannels.length);
  return { total: visibleChannels.length };
}

/**
 * Get video channels — from fast memory/cache + background sync.
 */
export async function getVideoChannels() {
  try {
    const channels = await entities.VideoChannel.list('-sort_order', 1000);
    return (channels || []).filter(c => c.visible !== false);
  } catch (e) {
    return db.getCachedVideoChannels();
  }
}

// ─── Social Channels sync ─────────────────────────────────────────────────────
export async function syncSocialChannels() {
  const allChannels = await entities.SocialChannel.list('-sort_order', 1000);
  const visibleChannels = allChannels.filter(c => c.visible !== false);
  await db.replaceCachedSocialChannels(visibleChannels);

  // Cache icons
  for (const c of visibleChannels) {
    if (!c.icon_url) continue;
    const existing = await db.getCachedImage(c.icon_url);
    if (!existing) {
      try {
        const res = await fetch(c.icon_url);
        if (res.ok) {
          const blob = await res.blob();
          await db.cacheImage(c.icon_url, blob);
        }
      } catch(e) {}
    }
  }

  return { total: visibleChannels.length };
}

/**
 * Get social channels — from fast memory/cache + background sync.
 */
export async function getSocialChannels() {
  try {
    const channels = await entities.SocialChannel.list('-sort_order', 1000);
    return (channels || []).filter(c => c.visible !== false);
  } catch (e) {
    return db.getCachedSocialChannels();
  }
}

// ─── Settings sync ────────────────────────────────────────────────────────────
export async function syncSettings() {
  const allSettings = await entities.AppSettings.list('-created_date', 1000);
  await db.cacheSettings(allSettings);
  return { total: allSettings.length };
}

/**
 * Get setting value — from API if online, from cache if offline.
 */
export async function getSettingValue(key) {
  try {
    const settings = await entities.AppSettings.filter({ setting_key: key });
    if (settings.length > 0) {
      return settings[0].setting_value;
    }
  } catch(e) {}
  return db.getCachedSetting(key);
}

// ─── Image helper ─────────────────────────────────────────────────────────────
const _imageBlobUrlCache = new Map();
const MAX_IMAGE_BLOB_URLS = 150;

/**
 * Get an image URL — returns cached blob URL if cached offline, or original URL if online.
 * Reuses blob URLs via bounded LRU cache and revokes evicted URLs to prevent memory leaks.
 */
export async function getImageUrl(originalUrl) {
  if (!originalUrl) return null;
  if (_imageBlobUrlCache.has(originalUrl)) {
    const existing = _imageBlobUrlCache.get(originalUrl);
    _imageBlobUrlCache.delete(originalUrl);
    _imageBlobUrlCache.set(originalUrl, existing);
    return existing;
  }
  const cached = await db.getCachedImage(originalUrl);
  if (cached && cached.blob) {
    const blobUrl = URL.createObjectURL(cached.blob);
    if (_imageBlobUrlCache.size >= MAX_IMAGE_BLOB_URLS) {
      const oldestKey = _imageBlobUrlCache.keys().next().value;
      const oldestUrl = _imageBlobUrlCache.get(oldestKey);
      _imageBlobUrlCache.delete(oldestKey);
      if (oldestUrl) {
        try { URL.revokeObjectURL(oldestUrl); } catch {}
      }
    }
    _imageBlobUrlCache.set(originalUrl, blobUrl);
    return blobUrl;
  }
  return originalUrl;
}

// ─── Check for updates ────────────────────────────────────────────────────────
export async function checkForUpdates() {
  const lastSync = await db.getMeta("lastSync");

  try {
    const cached = await db.getCachedBooks();
    const freshBooks = await entities.Book.list('-created_date', 1000);
    const cachedMap = {};
    cached.forEach(b => { cachedMap[b.id] = b; });

    let newCount = 0, updatedCount = 0;
    for (const book of freshBooks) {
      const old = cachedMap[book.id];
      if (!old) newCount++;
      else if (old.updated_date !== book.updated_date) updatedCount++;
    }

    return {
      hasUpdates: newCount > 0 || updatedCount > 0,
      newCount,
      updatedCount,
      serverTotal: freshBooks.length,
      cachedTotal: cached.length,
      lastSync,
    };
  } catch(e) {
    return { hasUpdates: false, error: e.message, lastSync };
  }
}

// ─── Pending favorites sync ───────────────────────────────────────────────────
export async function syncPendingFavorites(userEmail) {
  if (!userEmail) return;
  const ops = await db.getPendingOps();
  for (const op of ops) {
    if (op.type === "favorite_add") {
      try {
        const existing = await entities.Favorite.filter({ book_id: op.bookId, user_email: userEmail });
        if (existing.length === 0) {
          await entities.Favorite.create({ book_id: op.bookId, user_email: userEmail });
        }
        await db.deletePendingOp(op.id);
      } catch(e) { /* retry next time */ }
    } else if (op.type === "favorite_remove") {
      try {
        const existing = await entities.Favorite.filter({ book_id: op.bookId, user_email: userEmail });
        for (const f of existing) await entities.Favorite.delete(f.id);
        await db.deletePendingOp(op.id);
      } catch(e) { /* retry next time */ }
    }
  }
}

// ─── Offline-aware data access ────────────────────────────────────────────────

/**
 * Get all books — from fast memory/cache + background sync.
 */
export async function getBooks() {
  const filterPublished = (arr) =>
    (Array.isArray(arr) ? arr : []).filter(
      (b) => b && (!b.status || b.status === "published")
    );
  try {
    const list = await entities.Book.list('-created_date', 1000);
    return filterPublished(list);
  } catch (e) {
    return filterPublished(await db.getCachedBooks());
  }
}

/**
 * Get featured books — from fast memory/cache.
 */
export async function getFeaturedBooks() {
  const books = await getBooks();
  return books.filter(b => b.is_featured).slice(0, 6);
}

/**
 * Get recent books — from fast memory/cache.
 */
export async function getRecentBooks() {
  const books = await getBooks();
  return books.slice(0, 8);
}

/**
 * Get a single book by id (instant lookup via memory/IndexedDB, fallback to server, and auto-recover pdf_url from cached PDFs if needed).
 */
export async function getBook(id) {
  if (!id) return null;
  let book = null;
  try {
    book = await entities.Book.get(id);
  } catch (e) {}
  if (!book) {
    book = await db.getCachedBook(id);
  }
  if (!book) {
    const allBooks = await db.getCachedBooks().catch(() => []);
    book = (allBooks || []).find((b) => String(b?.id) === String(id)) || null;
  }
  if (book && !book.pdf_url && !book.file_url && !book.url) {
    try {
      const cachedPdf = await db.findCachedPdfForBook({
        bookId: book.id,
        title: book.title,
      });
      if (cachedPdf?.url) {
        book = { ...book, pdf_url: cachedPdf.url };
      }
    } catch {}
  }
  return book;
}

/**
 * Get user's favorite book IDs — instant local read + background cloud reconcile.
 */
export async function getFavoriteIds(userEmail) {
  if (!userEmail) return [];
  const normEmail = String(userEmail).trim().toLowerCase();

  const allLocalFavs = await db.getLocalFavorites().catch(() => []);
  const localIds = allLocalFavs
    .filter((f) => {
      if (!f?.bookId) return false;
      const owner = String(f.userEmail || "").trim().toLowerCase();
      if (!owner) return normEmail === "guest@local";
      return owner === normEmail;
    })
    .map((f) => f.bookId);

  const lastAt = _favReconcileAtByEmail.get(normEmail) || 0;
  if (normEmail !== "guest@local" && isOnline() && Date.now() - lastAt > FAV_RECONCILE_TTL_MS) {
    _favReconcileAtByEmail.set(normEmail, Date.now());
    entities.Favorite.filter({ user_email: normEmail })
      .then(async (favs) => {
        const ids = favs.map((f) => f.book_id);
        for (const id of ids) {
          if (!localIds.includes(id)) await db.saveLocalFavorite(id, normEmail).catch(() => {});
        }
      })
      .catch(() => {});
  }
  return localIds;
}

/**
 * Toggle favorite — instant local update + background cloud sync.
 */
export async function toggleFavorite(bookId, userEmail) {
  if (!userEmail) return null;

  const localFavs = await db.getLocalFavoriteIds().catch(() => []);
  const isCurrentlyFav = localFavs.includes(bookId);

  if (isCurrentlyFav) {
    await db.removeLocalFavorite(bookId).catch(() => {});
    if (isOnline()) {
      entities.Favorite.delete(bookId).catch(() => {
        db.addPendingOp({ type: "favorite_remove", bookId }).catch(() => {});
      });
    } else {
      await db.addPendingOp({ type: "favorite_remove", bookId }).catch(() => {});
    }
    return false;
  } else {
    await db.saveLocalFavorite(bookId, userEmail).catch(() => {});
    if (isOnline()) {
      entities.Favorite.create({ book_id: bookId, user_email: userEmail }).catch(() => {
        db.addPendingOp({ type: "favorite_add", bookId }).catch(() => {});
      });
    } else {
      await db.addPendingOp({ type: "favorite_add", bookId }).catch(() => {});
    }
    return true;
  }
}

/**
 * Check if a PDF is downloaded for offline reading.
 */
export async function isPdfDownloaded(pdfUrl) {
  const cached = await db.getCachedPdf(pdfUrl);
  return !!cached;
}

/**
 * Get list of downloaded books (books whose PDFs are cached).
 */
export async function getDownloadedBooks() {
  const pdfs = await db.getAllCachedPdfs();
  const bookIds = pdfs.map(p => p.bookId);
  const cachedBooks = await db.getCachedBooks();
  return cachedBooks.filter(b => bookIds.includes(b.id));
}

// ─── Full sync ────────────────────────────────────────────────────────────────
export async function fullSync(onProgress) {
  onProgress?.({ step: "books", status: "started" });
  const booksResult = await syncBooks(onProgress);
  onProgress?.({ step: "books", status: "done", result: booksResult });

  onProgress?.({ step: "videos", status: "started" });
  const videosResult = await syncVideos().catch(() => ({ total: 0 }));
  onProgress?.({ step: "videos", status: "done", result: videosResult });

  onProgress?.({ step: "channels", status: "started" });
  const channelsResult = await syncVideoChannels().catch(() => ({ total: 0 }));
  onProgress?.({ step: "channels", status: "done", result: channelsResult });

  onProgress?.({ step: "social", status: "started" });
  const socialResult = await syncSocialChannels().catch(() => ({ total: 0 }));
  onProgress?.({ step: "social", status: "done", result: socialResult });

  onProgress?.({ step: "settings", status: "started" });
  await syncSettings().catch(() => {});
  onProgress?.({ step: "settings", status: "done" });

  // Sync pending favorites
  try {
    const u = await appClient.auth.me().catch(() => null);
    if (u) {
      onProgress?.({ step: "favorites", status: "started" });
      await syncPendingFavorites(getAccountEmail(u));
      onProgress?.({ step: "favorites", status: "done" });
    }
  } catch(e) {}

  return { ...booksResult, videos: videosResult.total, channels: channelsResult.total };
}