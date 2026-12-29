/**
 * contentSyncEngine — Smart incremental content sync engine
 *
 * Features:
 * 1. Incremental sync — only downloads new/changed content (by updated_date)
 * 2. Deletion cleanup — removes items deleted from admin panel
 * 3. Periodic background polling — checks every 5 minutes while app is open
 * 4. Event notifications — pages subscribe to auto-refresh on content change
 * 5. Sync status tracking — exposes current sync state
 * 6. User data protection — never touches favorites, bookmarks, reading position
 */

import { appClient } from "@/api/appClient";
import { entities } from "@/lib/dataSource";
import * as db from "@/lib/offlineDB";
import { refreshSettingsFromRemote } from "@/lib/settingsStore";

// ─── Config ───────────────────────────────────────────────────────────────────
const POLL_INTERVAL_MS = 180 * 1000; // 3 minutes (real-time listeners + focus/online events handle instant updates)
const META_LAST_FULL_SYNC = "lastFullSync";
let _lastReconciledBundleSig = null;

// ─── Event system ─────────────────────────────────────────────────────────────
const listeners = new Set();
let syncStatus = {
  isSyncing: false,
  lastSync: null,
  lastResult: null,
  error: null,
};

function emit(event) {
  listeners.forEach((fn) => {
    try { fn(event); } catch (e) { /* listener error — don't crash engine */ }
  });
}

export function onContentChange(callback) {
  listeners.add(callback);
  return () => { listeners.delete(callback); };
}

export function getSyncStatus() {
  return { ...syncStatus };
}

function setSyncing(isSyncing, extra = {}) {
  syncStatus = { ...syncStatus, isSyncing, ...extra };
  emit({ type: "status", status: syncStatus });
}

/**
 * Generic incremental reconcile for any entity type.
 * - Compares server items with cached by updated_date
 * - Only caches new/changed items (incremental)
 * - Deletes cached items no longer on server
 */
async function reconcile({
  listFn,
  cacheFn,
  getCachedFn,
  deleteFn,
  filterFn = null,
  imageField = null,
  countMetaKey = null,
}) {
  const serverItems = await listFn();
  const visible = filterFn ? serverItems.filter(filterFn) : serverItems;

  const serverIds = new Set(visible.map((item) => item.id));
  const cached = await getCachedFn();
  const cachedMap = {};
  cached.forEach((c) => { cachedMap[c.id] = c; });

  let newCount = 0, updatedCount = 0;
  const toCache = [];

  for (const item of visible) {
    const old = cachedMap[item.id];
    if (!old) { newCount++; toCache.push(item); }
    else if (old.updated_date !== item.updated_date) { updatedCount++; toCache.push(item); }
  }

  if (toCache.length > 0) await cacheFn(toCache);

  // Delete cached items that were removed on the server or marked deleted locally
  let deletedCount = 0;
  let deletedIds = new Set();
  try {
    deletedIds = new Set(JSON.parse(localStorage.getItem("dau_deleted_entity_ids_v1") || "[]"));
  } catch {}
  const toDelete = cached.filter(
    (c) => !serverIds.has(String(c.id)) || deletedIds.has(String(c.id))
  );
  for (const item of toDelete) {
    await deleteFn(item.id);
    deletedCount++;
  }

  if (countMetaKey) await db.setMeta(countMetaKey, visible.length);

  // Fire-and-forget background image warming for offline cards (respects saveData & online check)
  if (imageField && visible.length > 0 && typeof navigator !== "undefined" && navigator.onLine !== false) {
    import("@/lib/offlineSync")
      .then(({ warmCatalogImages }) => warmCatalogImages(visible, imageField, 3))
      .catch(() => {});
  }

  return { new: newCount, updated: updatedCount, deleted: deletedCount, imagesCached: 0, total: visible.length };
}

// ─── Per-entity sync ──────────────────────────────────────────────────────────

async function syncBooksIncremental() {
  return reconcile({
    listFn: () => (entities.Book.syncFromServer ? entities.Book.syncFromServer() : entities.Book.list("-created_date", 1000)),
    cacheFn: db.cacheBooks,
    getCachedFn: db.getCachedBooks,
    deleteFn: db.deleteCachedBook,
    imageField: "cover_image",
    countMetaKey: "booksCount",
  });
}

async function syncVideosIncremental() {
  return reconcile({
    listFn: () => (entities.Video.syncFromServer ? entities.Video.syncFromServer() : entities.Video.list("-sort_order", 1000)),
    cacheFn: db.cacheVideos,
    getCachedFn: db.getCachedVideos,
    deleteFn: db.deleteCachedVideo,
    filterFn: (v) => v.visible !== false,
    imageField: "thumbnail",
    countMetaKey: "videosCount",
  });
}

async function syncVideoChannelsIncremental() {
  return reconcile({
    listFn: () => (entities.VideoChannel.syncFromServer ? entities.VideoChannel.syncFromServer() : entities.VideoChannel.list("-sort_order", 1000)),
    cacheFn: db.cacheVideoChannels,
    getCachedFn: db.getCachedVideoChannels,
    deleteFn: db.deleteCachedVideoChannel,
    filterFn: (c) => c.visible !== false,
    imageField: "channel_logo",
  });
}

async function syncSocialChannelsIncremental() {
  return reconcile({
    listFn: () => (entities.SocialChannel.syncFromServer ? entities.SocialChannel.syncFromServer() : entities.SocialChannel.list("-sort_order", 1000)),
    cacheFn: db.cacheSocialChannels,
    getCachedFn: db.getCachedSocialChannels,
    deleteFn: db.deleteCachedSocialChannel,
    filterFn: (c) => c.visible !== false,
    imageField: "icon_url",
  });
}

async function syncSettingsIncremental() {
  const serverSettings = await (entities.AppSettings.syncFromServer
    ? entities.AppSettings.syncFromServer()
    : entities.AppSettings.list("-created_date", 1000)
  ).catch(() => []);
  if (Array.isArray(serverSettings) && serverSettings.length > 0) {
    await db.replaceCachedSettings(serverSettings).catch(() => {});
    const applied = await refreshSettingsFromRemote(false).catch(() => false);
    return { total: serverSettings.length, updated: applied ? 1 : 0 };
  }
  const cachedSettings = await db.getCachedSettings().catch(() => []);
  return { total: cachedSettings.length, updated: 0 };
}

// ─── Main sync ────────────────────────────────────────────────────────────────

function hasChanges(r) {
  return r && !r.error && (r.new > 0 || r.updated > 0 || r.deleted > 0);
}

/**
 * Run a full incremental sync of all content.
 * Fetches the 1-doc Firestore bundle once, reconciles all 5 collections,
 * applies remote settings to DOM/UI, and emits events so pages auto-refresh.
 */
export async function syncAllContent(forceReconcile = false) {
  if (syncStatus.isSyncing) return syncStatus;
  if (!navigator.onLine) return { ...syncStatus, error: "offline" };

  setSyncing(true, { error: null });

  const result = { books: null, videos: null, channels: null, social: null, settings: null };

  try {
    // Force a single fresh Firestore REST bundle fetch shared across all 5 collections below
    let bundleRes = null;
    if (typeof appClient.refreshCatalogBundle === "function") {
      bundleRes = await appClient.refreshCatalogBundle().catch(() => null);
    }

    const remoteBundle = bundleRes?.bundle;
    const bundleSig = remoteBundle
      ? `${remoteBundle.updatedAt || ""}:${(remoteBundle.deletedIds || []).length}:${(remoteBundle.collections?.books || []).length}:${(remoteBundle.collections?.videos || []).length}`
      : null;

    // Fast path: if bundle signature is identical to last reconciled signature and not forced, skip 5 IndexedDB full scans
    if (!forceReconcile && bundleSig && bundleSig === _lastReconciledBundleSig) {
      const now = Date.now();
      setSyncing(false, { lastSync: now });
      return result;
    }

    result.books = await syncBooksIncremental().catch((e) => ({ error: e.message }));
    if (hasChanges(result.books)) emit({ type: "content_changed", entity: "books", ...result.books });

    result.videos = await syncVideosIncremental().catch((e) => ({ error: e.message }));
    if (hasChanges(result.videos)) emit({ type: "content_changed", entity: "videos", ...result.videos });

    result.channels = await syncVideoChannelsIncremental().catch((e) => ({ error: e.message }));
    if (hasChanges(result.channels)) emit({ type: "content_changed", entity: "channels", ...result.channels });

    result.social = await syncSocialChannelsIncremental().catch((e) => ({ error: e.message }));
    if (hasChanges(result.social)) emit({ type: "content_changed", entity: "social", ...result.social });

    result.settings = await syncSettingsIncremental().catch((e) => ({ error: e.message }));
    if (result.settings?.updated > 0) {
      emit({ type: "content_changed", entity: "settings", updated: result.settings.updated });
    }

    if (bundleSig) {
      _lastReconciledBundleSig = bundleSig;
    }

    // Sync pending favorites (user data — never affected by content sync)
    try {
      const u = await appClient.auth.me().catch(() => null);
      if (u) {
        const { syncPendingFavorites } = await import("@/lib/offlineSync");
        await syncPendingFavorites(u.email);
      }
    } catch (e) { /* skip */ }

    const now = Date.now();
    await db.setMeta(META_LAST_FULL_SYNC, now);
    setSyncing(false, { lastSync: now, lastResult: result });
    emit({ type: "sync_complete", result });
    return result;
  } catch (e) {
    setSyncing(false, { error: e.message });
    emit({ type: "sync_error", error: e.message });
    return { ...result, error: e.message };
  }
}

// ─── Background polling engine ────────────────────────────────────────────────
let pollTimer = null;
let isRunning = false;
let cleanupFns = [];

/**
 * Start the background content sync engine.
 * - Runs an initial sync (delayed 3s so app loads first)
 * - Polls every 5 minutes while app is open
 * - Syncs immediately on "online" event and when tab regains focus
 * Returns a cleanup function.
 */
export function startContentSyncEngine() {
  if (isRunning) return;
  isRunning = true;

  // Initial sync — deferred until browser is idle after first paint so LCP/TTI stay uncontested
  let initialIdleId = null;
  let initialTimer = null;
  const triggerInitialSync = () => {
    syncAllContent().catch(() => {});
  };
  if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
    initialIdleId = window.requestIdleCallback(triggerInitialSync, { timeout: 2200 });
  } else {
    initialTimer = setTimeout(triggerInitialSync, 1800);
  }

  // Periodic polling removed to preserve daily Firestore read quota;
  // initial idle sync, realtime snapshot push, online reconnect, and manual sync handle updates.

  // Sync immediately when back online
  const handleOnline = () => syncAllContent().catch(() => {});
  window.addEventListener("online", handleOnline);

  // Sync when app/tab regains focus (throttled to at most once every 15 minutes)
  const RESUME_SYNC_THROTTLE_MS = 15 * 60 * 1000;
  const handleResumeSync = () => {
    const elapsed = Date.now() - (syncStatus.lastSync || 0);
    if (!document.hidden && navigator.onLine && elapsed > RESUME_SYNC_THROTTLE_MS) {
      syncAllContent().catch(() => {});
    }
  };
  document.addEventListener("visibilitychange", handleResumeSync);
  window.addEventListener("focus", handleResumeSync);

  // Start real-time Firestore listeners so DevPanel changes propagate immediately
  const stopRealtime =
    typeof appClient.startRealtimeCatalogSync === "function"
      ? appClient.startRealtimeCatalogSync()
      : null;

  // Forward local/realtime entity CRUD changes directly to all subscribed pages
  const handleLocalContentChanged = (e) => {
    const rawEntity = e?.detail?.entity;
    const mapped =
      rawEntity === "video_channels"
        ? "channels"
        : rawEntity === "social_channels"
        ? "social"
        : rawEntity === "app_settings"
        ? "settings"
        : rawEntity;
    if (mapped) {
      emit({ type: "content_changed", entity: mapped, new: 1, updated: 1, deleted: 1 });
    }
  };
  window.addEventListener("dau_content_changed", handleLocalContentChanged);

  cleanupFns = [
    () => stopRealtime?.(),
    () => {
      if (initialIdleId !== null && typeof window !== "undefined" && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(initialIdleId);
      }
      if (initialTimer !== null) clearTimeout(initialTimer);
    },
    () => clearInterval(pollTimer),
    () => window.removeEventListener("online", handleOnline),
    () => document.removeEventListener("visibilitychange", handleResumeSync),
    () => window.removeEventListener("focus", handleResumeSync),
    () => window.removeEventListener("dau_content_changed", handleLocalContentChanged),
  ];

  return () => {
    isRunning = false;
    cleanupFns.forEach((fn) => fn());
    cleanupFns = [];
  };
}

export async function forceSyncNow() {
  return syncAllContent();
}

export async function getSyncInfo() {
  const lastFullSync = await db.getMeta(META_LAST_FULL_SYNC);
  const booksCount = await db.getMeta("booksCount") || 0;
  const videosCount = await db.getMeta("videosCount") || 0;
  return { lastFullSync, booksCount, videosCount, ...syncStatus };
}