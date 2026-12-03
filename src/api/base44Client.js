import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  getDocFromServer,
  getDocsFromServer,
  setLogLevel,
} from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";
import * as offlineDB from "@/lib/offlineDB";
import { sendGmailMessage } from "@/lib/gmailService";
import { apiUrl, getApiCandidateUrls } from "@/lib/apiBase";

import seedBooks from "../../data-export/Books.json";
import seedVideos from "../../data-export/Videos.json";
import seedVideoChannels from "../../data-export/VideoChannels.json";
import seedSocialChannels from "../../data-export/SocialChannels.json";
import seedAppSettings from "../../data-export/AppSettings.json";
import seedAccountData from "../../data-export/AccountData.json";
import seedTranslationLanguages from "../../data-export/TranslationLanguages.json";
import seedTranslations from "../../data-export/Translations.json";

// ─── Firebase Initialization ──────────────────────────────────────────────────
const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
try {
  setLogLevel("silent");
} catch {}

let firestoreDb;
try {
  firestoreDb = initializeFirestore(
    app,
    {
      experimentalAutoDetectLongPolling: true,
    },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  firestoreDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}
export const db = firestoreDb;
export const auth = getAuth(app);

// Validate connection to Firestore on boot without wasting daily read quota if exhausted
async function testConnection() {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  if (!canAttemptFirestoreRead()) return;
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (isQuotaExceededError(error)) {
      markReadQuotaExhausted();
      return;
    }
    if (error instanceof Error && error.message.includes("the client is offline")) {
      await new Promise((r) => setTimeout(r, 2500));
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      if (!canAttemptFirestoreRead()) return;
      try {
        await getDocFromServer(doc(db, "test", "connection"));
      } catch (retryError) {
        if (isQuotaExceededError(retryError)) {
          markReadQuotaExhausted();
          return;
        }
        if (
          retryError instanceof Error &&
          retryError.message.includes("the client is offline") &&
          (typeof navigator === "undefined" || navigator.onLine !== false)
        ) {
          console.warn("Firestore connection using local offline cache fallback.");
        }
      }
    }
  }
}

// ─── Firestore Error Handler (Mandatory Schema) ───────────────────────────────
export const OperationType = {
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  LIST: "list",
  GET: "get",
  WRITE: "write",
};

export function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid || null,
      email: auth.currentUser?.email || null,
      emailVerified: auth.currentUser?.emailVerified || null,
      isAnonymous: auth.currentUser?.isAnonymous || null,
      tenantId: auth.currentUser?.tenantId || null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// ─── Helpers: Sanitization, IDs, Deleted-Seed Tracking ────────────────────────
const OWNER_EMAIL = "daraltawhid25@gmail.com";
const OWNER_EMAILS = new Set(["daraltawhid25@gmail.com", "mstqymm4@gmail.com"]);
const isOwnerAddress = (em) => !!em && OWNER_EMAILS.has(String(em).trim().toLowerCase());
const DELETED_IDS_KEY = "dau_deleted_entity_ids_v1";
const LOCAL_ENTITIES_PREFIX = "dau_entity_store_";
const USER_PROFILE_KEY = "dau_current_user_profile";

function sanitizeId(rawId, prefix = "doc") {
  const str = String(rawId || `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`)
    .replace(/[^a-zA-Z0-9_\-]/g, "_")
    .slice(0, 128);
  return str || `${prefix}_${Date.now()}`;
}

const PENDING_CATALOG_OPS_KEY = "dau_pending_catalog_ops_v1";
const READ_QUOTA_UNTIL_KEY = "dau_fs_read_quota_v2_until";
const WRITE_QUOTA_UNTIL_KEY = "dau_fs_write_quota_v2_until";

// Clear legacy poisoned write-quota flag that was previously triggered by read-quota errors
try {
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem("dau_fs_write_quota_until");
  }
} catch {}

function safeNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function isQuotaExceededError(err) {
  const msg = String(err?.message || err || "").toLowerCase();
  const code = String(err?.code || "").toLowerCase();
  return (
    code === "resource-exhausted" ||
    msg.includes("resource-exhausted") ||
    msg.includes("quota limit exceeded") ||
    msg.includes("quota exceeded")
  );
}

export function isReadQuotaExceededError(err) {
  if (!isQuotaExceededError(err)) return false;
  const msg = String(err?.message || err || "").toLowerCase();
  return msg.includes("read") && !msg.includes("write");
}

export function isWriteQuotaExceededError(err) {
  if (!isQuotaExceededError(err)) return false;
  return !isReadQuotaExceededError(err);
}

export function markReadQuotaExhausted() {
  try {
    // Pause Firestore reads for 30 minutes (server store + IndexedDB + writes continue working)
    localStorage.setItem(READ_QUOTA_UNTIL_KEY, String(Date.now() + 30 * 60 * 1000));
  } catch {}
}

export function isReadQuotaExhausted() {
  try {
    const until = Number(localStorage.getItem(READ_QUOTA_UNTIL_KEY) || 0);
    if (until > Date.now()) return true;
    if (until > 0) localStorage.removeItem(READ_QUOTA_UNTIL_KEY);
  } catch {}
  return false;
}

function canAttemptFirestoreRead() {
  return (typeof navigator === "undefined" || navigator.onLine !== false) && !isReadQuotaExhausted();
}

export function markWriteQuotaExhausted() {
  try {
    // Pause Firestore writes for 30 minutes (server store + localStorage + IndexedDB keep all edits)
    localStorage.setItem(WRITE_QUOTA_UNTIL_KEY, String(Date.now() + 30 * 60 * 1000));
  } catch {}
}

export function isWriteQuotaExhausted() {
  try {
    const until = Number(localStorage.getItem(WRITE_QUOTA_UNTIL_KEY) || 0);
    if (until > Date.now()) return true;
    if (until > 0) localStorage.removeItem(WRITE_QUOTA_UNTIL_KEY);
  } catch {}
  return false;
}

function canAttemptFirestoreWrite() {
  return (typeof navigator === "undefined" || navigator.onLine !== false) && !isWriteQuotaExhausted();
}

function isNetworkLikeError(err) {
  const msg = String(err?.message || err || "").toLowerCase();
  const code = String(err?.code || "").toLowerCase();
  if (isQuotaExceededError(err)) {
    if (isReadQuotaExceededError(err)) {
      markReadQuotaExhausted();
    } else {
      markWriteQuotaExhausted();
    }
    return true;
  }
  return (
    (typeof navigator !== "undefined" && navigator.onLine === false) ||
    code === "unavailable" ||
    code === "deadline-exceeded" ||
    msg.includes("client is offline") ||
    msg.includes("failed to get document because the client is offline") ||
    msg.includes("network") ||
    msg.includes("timeout")
  );
}

function nextMonotonicIso(...prevDates) {
  let maxMs = Date.now();
  for (const d of prevDates) {
    if (!d) continue;
    const parsed = Date.parse(String(d));
    if (Number.isFinite(parsed) && parsed >= maxMs) {
      maxMs = parsed + 1;
    }
  }
  return new Date(maxMs).toISOString();
}

function readLocalDirtySettingsMap() {
  try {
    const raw = localStorage.getItem("devs__dirty_keys");
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function readLocalSavedSettingsSet() {
  try {
    const raw = localStorage.getItem("devs__saved_keys");
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function readLocalSettingValue(key) {
  try {
    return localStorage.getItem("devs_" + key);
  } catch {
    return null;
  }
}

const LIVE_CATALOG_BUNDLE_DOC_ID = "set___live_catalog_bundle__";
const LIVE_CATALOG_BUNDLE_SETTING_KEY = "__live_catalog_bundle__";
const LIVE_CATALOG_BUNDLE_LS_KEY = "dau_live_catalog_bundle_cache_v1";

function isInternalBundleSetting(item) {
  if (!item || typeof item !== "object") return false;
  const k = String(item.setting_key || item.id || "");
  return (
    k === LIVE_CATALOG_BUNDLE_SETTING_KEY ||
    k === LIVE_CATALOG_BUNDLE_DOC_ID ||
    k.startsWith("__live_") ||
    k.startsWith("set___live_")
  );
}

let _bundleMemCache = null;
let _bundleFetchedAt = 0;
let _bundleInFlight = null;

function readCachedCatalogBundle() {
  if (_bundleMemCache) return _bundleMemCache;
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(LIVE_CATALOG_BUNDLE_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && parsed.collections) {
          _bundleMemCache = parsed;
          return parsed;
        }
      }
    }
  } catch {}
  return null;
}

function writeCachedCatalogBundle(bundle) {
  if (!bundle || typeof bundle !== "object") return;
  _bundleMemCache = bundle;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LIVE_CATALOG_BUNDLE_LS_KEY, JSON.stringify(bundle));
    }
  } catch {}
}

/**
 * Fetches the entire Developer Panel catalog bundle (app_settings, books, videos, video_channels, social_channels + deletedIds)
 * in a SINGLE Firestore document read (`app_settings/set___live_catalog_bundle__`).
 * Shared and deduplicated across all 5 collections so a full app sync consumes at most 1 Firestore read unit!
 */
let _bundleLastRemoteOk = false;

async function fetchFirestoreCatalogBundle({ force = false } = {}) {
  const now = Date.now();
  if (!force && _bundleMemCache && now - _bundleFetchedAt < 6000) {
    return { ok: _bundleLastRemoteOk, fromRemote: _bundleLastRemoteOk, bundle: _bundleMemCache };
  }
  if (_bundleInFlight) return _bundleInFlight;

  _bundleInFlight = (async () => {
    try {
      if (!canAttemptFirestoreRead()) {
        const cached = readCachedCatalogBundle();
        _bundleLastRemoteOk = false;
        return { ok: false, fromRemote: false, bundle: cached };
      }
      const ref = doc(db, "app_settings", LIVE_CATALOG_BUNDLE_DOC_ID);
      let snap = null;
      try {
        snap = await Promise.race([
          getDocFromServer(ref),
          new Promise((_, reject) => setTimeout(() => reject(new Error("bundle read timeout")), 4500)),
        ]);
      } catch (err) {
        if (isQuotaExceededError(err)) {
          markReadQuotaExhausted();
          const cached = readCachedCatalogBundle();
          _bundleLastRemoteOk = false;
          return { ok: false, fromRemote: false, bundle: cached };
        }
        snap = await Promise.race([
          getDoc(ref),
          new Promise((_, reject) => setTimeout(() => reject(new Error("bundle fallback timeout")), 3500)),
        ]);
      }
      if (snap && snap.exists()) {
        const data = snap.data();
        const rawJson = data?.setting_value;
        if (rawJson && typeof rawJson === "string") {
          const parsed = JSON.parse(rawJson);
          if (parsed && typeof parsed === "object" && parsed.collections) {
            if (Array.isArray(parsed.deletedIds)) {
              for (const delId of parsed.deletedIds) {
                markDeletedId(delId);
              }
            }
            _bundleFetchedAt = Date.now();
            _bundleLastRemoteOk = true;
            writeCachedCatalogBundle(parsed);
            return { ok: true, fromRemote: true, bundle: parsed };
          }
        }
      }
      const cached = readCachedCatalogBundle();
      _bundleLastRemoteOk = false;
      return { ok: false, fromRemote: false, bundle: cached };
    } catch (err) {
      if (isQuotaExceededError(err)) {
        markReadQuotaExhausted();
      }
      const cached = readCachedCatalogBundle();
      _bundleLastRemoteOk = false;
      return { ok: false, fromRemote: false, bundle: cached };
    } finally {
      _bundleInFlight = null;
    }
  })();

  return _bundleInFlight;
}

let _bundleWriteTimer = null;
const _liveCollectionSnapshots = new Map();

function buildCurrentLocalBundleObject() {
  const prevBundle = readCachedCatalogBundle() || { collections: {}, deletedIds: [] };
  const deleted = getDeletedIds();
  const getCol = (col) => {
    const raw = _liveCollectionSnapshots.has(col)
      ? _liveCollectionSnapshots.get(col) || []
      : Array.isArray(prevBundle.collections?.[col])
      ? prevBundle.collections[col]
      : [];
    return raw.filter(
      (item) =>
        item &&
        !deleted.has(String(item.id || "")) &&
        !deleted.has(sanitizeId(item.id || ""))
    );
  };
  return {
    collections: {
      app_settings: getCol("app_settings").filter((x) => !isInternalBundleSetting(x)),
      books: getCol("books").map((b) => {
        const { toc: _omitToc, ...rest } = b || {};
        return rest;
      }),
      videos: getCol("videos"),
      video_channels: getCol("video_channels"),
      social_channels: getCol("social_channels"),
    },
    deletedIds: Array.from(deleted),
    updatedAt: new Date().toISOString(),
  };
}

function updateLocalBundleSnapshot(collectionName, items, syncToLocalStorage = false) {
  if (!Array.isArray(items)) return;
  _liveCollectionSnapshots.set(collectionName, items);
  if (syncToLocalStorage) {
    const nextBundle = buildCurrentLocalBundleObject();
    writeCachedCatalogBundle(nextBundle);
  }
}

function serializeCatalogBundleUnderLimit(rawBundle, maxChars = 460000) {
  let serialized = JSON.stringify(rawBundle);
  if (serialized.length <= maxChars) return serialized;

  const stripHeavyField = (val, limit) =>
    typeof val === "string" && val.startsWith("data:") && val.length > limit ? "" : val;

  for (const dataLimit of [60000, 20000, 4000, 0]) {
    const compacted = {
      ...rawBundle,
      collections: {
        app_settings: (rawBundle.collections?.app_settings || []).map((s) => ({
          ...s,
          setting_value: stripHeavyField(s?.setting_value, dataLimit || 30000),
          previous_value: null,
        })),
        books: (rawBundle.collections?.books || []).map((b) => {
          const { toc: _omitToc, ...rest } = b || {};
          return {
            ...rest,
            cover_image: stripHeavyField(rest.cover_image, dataLimit),
            pdf_url: stripHeavyField(rest.pdf_url, dataLimit),
          };
        }),
        videos: (rawBundle.collections?.videos || []).map((v) => ({
          ...v,
          thumbnail: stripHeavyField(v?.thumbnail, dataLimit),
          video_url: stripHeavyField(v?.video_url, dataLimit),
        })),
        video_channels: (rawBundle.collections?.video_channels || []).map((c) => ({
          ...c,
          channel_logo: stripHeavyField(c?.channel_logo, dataLimit),
        })),
        social_channels: (rawBundle.collections?.social_channels || []).map((c) => ({
          ...c,
          icon_url: stripHeavyField(c?.icon_url, dataLimit),
        })),
      },
    };
    serialized = JSON.stringify(compacted);
    if (serialized.length <= maxChars) return serialized;
  }
  return serialized;
}

async function pushClientFirestoreBundleNow() {
  if (_bundleWriteTimer) {
    clearTimeout(_bundleWriteTimer);
    _bundleWriteTimer = null;
  }
  const nextBundle = buildCurrentLocalBundleObject();
  _bundleFetchedAt = Date.now();
  writeCachedCatalogBundle(nextBundle);

  if (!canAttemptFirestoreWrite()) return false;
  try {
    const serialized = serializeCatalogBundleUnderLimit(nextBundle, 460000);
    if (serialized.length <= 490000) {
      const now = new Date().toISOString();
      await setDoc(doc(db, "app_settings", LIVE_CATALOG_BUNDLE_DOC_ID), {
        id: LIVE_CATALOG_BUNDLE_DOC_ID,
        setting_key: LIVE_CATALOG_BUNDLE_SETTING_KEY,
        setting_value: serialized,
        setting_type: "json_bundle",
        changed_by: auth.currentUser?.email || OWNER_EMAIL,
        created_date: "2026-01-01T00:00:00.000Z",
        updated_date: now,
      });
      return true;
    }
  } catch (err) {
    if (isWriteQuotaExceededError(err)) markWriteQuotaExhausted();
  }
  return false;
}

function scheduleClientFirestoreBundlePush() {
  const nextBundle = buildCurrentLocalBundleObject();
  writeCachedCatalogBundle(nextBundle);
  if (_bundleWriteTimer) clearTimeout(_bundleWriteTimer);
  _bundleWriteTimer = setTimeout(() => {
    _bundleWriteTimer = null;
    pushClientFirestoreBundleNow().catch(() => {});
  }, 150);
}

async function fetchServerCatalogStore(collectionName) {
  const urls = getApiCandidateUrls(`/api/catalog-store/${encodeURIComponent(collectionName)}`);
  for (const url of urls) {
    try {
      const res = await Promise.race([
        fetch(url, { cache: "no-store" }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("server catalog timeout")), 5500)),
      ]);
      if (!res || !res.ok) continue;
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!ct.includes("application/json")) continue;
      const data = await res.json();
      if (data && data.ok !== false) {
        const rawItems = Array.isArray(data.items) ? data.items : [];
        const items =
          collectionName === "app_settings"
            ? rawItems.filter((x) => !isInternalBundleSetting(x))
            : rawItems;
        return {
          ok: true,
          items,
          deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
        };
      }
    } catch {}
  }
  return { items: [], deletedIds: [], ok: false };
}

async function saveToServerCatalogStore(collectionName, item) {
  return saveBatchToServerCatalogStore(collectionName, [item]);
}

async function saveBatchToServerCatalogStore(collectionName, items) {
  const payloadItems = Array.isArray(items) ? items.filter(Boolean) : [];
  if (payloadItems.length === 0) return { ok: true, verified: true };
  const urls = getApiCandidateUrls(`/api/catalog-store/${encodeURIComponent(collectionName)}`);
  let lastErr = "Server save network error";
  for (const url of urls) {
    try {
      const res = await Promise.race([
        fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payloadItems.length === 1 ? { item: payloadItems[0] } : { items: payloadItems }),
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("server save timeout")), 6000)),
      ]);
      if (!res || !res.ok) {
        const errBody = await res?.json?.().catch(() => null);
        lastErr = errBody?.error || `HTTP ${res?.status || 0}`;
        continue;
      }
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!ct.includes("application/json")) continue;
      const data = await res.json().catch(() => null);
      if (data && data.ok === true) {
        return { ok: true, verified: Boolean(data.verified) };
      }
      lastErr = data?.error || "Unverified server response";
    } catch (err) {
      lastErr = err?.message || "Server save network error";
    }
  }
  return { ok: false, error: lastErr };
}

async function deleteFromServerCatalogStore(collectionName, docId) {
  const urls = getApiCandidateUrls(`/api/catalog-store/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`);
  let lastErr = "Server delete network error";
  for (const url of urls) {
    try {
      const res = await Promise.race([
        fetch(url, { method: "DELETE" }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("server delete timeout")), 6000)),
      ]);
      if (!res || !res.ok) {
        const errBody = await res?.json?.().catch(() => null);
        lastErr = errBody?.error || `HTTP ${res?.status || 0}`;
        continue;
      }
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!ct.includes("application/json")) continue;
      const data = await res.json().catch(() => null);
      if (data && data.ok === true) {
        return { ok: true, verified: Boolean(data.verified) };
      }
      lastErr = data?.error || "Unverified server delete response";
    } catch (err) {
      lastErr = err?.message || "Server delete network error";
    }
  }
  return { ok: false, error: lastErr };
}

function readPendingCatalogOps() {
  try {
    const raw = localStorage.getItem(PENDING_CATALOG_OPS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingCatalogOps(ops) {
  try {
    if (!ops || ops.length === 0) {
      localStorage.removeItem(PENDING_CATALOG_OPS_KEY);
    } else {
      localStorage.setItem(PENDING_CATALOG_OPS_KEY, JSON.stringify(ops));
    }
  } catch {}
}

function enqueueCatalogOp(op) {
  if (!op) return;
  const ops = readPendingCatalogOps().filter(
    (item) => !(item.collectionName === op.collectionName && item.docId === op.docId)
  );
  ops.push({ ...op, queuedAt: Date.now() });
  writePendingCatalogOps(ops);
}

function clearPendingCatalogOp(collectionName, docId) {
  const ops = readPendingCatalogOps();
  if (ops.length === 0) return;
  const next = ops.filter(
    (item) => !(item.collectionName === collectionName && (item.docId === docId || item.cleanId === docId))
  );
  if (next.length !== ops.length) {
    writePendingCatalogOps(next);
  }
}

function applyPendingOpsToCatalogList(collectionName, remoteList, sanitizeFn) {
  const ops = readPendingCatalogOps().filter((op) => op.collectionName === collectionName);
  if (ops.length === 0) return Array.isArray(remoteList) ? remoteList : [];
  const byId = new Map();
  for (const item of remoteList || []) {
    const mapKey = collectionName === "app_settings" ? String(item?.setting_key || item?.id || "") : String(item?.id || "");
    if (mapKey) byId.set(mapKey, item);
  }
  for (const op of ops) {
    if (op.op === "delete") {
      byId.delete(op.docId);
      if (op.cleanId) byId.delete(op.cleanId);
    } else if ((op.op === "create" || op.op === "update") && op.payload) {
      const mapKey =
        collectionName === "app_settings"
          ? String(op.payload?.setting_key || op.docId || "")
          : String(op.docId || op.payload?.id || "");
      const clean = sanitizeFn(op.payload, byId.get(mapKey) || {});
      byId.set(collectionName === "app_settings" ? String(clean.setting_key || clean.id) : clean.id, clean);
    }
  }
  return Array.from(byId.values());
}

function truncStr(val, maxBytes, fallback = "") {
  if (val === undefined || val === null) return fallback;
  const str = String(val);
  if (str.length * 3 <= maxBytes) return str;
  const encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
  if (!encoder) return str.slice(0, maxBytes);
  const bytes = encoder.encode(str);
  if (bytes.length <= maxBytes) return str;
  let cut = maxBytes;
  while (cut > 0 && (bytes[cut] & 0xc0) === 0x80) cut--;
  return new TextDecoder().decode(bytes.subarray(0, cut));
}

function getDeletedIds() {
  try {
    return new Set(JSON.parse(localStorage.getItem(DELETED_IDS_KEY) || "[]"));
  } catch {
    return new Set();
  }
}

function markDeletedId(id) {
  if (!id) return;
  try {
    const set = getDeletedIds();
    set.add(String(id));
    set.add(sanitizeId(id));
    localStorage.setItem(DELETED_IDS_KEY, JSON.stringify(Array.from(set)));
  } catch {}
}

function unmarkDeletedId(id) {
  if (!id) return;
  try {
    const set = getDeletedIds();
    set.delete(String(id));
    set.delete(sanitizeId(id));
    localStorage.setItem(DELETED_IDS_KEY, JSON.stringify(Array.from(set)));
  } catch {}
}

function isVerifiedUser() {
  return Boolean(auth.currentUser && auth.currentUser.emailVerified);
}

function canWriteAdminFirestore() {
  return true;
}

function sortRecords(items, sortExpr, limitCount) {
  const list = Array.isArray(items) ? [...items] : [];
  if (sortExpr && typeof sortExpr === "string") {
    const desc = sortExpr.startsWith("-");
    const field = desc ? sortExpr.slice(1) : sortExpr;
    list.sort((a, b) => {
      const va = a?.[field] ?? "";
      const vb = b?.[field] ?? "";
      if (va === vb) return 0;
      return (va > vb ? 1 : -1) * (desc ? -1 : 1);
    });
  }
  if (limitCount && Number(limitCount) > 0) {
    return list.slice(0, Number(limitCount));
  }
  return list;
}

function filterRecords(items, queryObj) {
  if (!queryObj || typeof queryObj !== "object") return items;
  return items.filter((item) =>
    Object.entries(queryObj).every(([k, v]) => {
      if (v === undefined) return true;
      return item?.[k] === v;
    })
  );
}

// ─── Schema Sanitizers (Match firebase-blueprint.json & firestore.rules) ──────
function parseBookToc(rawToc) {
  if (!rawToc) return [];
  if (Array.isArray(rawToc)) {
    return rawToc.filter((x) => x && !x.isAuto).slice(0, 500);
  }
  if (typeof rawToc === "string") {
    try {
      const parsed = JSON.parse(rawToc);
      return Array.isArray(parsed)
        ? parsed.filter((x) => x && !x.isAuto).slice(0, 500)
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

function sanitizeBook(raw, existing = {}) {
  const now = new Date().toISOString();
  const merged = { ...existing, ...raw };
  const id = sanitizeId(merged.id, "book");
  const cleanToc = parseBookToc(merged.toc ?? existing.toc);
  let serializedToc = "";
  if (cleanToc.length > 0) {
    try {
      const json = JSON.stringify(cleanToc);
      if (json.length <= 145000) {
        serializedToc = json;
      }
    } catch {}
  }

  const out = {
    id,
    title: truncStr(merged.title || "بدون عنوان", 500),
    author: truncStr(merged.author || "غير معروف", 300),
    category: truncStr(merged.category || "عام", 200),
    description: truncStr(merged.description ?? "", 5000),
    cover_image: truncStr(merged.cover_image ?? "", 500000),
    pdf_url: truncStr(merged.pdf_url ?? "", 500000),
    pages_count:
      merged.pages_count === null || merged.pages_count === undefined || merged.pages_count === ""
        ? null
        : safeNum(merged.pages_count, 0),
    language: truncStr(merged.language || "العربية", 100),
    is_featured: Boolean(merged.is_featured),
    rating: safeNum(merged.rating, 0),
    status: truncStr(merged.status || "published", 50),
    ...(serializedToc ? { toc: serializedToc } : {}),
    created_date: truncStr(existing.created_date || merged.created_date || now, 64),
    updated_date: truncStr(raw?.updated_date || now, 64),
    created_by: truncStr(merged.created_by || auth.currentUser?.email || OWNER_EMAIL, 256),
  };
  return out;
}

function sanitizeVideo(raw, existing = {}) {
  const now = new Date().toISOString();
  const merged = { ...existing, ...raw };
  const id = sanitizeId(merged.id, "video");
  const ytUrl = String(merged.youtube_url ?? "");
  const isShortUrl = ytUrl.includes("/shorts/");
  const rawType = merged.video_type || (isShortUrl ? "short" : "normal");
  const normalizedType = isShortUrl && (rawType === "youtube" || rawType === "normal") ? "short" : rawType;
  return {
    id,
    title: truncStr(merged.title || "فيديو", 500),
    description: truncStr(merged.description ?? "", 5000),
    youtube_url: truncStr(ytUrl, 2000),
    video_url: truncStr(merged.video_url ?? "", 500000),
    video_type: truncStr(normalizedType, 50),
    channel_id: truncStr(merged.channel_id ?? "", 128),
    channel_name: truncStr(merged.channel_name ?? "", 300),
    category: truncStr(merged.category || "عام", 200),
    thumbnail: truncStr(merged.thumbnail ?? "", 500000),
    duration: truncStr(merged.duration ?? "", 50),
    is_featured: Boolean(merged.is_featured),
    visible: merged.visible !== false,
    sort_order: safeNum(merged.sort_order, 0),
    created_date: truncStr(existing.created_date || merged.created_date || now, 64),
    updated_date: truncStr(raw?.updated_date || now, 64),
  };
}

function sanitizeVideoChannel(raw, existing = {}) {
  const now = new Date().toISOString();
  const merged = { ...existing, ...raw };
  const id = sanitizeId(merged.id, "channel");
  return {
    id,
    name: truncStr(merged.name || "قناة", 300),
    channel_logo: truncStr(merged.channel_logo ?? "", 500000),
    description: truncStr(merged.description ?? "", 2000),
    youtube_url: truncStr(merged.youtube_url ?? "", 2000),
    category: truncStr(merged.category || "عام", 200),
    sort_order: safeNum(merged.sort_order, 0),
    visible: merged.visible !== false,
    created_date: truncStr(existing.created_date || merged.created_date || now, 64),
    updated_date: truncStr(raw?.updated_date || now, 64),
  };
}

function sanitizeSocialChannel(raw, existing = {}) {
  const now = new Date().toISOString();
  const merged = { ...existing, ...raw };
  const id = sanitizeId(merged.id, "social");
  return {
    id,
    name: truncStr(merged.name || "قناة تواصل", 300),
    channel_type: truncStr(merged.channel_type || "other", 100),
    url: truncStr(merged.url || "https://example.com", 2000),
    icon_url: truncStr(merged.icon_url ?? "", 500000),
    description: truncStr(merged.description ?? "", 2000),
    sort_order: safeNum(merged.sort_order, 0),
    visible: merged.visible !== false,
    created_date: truncStr(existing.created_date || merged.created_date || now, 64),
    updated_date: truncStr(raw?.updated_date || now, 64),
  };
}

function sanitizeAppSetting(raw, existing = {}) {
  const now = new Date().toISOString();
  const merged = { ...existing, ...raw };
  const key = truncStr(merged.setting_key || merged.id || "setting", 128);
  const id = sanitizeId(key, "set");
  return {
    id,
    setting_key: key,
    setting_value: truncStr(merged.setting_value ?? "", 500000),
    setting_type: truncStr(merged.setting_type || "text", 50),
    description: merged.description ? truncStr(merged.description, 1000) : null,
    changed_by: truncStr(merged.changed_by || auth.currentUser?.email || OWNER_EMAIL, 256),
    previous_value: merged.previous_value ? truncStr(merged.previous_value, 500000) : null,
    created_date: truncStr(existing.created_date || merged.created_date || now, 64),
    updated_date: truncStr(raw?.updated_date || now, 64),
  };
}

// Deduplicate exported AppSettings by setting_key (keeping most recent exported entry),
// then normalize timestamps to a baseline past epoch so seed defaults NEVER beat real edits.
const SEED_BASELINE_ISO = "2020-01-01T00:00:00.000Z";
const dedupedSeedSettings = (() => {
  const map = new Map();
  for (const s of seedAppSettings || []) {
    if (!s?.setting_key) continue;
    const prev = map.get(s.setting_key);
    if (!prev || String(s.updated_date || "") > String(prev.updated_date || "")) {
      map.set(s.setting_key, s);
    }
  }
  return Array.from(map.values()).map((s) =>
    sanitizeAppSetting({
      ...s,
      id: sanitizeId(s.setting_key, "set"),
      created_date: SEED_BASELINE_ISO,
      updated_date: SEED_BASELINE_ISO,
    })
  );
})();

// ─── Firestore Public Collection Adapter (with Memory + IndexedDB + Server Store + Seed Sync) ─
function createPublicCatalogEntity({
  collectionName,
  sanitizeFn,
  getCachedAll,
  cacheAll,
  replaceCachedAll,
  deleteCached,
  seedList,
}) {
  let memCache = null;
  let localLoadPromise = null;
  let inFlightFetch = null;
  let realtimeUnsub = null;
  let lastNetworkFetchAt = 0;
  const NETWORK_TTL_MS = 8000;

  const dispatchChanged = () => {
    try {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("dau_content_changed", { detail: { entity: collectionName } }));
      }
    } catch {}
  };

  function deduplicateSettingsIfNeeded(items) {
    if (collectionName !== "app_settings" || !Array.isArray(items)) return items;
    const byKey = new Map();
    for (const item of items) {
      if (!item || isInternalBundleSetting(item)) continue;
      const k = String(item.setting_key || item.id || "");
      if (!k) continue;
      const normalized = sanitizeFn({ ...item, id: sanitizeId(k, "set"), setting_key: k }, item);
      const prev = byKey.get(k);
      if (!prev || String(normalized.updated_date || "") >= String(prev.updated_date || "")) {
        byKey.set(k, normalized);
      }
    }
    return Array.from(byKey.values());
  }

  function filterDeleted(items) {
    const deleted = getDeletedIds();
    const cleaned = (items || [])
      .filter(
        (item) =>
          item &&
          !(collectionName === "app_settings" && isInternalBundleSetting(item)) &&
          !deleted.has(String(item.id)) &&
          !deleted.has(sanitizeId(item.id))
      )
      .map((item) => sanitizeFn(item, item));
    return deduplicateSettingsIfNeeded(cleaned);
  }

  function mergeSeedWithItems(items, hasAuthoritativeRemote = false) {
    if (!seedList || seedList.length === 0) return items || [];
    if (collectionName === "app_settings") {
      // Keep the newest record per setting_key across seedList and local/server items
      const map = new Map();
      for (const s of seedList) {
        if (!s || isInternalBundleSetting(s)) continue;
        const k = String(s?.setting_key || s?.id || "");
        if (!k) continue;
        const cleanS = sanitizeFn({ ...s, id: sanitizeId(k, "set"), setting_key: k });
        const prev = map.get(k);
        if (!prev || String(cleanS.updated_date || "") >= String(prev.updated_date || "")) {
          map.set(k, cleanS);
        }
      }
      for (const item of items || []) {
        if (!item || isInternalBundleSetting(item)) continue;
        const k = String(item?.setting_key || item?.id || "");
        if (!k) continue;
        const prev = map.get(k);
        const normalized = sanitizeFn({ ...item, id: sanitizeId(k, "set"), setting_key: k }, prev || item);
        if (!prev || String(normalized.updated_date || "") >= String(prev.updated_date || "")) {
          map.set(k, normalized);
        }
      }
      return Array.from(map.values());
    }
    const isLocallyInitialized =
      typeof localStorage !== "undefined" &&
      localStorage.getItem(`dau_${collectionName}_initialized`) === "true";

    // When an authoritative remote store/Firestore collection is available or already initialized,
    // NEVER resurrect deleted or old items from static seed JSON files!
    if (hasAuthoritativeRemote || isLocallyInitialized) {
      return (items || []).map((x) => sanitizeFn(x, x));
    }
    if (!items || items.length === 0) {
      const deleted = getDeletedIds();
      return (seedList || [])
        .map((x) => sanitizeFn(x))
        .filter((x) => !deleted.has(String(x.id)) && !deleted.has(sanitizeId(x.id)));
    }
    return (items || []).map((x) => sanitizeFn(x, x));
  }

  function preserveHeavyLocalFieldsIfCompacted(remoteItem, localItem) {
    if (!remoteItem || !localItem) return remoteItem;
    const merged = { ...remoteItem };
    for (const field of ["cover_image", "toc", "thumbnail", "channel_logo", "icon_url", "pdf_url", "video_url"]) {
      if ((!merged[field] || merged[field] === "") && localItem[field]) {
        merged[field] = localItem[field];
      }
    }
    return merged;
  }

  function reconcileAuthoritativeCatalogItems(localItems, remoteLists) {
    const deleted = getDeletedIds();
    if (collectionName === "app_settings") {
      const map = new Map();
      for (const item of localItems || []) {
        if (!item || isInternalBundleSetting(item)) continue;
        const k = String(item.setting_key || item.id || "");
        if (!k || deleted.has(k) || deleted.has(sanitizeId(k, "set"))) continue;
        map.set(k, sanitizeFn({ ...item, id: sanitizeId(k, "set"), setting_key: k }, item));
      }
      for (const list of remoteLists) {
        for (const srvItem of list || []) {
          if (!srvItem || isInternalBundleSetting(srvItem)) continue;
          const k = String(srvItem.setting_key || srvItem.id || "");
          if (!k || deleted.has(k) || deleted.has(sanitizeId(k, "set"))) continue;
          const prev = map.get(k);
          const merged = preserveHeavyLocalFieldsIfCompacted(srvItem, prev);
          const cleanSrv = sanitizeFn({ ...merged, id: sanitizeId(k, "set"), setting_key: k }, prev || merged);
          if (!prev || String(cleanSrv.updated_date || "") >= String(prev.updated_date || "")) {
            map.set(k, cleanSrv);
          }
        }
      }
      return Array.from(map.values());
    }

    // For books, videos, video_channels, social_channels:
    // Remote authoritative list REPLACES localItems so deletions on Firestore/Developer Panel
    // immediately remove deleted items from every device!
    const localById = new Map();
    for (const item of localItems || []) {
      if (item?.id) {
        localById.set(String(item.id), item);
        localById.set(sanitizeId(item.id), item);
      }
    }

    const remoteMap = new Map();
    for (const list of remoteLists) {
      for (const srvItem of list || []) {
        if (!srvItem) continue;
        const rawId = String(srvItem.id || "");
        const cleanId = sanitizeId(rawId);
        if (!rawId || deleted.has(rawId) || deleted.has(cleanId)) continue;
        const prevRemote = remoteMap.get(cleanId);
        const localMatch = localById.get(rawId) || localById.get(cleanId);
        const enriched = preserveHeavyLocalFieldsIfCompacted(srvItem, prevRemote || localMatch);
        const cleanSrv = sanitizeFn(enriched, prevRemote || localMatch || enriched);
        if (!prevRemote || String(cleanSrv.updated_date || "") >= String(prevRemote.updated_date || "")) {
          remoteMap.set(cleanId, cleanSrv);
        }
      }
    }
    return Array.from(remoteMap.values());
  }

  let lastLocalMutationAt = 0;

  function upsertMemCacheItems(newItems, isLocalMutation = true) {
    const list = Array.isArray(newItems) ? newItems.filter(Boolean) : [];
    if (list.length === 0) return memCache || [];
    if (isLocalMutation) lastLocalMutationAt = Date.now();
    const base = Array.isArray(memCache) ? memCache : [];
    const byKey = new Map();
    for (const row of base) {
      if (!row) continue;
      const k = collectionName === "app_settings" ? String(row.setting_key || row.id || "") : String(row.id || "");
      if (k) byKey.set(k, row);
    }
    for (const item of list) {
      const k = collectionName === "app_settings" ? String(item.setting_key || item.id || "") : String(item.id || "");
      if (k) byKey.set(k, item);
    }
    const newKeys = new Set(
      list.map((item) => (collectionName === "app_settings" ? String(item.setting_key || item.id || "") : String(item.id || "")))
    );
    const rest = [];
    for (const [k, v] of byKey.entries()) {
      if (!newKeys.has(k)) rest.push(v);
    }
    memCache = deduplicateSettingsIfNeeded([...list, ...rest]);
    updateLocalBundleSnapshot(collectionName, memCache, isLocalMutation);
    return memCache;
  }

  function removeMemCacheIds(ids) {
    lastLocalMutationAt = Date.now();
    const idSet = new Set((Array.isArray(ids) ? ids : [ids]).filter(Boolean).map(String));
    if (idSet.size === 0) return memCache || [];
    const base = Array.isArray(memCache) ? memCache : [];
    memCache = base.filter((x) => {
      if (!x) return false;
      if (idSet.has(String(x.id)) || idSet.has(sanitizeId(x.id))) return false;
      if (collectionName === "app_settings" && x.setting_key && idSet.has(String(x.setting_key))) return false;
      return true;
    });
    updateLocalBundleSnapshot(collectionName, memCache, true);
    return memCache;
  }

  async function loadLocalList() {
    if (Array.isArray(memCache)) {
      const withPending = applyPendingOpsToCatalogList(collectionName, memCache, sanitizeFn);
      return filterDeleted(withPending);
    }
    if (localLoadPromise) return localLoadPromise;

    localLoadPromise = (async () => {
      try {
        const [cached, serverStore] = await Promise.all([
          getCachedAll().catch(() => []),
          fetchServerCatalogStore(collectionName),
        ]);
        if (Array.isArray(serverStore.deletedIds)) {
          for (const delId of serverStore.deletedIds) {
            markDeletedId(delId);
          }
        }

        const cachedBundle = readCachedCatalogBundle();
        if (Array.isArray(cachedBundle?.deletedIds)) {
          for (const delId of cachedBundle.deletedIds) {
            markDeletedId(delId);
          }
        }
        const hasBundleCol = Array.isArray(cachedBundle?.collections?.[collectionName]);
        const bundleItems = hasBundleCol ? cachedBundle.collections[collectionName] : [];

        const hasAuthoritativeRemote = Boolean(serverStore.ok) || hasBundleCol;
        let working;
        if (collectionName === "app_settings") {
          working = reconcileAuthoritativeCatalogItems(cached, [bundleItems, serverStore.ok ? serverStore.items : []]);
        } else if (serverStore.ok) {
          working = reconcileAuthoritativeCatalogItems(cached, [serverStore.items]);
        } else if (hasBundleCol) {
          working = reconcileAuthoritativeCatalogItems(cached, [bundleItems]);
        } else {
          working = filterDeleted(cached);
        }

        const base = mergeSeedWithItems(working, hasAuthoritativeRemote);
        const withPending = applyPendingOpsToCatalogList(collectionName, base, sanitizeFn);
        const cleaned = filterDeleted(withPending);
        memCache = cleaned;
        updateLocalBundleSnapshot(collectionName, cleaned);
        return cleaned;
      } finally {
        localLoadPromise = null;
      }
    })();

    return localLoadPromise;
  }

  // Pre-warm memory cache immediately on startup without blocking
  loadLocalList().catch(() => {});

  async function readServerDoc(rawId, cleanId) {
    if (!canAttemptFirestoreRead()) return null;
    async function fetchOne(id) {
      if (!id || !canAttemptFirestoreRead()) return null;
      const dRef = doc(db, collectionName, id);
      try {
        const snap = await Promise.race([
          getDocFromServer(dRef),
          new Promise((_, reject) => setTimeout(() => reject(new Error("readServerDoc timeout")), 4000)),
        ]);
        if (snap?.exists()) return { docId: snap.id, data: snap.data() };
      } catch (err) {
        if (isQuotaExceededError(err)) {
          markReadQuotaExhausted();
          return null;
        }
        try {
          const snap = await Promise.race([
            getDoc(dRef),
            new Promise((_, reject) => setTimeout(() => reject(new Error("readServerDoc timeout")), 3000)),
          ]);
          if (snap?.exists()) return { docId: snap.id, data: snap.data() };
        } catch (err2) {
          if (isQuotaExceededError(err2)) markReadQuotaExhausted();
        }
      }
      return null;
    }
    const first = await fetchOne(rawId);
    if (first) return first;
    if (cleanId && cleanId !== rawId) {
      return await fetchOne(cleanId);
    }
    return null;
  }

  async function writeDocSafelyToFirestore(targetId, rawPayload, localExisting = {}) {
    const settingKey =
      collectionName === "app_settings"
        ? String(rawPayload?.setting_key || localExisting?.setting_key || targetId)
        : "";
    const docId =
      collectionName === "app_settings"
        ? sanitizeId(settingKey, "set")
        : sanitizeId(targetId);

    const safeUpdatedDate = nextMonotonicIso(
      rawPayload?.updated_date,
      localExisting?.updated_date
    );

    const toWrite = sanitizeFn(
      {
        ...localExisting,
        ...rawPayload,
        id: docId,
        ...(collectionName === "app_settings" ? { setting_key: settingKey } : {}),
        created_date: localExisting?.created_date || rawPayload?.created_date || safeUpdatedDate,
        updated_date: safeUpdatedDate,
      },
      localExisting
    );

    const cleanupDuplicateLegacySettingDoc = () => {
      if (collectionName === "app_settings" && settingKey && settingKey !== toWrite.id && canAttemptFirestoreWrite()) {
        deleteDoc(doc(db, "app_settings", settingKey)).catch(() => {});
      }
    };

    const ref = doc(db, collectionName, toWrite.id);
    try {
      await setDoc(ref, toWrite);
      cleanupDuplicateLegacySettingDoc();
      return toWrite;
    } catch (error) {
      if (collectionName === "books" && "toc" in toWrite) {
        try {
          const { toc: _omitToc, ...withoutToc } = toWrite;
          await setDoc(ref, withoutToc);
          return withoutToc;
        } catch {}
      }
      const code = String(error?.code || "").toLowerCase();
      const msg = String(error?.message || "").toLowerCase();
      if (code === "permission-denied" || msg.includes("permission-denied") || msg.includes("insufficient permissions")) {
        if (canAttemptFirestoreRead()) {
          try {
            const serverDoc = await readServerDoc(toWrite.id, docId);
            if (serverDoc?.data) {
              const matchedWrite = sanitizeFn(
                {
                  ...serverDoc.data,
                  ...toWrite,
                  id: toWrite.id,
                  created_date: serverDoc.data.created_date || toWrite.created_date,
                  updated_date: nextMonotonicIso(toWrite.updated_date, serverDoc.data.updated_date),
                },
                serverDoc.data
              );
              await setDoc(ref, matchedWrite);
              cleanupDuplicateLegacySettingDoc();
              return matchedWrite;
            }
          } catch (readErr) {
            if (isReadQuotaExceededError(readErr)) markReadQuotaExhausted();
          }
        }
        try {
          await deleteDoc(ref);
          await setDoc(ref, toWrite);
          cleanupDuplicateLegacySettingDoc();
          return toWrite;
        } catch (replaceErr) {
          throw replaceErr;
        }
      }
      throw error;
    }
  }

  async function flushPendingForThisCollection() {
    const ops = readPendingCatalogOps().filter((op) => op.collectionName === collectionName);
    if (ops.length === 0) return;

    for (const op of ops) {
      let serverRes = { ok: false };
      if (op.op === "delete") {
        serverRes = await deleteFromServerCatalogStore(collectionName, op.docId).catch(() => ({ ok: false }));
      } else if ((op.op === "create" || op.op === "update") && op.payload) {
        serverRes = await saveToServerCatalogStore(collectionName, op.payload).catch(() => ({ ok: false }));
      }
      if (serverRes.ok && !canAttemptFirestoreWrite()) {
        clearPendingCatalogOp(collectionName, op.docId);
        continue;
      }

      if (!canAttemptFirestoreWrite()) {
        if (serverRes.ok) clearPendingCatalogOp(collectionName, op.docId);
        continue;
      }
      try {
        if (op.op === "delete") {
          await deleteDoc(doc(db, collectionName, op.docId)).catch((e) => {
            if (isWriteQuotaExceededError(e)) throw e;
          });
          if (op.cleanId && op.cleanId !== op.docId) {
            await deleteDoc(doc(db, collectionName, op.cleanId)).catch((e) => {
              if (isWriteQuotaExceededError(e)) throw e;
            });
          }
          clearPendingCatalogOp(collectionName, op.docId);
        } else if (op.op === "create" || op.op === "update") {
          await writeDocSafelyToFirestore(op.docId, op.payload || {}, op.payload || {});
          clearPendingCatalogOp(collectionName, op.docId);
        }
      } catch (err) {
        if (isWriteQuotaExceededError(err)) {
          markWriteQuotaExhausted();
          if (serverRes.ok) clearPendingCatalogOp(collectionName, op.docId);
          break;
        }
        if (serverRes.ok) {
          clearPendingCatalogOp(collectionName, op.docId);
        }
      }
    }
    scheduleClientFirestoreBundlePush();
  }

  function hasListChanged(prevList, nextList) {
    if (!Array.isArray(prevList) || !Array.isArray(nextList)) return true;
    if (prevList.length !== nextList.length) return true;
    const prevMap = new Map();
    for (const item of prevList) {
      if (item?.id) prevMap.set(item.id, `${item.updated_date || ""}|${item.setting_value ?? ""}|${item.title ?? ""}|${item.name ?? ""}`);
    }
    for (const item of nextList) {
      if (!prevMap.has(item?.id)) return true;
      if (prevMap.get(item.id) !== `${item.updated_date || ""}|${item.setting_value ?? ""}|${item.title ?? ""}|${item.name ?? ""}`) return true;
    }
    return false;
  }

  function mergeSettingsWithLocal(remoteDocs, localDocs) {
    if (collectionName !== "app_settings") return remoteDocs;
    const dirtyMap = readLocalDirtySettingsMap();
    const savedKeys = readLocalSavedSettingsSet();
    const localKeyTsMap = (() => {
      try {
        const raw = localStorage.getItem("devs__key_ts");
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
      } catch {
        return {};
      }
    })();
    const pendingKeys = new Set(
      readPendingCatalogOps()
        .filter((op) => op.collectionName === "app_settings")
        .map((op) => String(op.payload?.setting_key || op.docId || ""))
    );

    const map = new Map();
    for (const item of localDocs || []) {
      if (!item || isInternalBundleSetting(item)) continue;
      const k = String(item?.setting_key || item?.id || "");
      if (!k) continue;
      map.set(k, sanitizeFn({ ...item, id: sanitizeId(k, "set"), setting_key: k }, item));
    }
    for (const item of remoteDocs || []) {
      if (!item || isInternalBundleSetting(item)) continue;
      const k = String(item?.setting_key || item?.id || "");
      if (!k) continue;
      const normalized = sanitizeFn({ ...item, id: sanitizeId(k, "set"), setting_key: k }, item);
      if (k in dirtyMap || pendingKeys.has(k)) {
        const prev = map.get(k);
        const localVal = k in dirtyMap ? dirtyMap[k] : (readLocalSettingValue(k) ?? prev?.setting_value);
        if (localVal !== null && localVal !== undefined) {
          map.set(
            k,
            sanitizeFn(
              {
                ...(prev || normalized),
                id: sanitizeId(k, "set"),
                setting_key: k,
                setting_value: String(localVal),
                updated_date: nextMonotonicIso(prev?.updated_date, normalized.updated_date),
              },
              prev || normalized
            )
          );
          continue;
        }
      }
      if (savedKeys.has(k)) {
        const prev = map.get(k);
        const localTs = String(localKeyTsMap[k] || prev?.updated_date || "");
        const remoteTs = String(normalized.updated_date || "");
        if (localTs && (!remoteTs || localTs > remoteTs)) {
          const localVal = readLocalSettingValue(k) ?? prev?.setting_value;
          if (localVal !== null && localVal !== undefined) {
            map.set(
              k,
              sanitizeFn(
                {
                  ...(prev || normalized),
                  id: sanitizeId(k, "set"),
                  setting_key: k,
                  setting_value: String(localVal),
                  updated_date: localTs,
                },
                prev || normalized
              )
            );
            continue;
          }
        }
      }
      const prev = map.get(k);
      if (!prev || String(normalized.updated_date || "") >= String(prev.updated_date || "")) {
        map.set(k, normalized);
      }
    }
    return Array.from(map.values());
  }

  function extractDocsFromSnapshot(snap, deleted) {
    if (collectionName !== "app_settings") {
      const list = [];
      snap.forEach((d) => {
        const data = d.data();
        const docId = String(d.id || data?.id);
        if (
          data &&
          !deleted.has(docId) &&
          !deleted.has(String(data?.id || "")) &&
          !deleted.has(sanitizeId(docId))
        ) {
          list.push(sanitizeFn({ ...data, id: docId }, data));
        }
      });
      return list;
    }

    // For app_settings: always pick the document with the newest updated_date per setting_key
    const byKey = new Map();
    snap.forEach((d) => {
      const data = d.data();
      const docId = String(d.id || data?.id);
      if (
        !data ||
        isInternalBundleSetting({ ...data, id: docId }) ||
        deleted.has(docId) ||
        deleted.has(String(data?.id || "")) ||
        deleted.has(sanitizeId(docId))
      ) {
        return;
      }
      const key = String(data.setting_key || docId);
      const canonicalId = sanitizeId(key, "set");
      const normalized = sanitizeFn({ ...data, id: canonicalId, setting_key: key }, data);
      const prev = byKey.get(key);
      if (!prev || String(normalized.updated_date || "") >= String(prev.updated_date || "")) {
        byKey.set(key, normalized);
      }
    });
    return Array.from(byKey.values());
  }

  async function queryFirestoreCollectionDirect() {
    if (!canAttemptFirestoreRead()) return { ok: false, items: [] };
    const colRef = collection(db, collectionName);
    try {
      const snap = await Promise.race([
        getDocsFromServer(colRef),
        new Promise((_, reject) => setTimeout(() => reject(new Error("getDocsFromServer timeout")), 5000)),
      ]);
      const deleted = getDeletedIds();
      return { ok: true, items: extractDocsFromSnapshot(snap, deleted) };
    } catch (err) {
      if (isQuotaExceededError(err)) {
        markReadQuotaExhausted();
        return { ok: false, items: [] };
      }
      try {
        const snap = await Promise.race([
          getDocs(colRef),
          new Promise((_, reject) => setTimeout(() => reject(new Error("getDocs fallback timeout")), 4000)),
        ]);
        const deleted = getDeletedIds();
        return { ok: true, items: extractDocsFromSnapshot(snap, deleted) };
      } catch (err2) {
        if (isQuotaExceededError(err2)) markReadQuotaExhausted();
        return { ok: false, items: [] };
      }
    }
  }

  async function fetchFromFirestore({ notifyOnDiff = false } = {}) {
    if (inFlightFetch) return inFlightFetch;

    inFlightFetch = (async () => {
      const fetchStartedAt = Date.now();
      try {
        await flushPendingForThisCollection();
        const [localBefore, bundleRes, serverStore] = await Promise.all([
          loadLocalList().catch(() => []),
          fetchFirestoreCatalogBundle(),
          fetchServerCatalogStore(collectionName),
        ]);
        if (Array.isArray(serverStore.deletedIds)) {
          for (const delId of serverStore.deletedIds) {
            markDeletedId(delId);
          }
        }
        if (Array.isArray(bundleRes?.bundle?.deletedIds)) {
          for (const delId of bundleRes.bundle.deletedIds) {
            markDeletedId(delId);
          }
        }

        const hasRemoteBundleCol =
          Boolean(bundleRes?.fromRemote) &&
          Array.isArray(bundleRes?.bundle?.collections?.[collectionName]);
        const bundleItems = Array.isArray(bundleRes?.bundle?.collections?.[collectionName])
          ? bundleRes.bundle.collections[collectionName]
          : [];

        // Only query the multi-doc Firestore collection directly if the 1-doc catalog bundle was missing on Firestore
        let directFs = { ok: false, items: [] };
        if (!hasRemoteBundleCol && !serverStore.ok && canAttemptFirestoreRead()) {
          directFs = await queryFirestoreCollectionDirect();
        }

        // If a local Developer Panel edit/add/delete occurred while this background network fetch was in flight,
        // do NOT overwrite the newer local state with an older network snapshot!
        if (lastLocalMutationAt > fetchStartedAt) {
          return loadLocalList();
        }

        const hasAuthoritativeRemote =
          Boolean(directFs.ok) || Boolean(serverStore.ok) || hasRemoteBundleCol;

        let docs;
        if (collectionName === "app_settings") {
          const remoteLists = [];
          if (hasRemoteBundleCol) remoteLists.push(bundleItems);
          if (serverStore.ok) remoteLists.push(serverStore.items);
          if (directFs.ok) remoteLists.push(directFs.items);
          docs =
            remoteLists.length > 0
              ? reconcileAuthoritativeCatalogItems(localBefore, remoteLists)
              : localBefore;
          docs = mergeSeedWithItems(docs, hasAuthoritativeRemote);
        } else if (directFs.ok) {
          docs = reconcileAuthoritativeCatalogItems(localBefore, [directFs.items]);
        } else if (serverStore.ok && hasRemoteBundleCol) {
          const bundleTs = String(bundleRes?.bundle?.updatedAt || "");
          const primaryList = bundleTs ? bundleItems : serverStore.items;
          docs = reconcileAuthoritativeCatalogItems(localBefore, [primaryList]);
        } else if (hasRemoteBundleCol) {
          docs = reconcileAuthoritativeCatalogItems(localBefore, [bundleItems]);
        } else if (serverStore.ok) {
          docs = reconcileAuthoritativeCatalogItems(localBefore, [serverStore.items]);
        } else {
          docs = mergeSeedWithItems(localBefore, false);
        }

        docs = deduplicateSettingsIfNeeded(docs);
        docs = applyPendingOpsToCatalogList(collectionName, docs, sanitizeFn);
        if (collectionName === "app_settings") {
          docs = mergeSettingsWithLocal(docs, localBefore);
        }
        docs = filterDeleted(docs);

        lastNetworkFetchAt = Date.now();
        if (typeof localStorage !== "undefined" && (hasAuthoritativeRemote || docs.length > 0)) {
          localStorage.setItem(`dau_${collectionName}_initialized`, "true");
        }

        const prev = memCache;
        const changed = hasListChanged(prev, docs);
        memCache = docs;
        updateLocalBundleSnapshot(collectionName, docs);

        // Always replace IndexedDB cache so deleted books/videos are permanently purged from IndexedDB.
        if (changed || hasAuthoritativeRemote) {
          if (typeof replaceCachedAll === "function") {
            replaceCachedAll(docs).catch(() => {});
          } else if (docs.length > 0) {
            cacheAll(docs).catch(() => {});
          }
        }
        if (changed && notifyOnDiff && prev !== null) {
          dispatchChanged();
        }

        return docs;
      } catch (error) {
        return loadLocalList();
      } finally {
        inFlightFetch = null;
      }
    })();

    return inFlightFetch;
  }

  return {
    async list(sort = "-created_date", limit = 1000) {
      if (navigator.onLine && lastNetworkFetchAt === 0) {
        const remoteFirst = await Promise.race([
          fetchFromFirestore({ notifyOnDiff: true }),
          new Promise((resolve) => setTimeout(() => resolve(null), 4000)),
        ]);
        if (Array.isArray(remoteFirst)) {
          return sortRecords(remoteFirst, sort, limit);
        }
      }
      const localItems = await loadLocalList();
      if (localItems && localItems.length > 0) {
        if (navigator.onLine && Date.now() - lastNetworkFetchAt > NETWORK_TTL_MS) {
          fetchFromFirestore({ notifyOnDiff: true }).catch(() => {});
        }
        return sortRecords(localItems, sort, limit);
      }
      const items = navigator.onLine ? await fetchFromFirestore() : localItems;
      return sortRecords(items, sort, limit);
    },

    async filter(queryObj = {}, sort = "-created_date", limit = 1000) {
      const all = await this.list(sort, 1000);
      return sortRecords(filterRecords(all, queryObj), sort, limit);
    },

    async get(id) {
      const rawId = String(id);
      const cleanId = sanitizeId(id);
      const deleted = getDeletedIds();
      if (deleted.has(rawId) || deleted.has(cleanId)) return null;

      const all = await loadLocalList();
      const localMatch = all.find((x) => x.id === rawId || x.id === cleanId || x.setting_key === id);
      if (localMatch) {
        return localMatch;
      }

      if (navigator.onLine) {
        const serverDoc = await readServerDoc(rawId, cleanId);
        if (serverDoc) {
          const item = sanitizeFn({ ...serverDoc.data, id: serverDoc.docId }, serverDoc.data);
          if (memCache) {
            memCache = deduplicateSettingsIfNeeded([
              item,
              ...memCache.filter((x) => x.id !== item.id && (collectionName !== "app_settings" || x.setting_key !== item.setting_key)),
            ]);
            updateLocalBundleSnapshot(collectionName, memCache);
          }
          cacheAll([item]).catch(() => {});
          return item;
        }
      }
      return null;
    },

    async create(payload) {
      const existingList = await loadLocalList().catch(() => []);
      const prevDates = [payload?.updated_date];
      if (collectionName === "app_settings") {
        const keyToMatch = payload?.setting_key || payload?.id;
        for (const row of existingList) {
          if (row?.setting_key === keyToMatch || row?.id === sanitizeId(keyToMatch, "set")) {
            prevDates.push(row.updated_date);
          }
        }
      }
      const item = sanitizeFn({
        ...payload,
        updated_date: nextMonotonicIso(...prevDates),
      });
      unmarkDeletedId(item.id);
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(`dau_${collectionName}_initialized`, "true");
      }
      enqueueCatalogOp({ collectionName, op: "create", docId: item.id, cleanId: item.id, payload: item });
      upsertMemCacheItems([item]);

      let firestoreSaved = false;
      let firestoreErr = null;
      const fsPromise = canAttemptFirestoreWrite()
        ? writeDocSafelyToFirestore(item.id, item, item)
            .then(async (saved) => {
              firestoreSaved = Boolean(saved);
              if (saved && saved.updated_date !== item.updated_date) {
                upsertMemCacheItems([saved]);
                cacheAll([saved]).catch(() => {});
              }
              await pushClientFirestoreBundleNow().catch(() => {});
              return saved;
            })
            .catch((error) => {
              firestoreErr = error;
              if (isWriteQuotaExceededError(error)) markWriteQuotaExhausted();
              return null;
            })
        : Promise.resolve(null);

      const [, serverRes] = await Promise.all([
        cacheAll([item]).catch(() => false),
        saveToServerCatalogStore(collectionName, item),
        Promise.race([fsPromise, new Promise((resolve) => setTimeout(resolve, 4500))]),
      ]);

      if (!serverRes.ok && !firestoreSaved && canAttemptFirestoreWrite()) {
        await fsPromise;
      }

      if (serverRes.ok || firestoreSaved) {
        clearPendingCatalogOp(collectionName, item.id);
        dispatchChanged();
        return item;
      }

      const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
      if (isOnline && firestoreErr && !isQuotaExceededError(firestoreErr)) {
        throw new Error(
          `تعذر حفظ البيانات في الخادم (${serverRes.error || firestoreErr?.message || "خطأ غير معروف"})`
        );
      }

      dispatchChanged();
      return item;
    },

    async update(id, payload) {
      const rawId = String(id);
      const cleanId = sanitizeId(id);
      const existingList = await loadLocalList().catch(() => []);
      const existing =
        existingList.find((x) => x.id === rawId || x.id === cleanId || (collectionName === "app_settings" && x.setting_key === id)) ||
        (await this.get(id)) ||
        { id: cleanId };

      const targetId =
        collectionName === "app_settings"
          ? sanitizeId(payload?.setting_key || existing.setting_key || cleanId, "set")
          : existing.id || cleanId;

      const prevDates = [existing.updated_date, payload?.updated_date];
      if (collectionName === "app_settings") {
        const keyToMatch = payload?.setting_key || existing.setting_key || rawId;
        for (const row of existingList) {
          if (row?.setting_key === keyToMatch || row?.id === targetId) {
            prevDates.push(row.updated_date);
          }
        }
      } else {
        for (const row of existingList) {
          if (row?.id === targetId || row?.id === rawId || row?.id === cleanId) {
            prevDates.push(row.updated_date);
          }
        }
      }

      const updated = sanitizeFn(
        {
          ...existing,
          ...payload,
          id: targetId,
          ...(existing.setting_key ? { setting_key: existing.setting_key } : {}),
          ...(payload?.setting_key ? { setting_key: payload.setting_key } : {}),
          created_date: existing.created_date || new Date().toISOString(),
          updated_date: nextMonotonicIso(...prevDates),
        },
        existing
      );
      unmarkDeletedId(updated.id);
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(`dau_${collectionName}_initialized`, "true");
      }
      enqueueCatalogOp({ collectionName, op: "update", docId: updated.id, cleanId: updated.id, payload: updated });
      upsertMemCacheItems([updated]);

      let firestoreSaved = false;
      let firestoreErr = null;
      const fsPromise = canAttemptFirestoreWrite()
        ? writeDocSafelyToFirestore(updated.id, updated, existing)
            .then(async (saved) => {
              firestoreSaved = Boolean(saved);
              if (saved && (saved.updated_date !== updated.updated_date || saved.created_date !== updated.created_date)) {
                upsertMemCacheItems([saved]);
                cacheAll([saved]).catch(() => {});
              }
              await pushClientFirestoreBundleNow().catch(() => {});
              return saved;
            })
            .catch((error) => {
              firestoreErr = error;
              if (isWriteQuotaExceededError(error)) markWriteQuotaExhausted();
              return null;
            })
        : Promise.resolve(null);

      const [, serverRes] = await Promise.all([
        cacheAll([updated]).catch(() => false),
        saveToServerCatalogStore(collectionName, updated),
        Promise.race([fsPromise, new Promise((resolve) => setTimeout(resolve, 4500))]),
      ]);

      if (!serverRes.ok && !firestoreSaved && canAttemptFirestoreWrite()) {
        await fsPromise;
      }

      if (serverRes.ok || firestoreSaved) {
        clearPendingCatalogOp(collectionName, updated.id);
        dispatchChanged();
        return updated;
      }

      const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
      if (isOnline && firestoreErr && !isQuotaExceededError(firestoreErr)) {
        throw new Error(
          `تعذر تحديث البيانات في الخادم (${serverRes.error || firestoreErr?.message || "خطأ غير معروف"})`
        );
      }

      dispatchChanged();
      return updated;
    },

    async batchUpdate(entries) {
      const list = Array.isArray(entries) ? entries.filter(Boolean) : [];
      if (list.length === 0) return [];
      const existingList = await loadLocalList().catch(() => []);
      const existingByKey = new Map();
      for (const row of existingList) {
        if (!row) continue;
        const k = collectionName === "app_settings" ? String(row.setting_key || row.id || "") : String(row.id || "");
        if (k) existingByKey.set(k, row);
      }

      const sanitizedItems = [];
      const pairs = [];
      for (const entry of list) {
        const rawId = String(entry.id || entry.setting_key || "");
        const cleanId = sanitizeId(rawId, collectionName === "app_settings" ? "set" : "doc");
        const existing = existingByKey.get(rawId) || existingByKey.get(cleanId) || { id: cleanId };
        const targetId =
          collectionName === "app_settings"
            ? sanitizeId(entry.setting_key || existing.setting_key || cleanId, "set")
            : existing.id || cleanId;
        const updated = sanitizeFn(
          {
            ...existing,
            ...entry,
            id: targetId,
            ...(existing.setting_key ? { setting_key: existing.setting_key } : {}),
            ...(entry.setting_key ? { setting_key: entry.setting_key } : {}),
            created_date: existing.created_date || new Date().toISOString(),
            updated_date: nextMonotonicIso(existing.updated_date, entry.updated_date),
          },
          existing
        );
        unmarkDeletedId(updated.id);
        enqueueCatalogOp({ collectionName, op: "update", docId: updated.id, cleanId: updated.id, payload: updated });
        sanitizedItems.push(updated);
        pairs.push({ updated, existing });
      }

      if (typeof localStorage !== "undefined") {
        localStorage.setItem(`dau_${collectionName}_initialized`, "true");
      }
      upsertMemCacheItems(sanitizedItems);

      let firestoreSavedCount = 0;
      const fsPromise = canAttemptFirestoreWrite()
        ? Promise.allSettled(
            pairs.map(({ updated, existing }) =>
              writeDocSafelyToFirestore(updated.id, updated, existing).then((saved) => {
                if (saved) firestoreSavedCount++;
                return saved;
              })
            )
          ).then(async (results) => {
            for (const r of results) {
              if (r.status === "rejected" && isWriteQuotaExceededError(r.reason)) {
                markWriteQuotaExhausted();
              }
            }
            await pushClientFirestoreBundleNow().catch(() => {});
          })
        : Promise.resolve();

      const [, serverRes] = await Promise.all([
        cacheAll(sanitizedItems).catch(() => false),
        saveBatchToServerCatalogStore(collectionName, sanitizedItems),
        Promise.race([fsPromise, new Promise((resolve) => setTimeout(resolve, 4500))]),
      ]);

      if (!serverRes.ok && firestoreSavedCount === 0 && canAttemptFirestoreWrite()) {
        await fsPromise;
      }

      if (serverRes.ok || firestoreSavedCount > 0) {
        for (const item of sanitizedItems) {
          clearPendingCatalogOp(collectionName, item.id);
        }
      }

      dispatchChanged();
      return sanitizedItems;
    },

    async delete(id) {
      const rawId = String(id);
      const cleanId = sanitizeId(id);
      const existingList = Array.isArray(memCache) ? memCache : [];
      const toDeleteItem = existingList.find((x) => x && (String(x.id) === rawId || String(x.id) === cleanId));

      markDeletedId(rawId);
      markDeletedId(cleanId);
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(`dau_${collectionName}_initialized`, "true");
      }
      const remaining = removeMemCacheIds([rawId, cleanId]);
      if (typeof replaceCachedAll === "function") {
        replaceCachedAll(remaining).catch(() => {});
      }
      enqueueCatalogOp({ collectionName, op: "delete", docId: rawId, cleanId });

      let firestoreDeleted = false;
      let firestoreErr = null;
      const doFirestoreDelete = async () => {
        if (!canAttemptFirestoreWrite()) return false;
        let lastErr = null;
        try {
          await deleteDoc(doc(db, collectionName, rawId));
        } catch (error) {
          lastErr = error;
        }
        if (cleanId !== rawId && !isWriteQuotaExceededError(lastErr)) {
          try {
            await deleteDoc(doc(db, collectionName, cleanId));
            lastErr = null;
          } catch (error) {
            lastErr = lastErr || error;
          }
        }
        await pushClientFirestoreBundleNow().catch(() => {});
        if (collectionName === "books" && toDeleteItem?.pdf_url) {
          deleteFirestorePdfChunks(toDeleteItem.pdf_url).catch(() => {});
        }
        if (lastErr) {
          if (isWriteQuotaExceededError(lastErr)) markWriteQuotaExhausted();
          firestoreErr = lastErr;
          return false;
        }
        firestoreDeleted = true;
        return true;
      };

      const fsPromise = doFirestoreDelete();
      const [, , serverDelRes] = await Promise.all([
        deleteCached ? deleteCached(rawId).catch(() => false) : Promise.resolve(true),
        deleteCached && cleanId !== rawId ? deleteCached(cleanId).catch(() => false) : Promise.resolve(true),
        deleteFromServerCatalogStore(collectionName, rawId),
        cleanId !== rawId ? deleteFromServerCatalogStore(collectionName, cleanId) : Promise.resolve({ ok: true }),
        Promise.race([fsPromise, new Promise((resolve) => setTimeout(resolve, 4500))]),
      ]);

      if (!serverDelRes.ok && !firestoreDeleted && canAttemptFirestoreWrite()) {
        await fsPromise;
      }

      if (serverDelRes.ok || firestoreDeleted) {
        clearPendingCatalogOp(collectionName, rawId);
        dispatchChanged();
        return { id: rawId, deleted: true, verified: true };
      }

      const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
      if (isOnline && firestoreErr && !isQuotaExceededError(firestoreErr)) {
        throw new Error(
          `تعذر حذف العنصر من الخادم (${serverDelRes.error || firestoreErr?.message || "خطأ غير معروف"})`
        );
      }

      dispatchChanged();
      return { id: rawId, deleted: true, verified: false };
    },
    flushPending: flushPendingForThisCollection,
    syncFromServer: () => fetchFromFirestore({ notifyOnDiff: true }),
    subscribeRealtime() {
      if (realtimeUnsub) return realtimeUnsub;
      realtimeUnsub = () => {
        realtimeUnsub = null;
      };
      return realtimeUnsub;
    },
  };
}

// ─── Favorites Entity (Firestore + IndexedDB) ─────────────────────────────────
let lastFavFetchAt = 0;
let inFlightFavSync = null;

const FavoriteEntity = {
  async list(sort = "-created_date", limit = 1000) {
    const localFavs = await offlineDB.getLocalFavorites().catch(() => []);
    const map = new Map();
    for (const f of localFavs) {
      if (f?.bookId) {
        map.set(f.bookId, {
          id: f.bookId,
          book_id: f.bookId,
          user_email: f.userEmail || auth.currentUser?.email || OWNER_EMAIL,
          created_date: new Date(f.date || Date.now()).toISOString(),
        });
      }
    }

    const syncFromCloud = async () => {
      if (inFlightFavSync) return inFlightFavSync;
      inFlightFavSync = (async () => {
        try {
          const serverStore = await fetchServerCatalogStore("favorites");
          if (serverStore?.items?.length) {
            for (const data of serverStore.items) {
              if (data?.book_id) {
                const rec = {
                  id: data.id || data.book_id,
                  book_id: data.book_id,
                  user_email: data.user_email || auth.currentUser?.email || OWNER_EMAIL,
                  ownerUid: data.ownerUid || "local_user",
                  created_date: data.created_date || new Date().toISOString(),
                };
                map.set(data.book_id, rec);
                offlineDB.saveLocalFavorite(data.book_id, rec.user_email).catch(() => {});
              }
            }
          }
          if (!navigator.onLine || !canAttemptFirestoreRead() || !isVerifiedUser() || !auth.currentUser) {
            lastFavFetchAt = Date.now();
            return;
          }
          const q = query(
            collection(db, "favorites"),
            where("ownerUid", "==", auth.currentUser.uid)
          );
          const snap = await getDocs(q);
          lastFavFetchAt = Date.now();
          snap.forEach((d) => {
            const data = d.data();
            if (data?.book_id) {
              const rec = {
                id: data.id || d.id,
                book_id: data.book_id,
                user_email: data.user_email || auth.currentUser?.email || "",
                ownerUid: data.ownerUid,
                created_date: data.created_date || new Date().toISOString(),
              };
              map.set(data.book_id, rec);
              offlineDB.saveLocalFavorite(data.book_id, rec.user_email).catch(() => {});
            }
          });
        } catch (error) {
          if (isQuotaExceededError(error)) {
            markReadQuotaExhausted();
          } else if (error instanceof Error && error.message.includes("Missing or insufficient permissions")) {
            handleFirestoreError(error, OperationType.LIST, "favorites");
          }
        } finally {
          inFlightFavSync = null;
        }
      })();
      return inFlightFavSync;
    };

    if (map.size > 0) {
      if (Date.now() - lastFavFetchAt > 30000) {
        syncFromCloud().catch(() => {});
      }
      return sortRecords(Array.from(map.values()), sort, limit);
    }

    if (Date.now() - lastFavFetchAt > 30000) {
      await syncFromCloud();
    }
    return sortRecords(Array.from(map.values()), sort, limit);
  },

  async filter(queryObj = {}, sort = "-created_date", limit = 1000) {
    const all = await this.list(sort, 1000);
    return sortRecords(filterRecords(all, queryObj), sort, limit);
  },

  async get(id) {
    const all = await this.list();
    return all.find((f) => f.id === id || f.book_id === id) || null;
  },

  async create(payload) {
    const bookId = sanitizeId(payload?.book_id || payload?.id, "book");
    const userEmail = truncStr(
      payload?.user_email || auth.currentUser?.email || OWNER_EMAIL,
      256
    );
    await offlineDB.saveLocalFavorite(bookId, userEmail).catch(() => {});
    const now = new Date().toISOString();
    const favId = auth.currentUser
      ? sanitizeId(`${auth.currentUser.uid}_${bookId}`, "fav")
      : bookId;
    const record = {
      id: favId,
      book_id: bookId,
      user_email: userEmail,
      ownerUid: auth.currentUser?.uid || "local_user",
      created_date: now,
    };
    await saveToServerCatalogStore("favorites", record).catch(() => {});
    if (canAttemptFirestoreWrite() && isVerifiedUser() && auth.currentUser) {
      setDoc(doc(db, "favorites", favId), record).catch((error) => {
        if (isQuotaExceededError(error)) markWriteQuotaExhausted();
      });
    }
    return record;
  },

  async update(id, payload) {
    return { id, ...payload };
  },

  async delete(id) {
    const localFavs = await offlineDB.getLocalFavorites().catch(() => []);
    const found = localFavs.find((f) => f.bookId === id || f.id === id);
    const bookId = found?.bookId || id;
    await offlineDB.removeLocalFavorite(bookId).catch(() => {});
    const favId = auth.currentUser ? sanitizeId(`${auth.currentUser.uid}_${bookId}`, "fav") : bookId;
    await deleteFromServerCatalogStore("favorites", favId).catch(() => {});
    await deleteFromServerCatalogStore("favorites", bookId).catch(() => {});
    if (canAttemptFirestoreWrite() && isVerifiedUser() && auth.currentUser) {
      deleteDoc(doc(db, "favorites", favId)).catch((error) => {
        if (isQuotaExceededError(error)) markWriteQuotaExhausted();
      });
    }
    return { id, deleted: true };
  },
};

// ─── AccountData Entity (Firestore + localStorage + Seed) ─────────────────────
const ACCOUNT_DATA_LS_KEY = "dau_cloud_account_data_v1";

function getLocalAccountRecords() {
  try {
    const raw = localStorage.getItem(ACCOUNT_DATA_LS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return Array.isArray(seedAccountData) ? [...seedAccountData] : [];
}

function saveLocalAccountRecords(records) {
  try {
    localStorage.setItem(ACCOUNT_DATA_LS_KEY, JSON.stringify(records));
  } catch {}
}

const AccountDataEntity = {
  async list() {
    let local = getLocalAccountRecords();
    try {
      const serverStore = await fetchServerCatalogStore("account_data");
      if (serverStore?.items?.length) {
        for (const item of serverStore.items) {
          if (item && item.id) {
            local = [item, ...local.filter((r) => r.id !== item.id && r.account_email !== item.account_email)];
          }
        }
        saveLocalAccountRecords(local);
      }
    } catch {}
    if (navigator.onLine && canAttemptFirestoreRead() && isVerifiedUser() && auth.currentUser) {
      try {
        const docId = sanitizeId(auth.currentUser.uid, "acc");
        const snap = await getDoc(doc(db, "account_data", docId));
        if (snap.exists()) {
          const data = snap.data();
          const merged = [
            data,
            ...local.filter((r) => r.account_email !== data.account_email),
          ];
          saveLocalAccountRecords(merged);
          return merged;
        }
      } catch (error) {
        if (isQuotaExceededError(error)) {
          markReadQuotaExhausted();
        } else if (error instanceof Error && error.message.includes("Missing or insufficient permissions")) {
          handleFirestoreError(error, OperationType.GET, "account_data");
        }
      }
    }
    return local;
  },

  async filter(queryObj = {}) {
    const all = await this.list();
    return filterRecords(all, queryObj);
  },

  async get(id) {
    const all = await this.list();
    return all.find((r) => r.id === id) || null;
  },

  async create(payload) {
    const now = new Date().toISOString();
    const docId = auth.currentUser
      ? sanitizeId(auth.currentUser.uid, "acc")
      : sanitizeId(payload?.id || payload?.account_email, "acc");
    const rec = {
      id: docId,
      account_email: truncStr(payload?.account_email || auth.currentUser?.email || OWNER_EMAIL, 256),
      ownerUid: auth.currentUser?.uid || "local_user",
      data: truncStr(payload?.data || "{}", 800000),
      data_version: Number(payload?.data_version) || 1,
      created_date: now,
      updated_date: now,
    };
    const all = getLocalAccountRecords().filter(
      (r) => r.id !== docId && r.account_email !== rec.account_email
    );
    all.unshift(rec);
    saveLocalAccountRecords(all);
    await saveToServerCatalogStore("account_data", rec).catch(() => {});

    if (canAttemptFirestoreWrite() && isVerifiedUser() && auth.currentUser) {
      try {
        await setDoc(doc(db, "account_data", docId), rec);
      } catch (error) {
        if (isQuotaExceededError(error)) markWriteQuotaExhausted();
      }
    }
    return rec;
  },

  async update(id, payload) {
    const all = getLocalAccountRecords();
    const existing = all.find((r) => r.id === id) || all[0] || {};
    const now = new Date().toISOString();
    const docId = auth.currentUser
      ? sanitizeId(auth.currentUser.uid, "acc")
      : sanitizeId(id || existing.id, "acc");
    let serverData = null;
    if (canAttemptFirestoreRead() && canAttemptFirestoreWrite() && isVerifiedUser() && auth.currentUser) {
      try {
        const snap = await getDoc(doc(db, "account_data", docId));
        if (snap.exists()) serverData = snap.data();
      } catch (err) {
        if (isQuotaExceededError(err)) markReadQuotaExhausted();
      }
    }
    const updated = {
      id: docId,
      account_email: truncStr(
        serverData?.account_email || existing.account_email || payload?.account_email || auth.currentUser?.email || OWNER_EMAIL,
        256
      ),
      ownerUid: serverData?.ownerUid || auth.currentUser?.uid || existing.ownerUid || "local_user",
      data: truncStr(payload?.data ?? existing.data ?? "{}", 800000),
      data_version: Number(payload?.data_version ?? existing.data_version) || 1,
      created_date: truncStr(serverData?.created_date || existing.created_date || now, 64),
      updated_date: now,
    };
    const next = [
      updated,
      ...all.filter((r) => r.id !== id && r.id !== docId && r.account_email !== updated.account_email),
    ];
    saveLocalAccountRecords(next);
    await saveToServerCatalogStore("account_data", updated).catch(() => {});

    if (canAttemptFirestoreWrite() && isVerifiedUser() && auth.currentUser) {
      try {
        await setDoc(doc(db, "account_data", docId), updated);
      } catch (error) {
        if (isQuotaExceededError(error)) markWriteQuotaExhausted();
      }
    }
    return updated;
  },

  async delete(id) {
    const next = getLocalAccountRecords().filter((r) => r.id !== id);
    saveLocalAccountRecords(next);
    await deleteFromServerCatalogStore("account_data", id).catch(() => {});
    if (canAttemptFirestoreWrite() && isVerifiedUser() && auth.currentUser) {
      const docId = sanitizeId(auth.currentUser.uid, "acc");
      try {
        await deleteDoc(doc(db, "account_data", docId));
      } catch (error) {
        if (isQuotaExceededError(error)) markWriteQuotaExhausted();
      }
    }
    return { id, deleted: true };
  },
};

// ─── Generic Local + Seed Entity Factory (Users, Authors, Categories, etc.) ───
function createLocalBackedEntity(storeName, initialSeed = []) {
  const storageKey = `${LOCAL_ENTITIES_PREFIX}${storeName}`;

  function readAll() {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) return JSON.parse(raw);
    } catch {}
    return Array.isArray(initialSeed) ? [...initialSeed] : [];
  }

  function writeAll(list) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(list));
    } catch {}
  }

  return {
    async list(sort = "-created_date", limit = 1000) {
      return sortRecords(readAll(), sort, limit);
    },
    async filter(queryObj = {}, sort = "-created_date", limit = 1000) {
      return sortRecords(filterRecords(readAll(), queryObj), sort, limit);
    },
    async get(id) {
      return readAll().find((x) => x.id === id) || null;
    },
    async create(payload) {
      const now = new Date().toISOString();
      const item = {
        ...payload,
        id: sanitizeId(payload?.id, storeName.toLowerCase()),
        created_date: payload?.created_date || now,
        updated_date: now,
      };
      const all = readAll().filter((x) => x.id !== item.id);
      all.unshift(item);
      writeAll(all);
      return item;
    },
    async update(id, payload) {
      const all = readAll();
      const idx = all.findIndex((x) => x.id === id);
      const now = new Date().toISOString();
      const updated = {
        ...(idx >= 0 ? all[idx] : { id }),
        ...payload,
        id,
        updated_date: now,
      };
      if (idx >= 0) all[idx] = updated;
      else all.unshift(updated);
      writeAll(all);
      return updated;
    },
    async delete(id) {
      writeAll(readAll().filter((x) => x.id !== id));
      return { id, deleted: true };
    },
  };
}

// ─── User / Auth Management ───────────────────────────────────────────────────
const DEFAULT_OWNER_USER = {
  id: "owner_mstqymm4",
  uid: "owner_mstqymm4",
  email: OWNER_EMAIL,
  full_name: "محمد هارون نور",
  role: "admin",
  notifications_enabled: true,
  preferred_language: "العربية",
  avatar_url: "",
  created_date: "2026-07-01T00:00:00.000Z",
  updated_date: new Date().toISOString(),
};

const UserEntity = createLocalBackedEntity("User", [DEFAULT_OWNER_USER]);

function isEmailMarkedVerified(emailAddr) {
  const norm = String(emailAddr || "").trim().toLowerCase();
  if (!norm || norm === "guest@local") return false;
  if (auth.currentUser?.emailVerified && String(auth.currentUser.email || "").trim().toLowerCase() === norm) {
    return true;
  }
  try {
    const flag = localStorage.getItem(`email_verified_${norm}`);
    return flag === "true" || flag === "1";
  } catch {
    return false;
  }
}

function readCurrentUserProfile() {
  try {
    if (typeof localStorage !== "undefined" && localStorage.getItem("dau_logged_out") === "true" && !auth.currentUser) {
      return null;
    }
  } catch {}

  const savedName = (() => {
    try {
      return (
        localStorage.getItem("dau_user_full_name") ||
        localStorage.getItem("dau_full_name") ||
        ""
      );
    } catch {
      return "";
    }
  })();

  const savedEmail = (() => {
    try {
      const em = (localStorage.getItem("dau_account_email") || "").trim().toLowerCase();
      return em && em !== "guest@local" ? em : "";
    } catch {
      return "";
    }
  })();

  const fbEmail =
    auth.currentUser?.email
      ? String(auth.currentUser.email).trim().toLowerCase()
      : "";

  try {
    const raw = localStorage.getItem(USER_PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const normEmail = String(parsed?.email || savedEmail || fbEmail || "").trim().toLowerCase();
      const verified = isEmailMarkedVerified(normEmail) || parsed?.verified === true;
      const resolvedEmail = normEmail && normEmail !== "guest@local" ? normEmail : (savedEmail || fbEmail || "");
      const resolvedAvatar =
        parsed?.avatar_url ||
        (resolvedEmail ? localStorage.getItem(`dau_avatar_${resolvedEmail}`) : "") ||
        localStorage.getItem("dau_avatar_local") ||
        "";
      return {
        ...DEFAULT_OWNER_USER,
        ...parsed,
        id: parsed?.id || (auth.currentUser?.uid ? sanitizeId(auth.currentUser.uid, "usr") : sanitizeId(`usr_${resolvedEmail || "local"}`, "usr")),
        uid: parsed?.uid || (auth.currentUser?.uid ? sanitizeId(auth.currentUser.uid, "usr") : sanitizeId(`usr_${resolvedEmail || "local"}`, "usr")),
        email: resolvedEmail,
        full_name: savedName || parsed?.full_name || auth.currentUser?.displayName || (resolvedEmail ? resolvedEmail.split("@")[0] : DEFAULT_OWNER_USER.full_name),
        avatar_url: resolvedAvatar,
        verified,
        role: isOwnerAddress(resolvedEmail) && verified ? "admin" : "user",
      };
    }
  } catch {}

  const effectiveEmail = savedEmail || fbEmail || "";
  const verified = isEmailMarkedVerified(effectiveEmail);
  const resolvedAvatar =
    (effectiveEmail ? localStorage.getItem(`dau_avatar_${effectiveEmail}`) : "") ||
    localStorage.getItem("dau_avatar_local") ||
    auth.currentUser?.photoURL ||
    "";

  return {
    ...DEFAULT_OWNER_USER,
    id: auth.currentUser?.uid ? sanitizeId(auth.currentUser.uid, "usr") : sanitizeId(`usr_${effectiveEmail || "local"}`, "usr"),
    uid: auth.currentUser?.uid ? sanitizeId(auth.currentUser.uid, "usr") : sanitizeId(`usr_${effectiveEmail || "local"}`, "usr"),
    email: effectiveEmail,
    role: isOwnerAddress(effectiveEmail) && verified ? "admin" : "user",
    verified,
    avatar_url: resolvedAvatar,
    full_name: savedName || auth.currentUser?.displayName || (effectiveEmail ? effectiveEmail.split("@")[0] : DEFAULT_OWNER_USER.full_name),
  };
}

function writeCurrentUserProfile(profile) {
  try {
    if (!profile) {
      localStorage.removeItem(USER_PROFILE_KEY);
      localStorage.removeItem("dau_full_name");
      localStorage.removeItem("dau_account_email");
      return;
    }
    localStorage.setItem(USER_PROFILE_KEY, JSON.stringify(profile));
    if (profile?.full_name) {
      localStorage.setItem("dau_full_name", profile.full_name);
      localStorage.setItem("dau_user_full_name", profile.full_name);
    }
    if (profile?.email && profile.email !== "guest@local") {
      localStorage.setItem("dau_account_email", profile.email);
    }
  } catch {}
}

// Keep user profile synced when Firebase Auth state changes
onAuthStateChanged(auth, async (fbUser) => {
  if (!fbUser) {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("dau-email-change"));
      window.dispatchEvent(new Event("dau-email-verified"));
    }
    return;
  }
  const normFbEmail = String(fbUser.email || "").trim().toLowerCase();
  try {
    localStorage.removeItem("dau_logged_out");
    if (normFbEmail) {
      localStorage.setItem("dau_account_email", normFbEmail);
      if (fbUser.emailVerified) {
        localStorage.setItem(`email_verified_${normFbEmail}`, "1");
      }
    }
  } catch {}
  const current = readCurrentUserProfile() || {};
  const isOwner =
    !!fbUser.emailVerified && isOwnerAddress(fbUser.email);
  const now = new Date().toISOString();
  const syncedProfile = {
    id: sanitizeId(fbUser.uid, "usr"),
    uid: sanitizeId(fbUser.uid, "usr"),
    email: truncStr(normFbEmail || current.email || "", 256),
    full_name: truncStr(
      current.full_name || fbUser.displayName || "مستخدم DAR AL TAWHID",
      200
    ),
    role: isOwner ? "admin" : current.role || "user",
    verified: Boolean(fbUser.emailVerified || current.verified),
    notifications_enabled: current.notifications_enabled ?? true,
    preferred_language: truncStr(current.preferred_language || "العربية", 64),
    avatar_url: truncStr(current.avatar_url || fbUser.photoURL || "", 500000),
    created_date: truncStr(current.created_date || now, 64),
    updated_date: now,
  };
  writeCurrentUserProfile(syncedProfile);
  await UserEntity.update(syncedProfile.id, syncedProfile).catch(() => {});

  if (navigator.onLine && fbUser.emailVerified) {
    if (canAttemptFirestoreRead() && canAttemptFirestoreWrite()) {
      try {
        const userRef = doc(db, "users", syncedProfile.id);
        const snap = await getDoc(userRef);
        const serverUser = snap.exists() ? snap.data() : null;
        const needsWrite =
          !serverUser ||
          serverUser.email !== syncedProfile.email ||
          serverUser.full_name !== syncedProfile.full_name ||
          (isOwner && serverUser.role !== "admin");
        if (needsWrite) {
          const toSave = serverUser
            ? {
                ...syncedProfile,
                id: serverUser.id || syncedProfile.id,
                uid: serverUser.uid || syncedProfile.uid,
                email: serverUser.email || syncedProfile.email,
                role: isOwner ? "admin" : serverUser.role || syncedProfile.role,
                created_date: serverUser.created_date || syncedProfile.created_date,
              }
            : syncedProfile;
          await setDoc(userRef, toSave);
        }
      } catch (err) {
        if (isReadQuotaExceededError(err)) markReadQuotaExhausted();
        else if (isWriteQuotaExceededError(err)) markWriteQuotaExhausted();
      }
    }
    if (isOwner) {
      Promise.allSettled([
        BookEntity.list(),
        VideoEntity.list(),
        VideoChannelEntity.list(),
        SocialChannelEntity.list(),
        AppSettingsEntity.list(),
      ]).catch(() => {});
    }
  }
});

// ─── File Upload Helper (Compressed Image DataURL & IndexedDB PDF Storage) ────
async function compressImageToDataUrl(file, maxDim = 1200, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("فشل قراءة الملف"));
    reader.onload = () => {
      const dataUrl = reader.result;
      if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
        resolve(String(dataUrl));
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(String(dataUrl));
      img.onload = () => {
        let { width, height } = img;
        if (width <= maxDim && height <= maxDim && String(dataUrl).length <= 350000) {
          resolve(String(dataUrl));
          return;
        }
        if (width > height && width > maxDim) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else if (height > maxDim) {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        const outType = file.type === "image/png" ? "image/png" : "image/jpeg";
        const compressed = canvas.toDataURL(outType, quality);
        resolve(compressed.length < String(dataUrl).length ? compressed : String(dataUrl));
      };
      img.src = String(dataUrl);
    };
    reader.readAsDataURL(file);
  });
}

function uint8ToBase64(bytes) {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function base64ToUint8(b64) {
  const binary = atob(b64);
  const len = binary.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

const FIRESTORE_PDF_PREFIX = "firestore://book_files/";
const PDF_CHUNK_RAW_BYTES = 420 * 1024; // ~560KB base64 per Firestore document (<1MB limit)

export async function fetchFirestorePdfBuffer(pdfUrl, onProgress, metadata = {}) {
  if (!pdfUrl || !String(pdfUrl).startsWith(FIRESTORE_PDF_PREFIX)) {
    throw new Error("Invalid cloud PDF reference");
  }

  const fileId = sanitizeId(String(pdfUrl).slice(FIRESTORE_PDF_PREFIX.length), "pdf");

  // Helper to check if a cached PDF buffer is an old 1-page repair that needs re-repairing
  const needsMultiPageReRepair = (buf) => {
    try {
      const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
      const tail = new TextDecoder("latin1").decode(u8.subarray(Math.max(0, u8.length - 4096)));
      return tail.includes("%DAR_REPAIR_START%") && /\/Count\s+1\s*>>/.test(tail);
    } catch {
      return false;
    }
  };

  // 1. Check local IndexedDB cache first (by exact url, bookId, or normalized title)
  try {
    const matched = await offlineDB.findCachedPdfForBook({
      url: pdfUrl,
      bookId: metadata?.bookId,
      title: metadata?.title,
    });
    if (matched?.buffer && matched.buffer.byteLength > 0) {
      const forceReRepair = needsMultiPageReRepair(matched.buffer);
      const repairedCached = await repairTruncatedPdfBuffer(matched.buffer, { force: forceReRepair });
      if (forceReRepair || repairedCached.byteLength !== matched.buffer.byteLength) {
        await offlineDB.cachePdf(pdfUrl, repairedCached, metadata?.bookId || pdfUrl, matched.title || metadata?.title || "book.pdf").catch(() => {});
      }
      // If cached buffer is a real multi-page PDF (or > 1 page), return it immediately
      if (!needsMultiPageReRepair(repairedCached)) {
        return repairedCached;
      }
    }
  } catch {}

  // 2. Check Express server disk storage (/api/book-pdf/:fileId) across all candidate backend URLs
  // Works 100% free on all days for all books with ZERO Firestore quota usage!
  try {
    const cleanTitle = String(metadata?.title || "")
      .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
      .replace(/\.pdf$/i, "")
      .trim();
    const querySuffix = cleanTitle ? `?title=${encodeURIComponent(cleanTitle)}` : "";
    const candidateUrls = getApiCandidateUrls(`/api/book-pdf/${encodeURIComponent(fileId)}${querySuffix}`);
    for (const diskUrl of candidateUrls) {
      try {
        const diskRes = await fetch(diskUrl);
        if (diskRes.ok) {
          const ct = (diskRes.headers.get("content-type") || "").toLowerCase();
          if (ct.includes("text/html")) continue;
          const diskBuf = await diskRes.arrayBuffer();
          if (diskBuf && diskBuf.byteLength > 100) {
            const repairedDisk = await repairTruncatedPdfBuffer(diskBuf);
            await offlineDB.cachePdf(pdfUrl, repairedDisk, metadata?.bookId || pdfUrl, metadata?.title || "book.pdf").catch(() => {});
            onProgress?.({ received: repairedDisk.byteLength, total: repairedDisk.byteLength, percent: 100 });
            return repairedDisk;
          }
        }
      } catch {}
    }
  } catch {}

  let snap;
  try {
    if (!canAttemptFirestoreRead()) {
      throw new Error("resource-exhausted: local read quota cooldown");
    }
    const q = query(collection(db, "book_files"), where("file_id", "==", fileId));
    snap = await getDocs(q);
  } catch (err) {
    if (isQuotaExceededError(err)) {
      markReadQuotaExhausted();
    }
    // Check if we had a cached buffer in IndexedDB before throwing
    try {
      const fallbackCached = await offlineDB.findCachedPdfForBook({
        url: pdfUrl,
        bookId: metadata?.bookId,
        title: metadata?.title,
      });
      if (fallbackCached?.buffer && fallbackCached.buffer.byteLength > 0) {
        return await repairTruncatedPdfBuffer(fallbackCached.buffer, { force: true });
      }
    } catch {}
    if (isQuotaExceededError(err)) {
      throw new Error("تعذر العثور على ملف PDF محلياً. يرجى إعادة رفع ملف PDF للكتاب من لوحة المطور ليتم حفظه على الخادم المحلي مجاناً.");
    }
    throw err;
  }

  const chunkMap = new Map();
  let expectedTotal = 0;
  let expectedSize = 0;
  let fileName = metadata?.title || "book.pdf";

  if (snap && !snap.empty) {
    snap.forEach((d) => {
      const data = d.data();
      if (data && typeof data.chunk_index === "number" && typeof data.chunk_data === "string") {
        chunkMap.set(data.chunk_index, data);
        if (data.total_chunks) expectedTotal = data.total_chunks;
        if (data.size_bytes) expectedSize = data.size_bytes;
        if (data.file_name) fileName = data.file_name;
      }
    });
  }

  if (chunkMap.size === 0) {
    throw new Error("لم يتم العثور على ملف الكتاب في التخزين السحابي. يرجى إعادة رفع ملف PDF من لوحة الإدارة.");
  }

  const sortedIndices = Array.from(chunkMap.keys()).sort((a, b) => a - b);
  const decodedParts = [];
  let totalBytes = 0;
  for (let i = 0; i < sortedIndices.length; i++) {
    const idx = sortedIndices[i];
    const chunkDoc = chunkMap.get(idx);
    const part = base64ToUint8(chunkDoc.chunk_data);
    decodedParts.push(part);
    totalBytes += part.byteLength;
    onProgress?.({
      received: totalBytes,
      total: expectedSize || totalBytes,
      percent: Math.round(((i + 1) / (expectedTotal || sortedIndices.length)) * 100),
    });
  }

  let merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const part of decodedParts) {
    merged.set(part, offset);
    offset += part.byteLength;
  }

  // Always validate & reconstruct trailer if chunks were partially uploaded or missing trailing xref/%%EOF
  const isPartial = expectedTotal > 0 && chunkMap.size < expectedTotal;
  const finalBuffer = await repairTruncatedPdfBuffer(merged, { force: isPartial });

  await offlineDB.cachePdf(pdfUrl, finalBuffer, metadata?.bookId || pdfUrl, fileName).catch(() => {});
  return finalBuffer;
}

async function decompressFlateBytes(compressedUint8) {
  if (typeof DecompressionStream === "undefined") return null;
  for (const format of ["deflate", "deflate-raw"]) {
    try {
      const ds = new DecompressionStream(format);
      const writer = ds.writable.getWriter();
      writer.write(compressedUint8).catch(() => {});
      writer.close().catch(() => {});
      const reader = ds.readable.getReader();
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          total += value.byteLength;
        }
      }
      if (total > 0) {
        const out = new Uint8Array(total);
        let pos = 0;
        for (const c of chunks) {
          out.set(c, pos);
          pos += c.byteLength;
        }
        return out;
      }
    } catch {}
  }
  return null;
}

function unfilterPngPredictor(rawBytes, columns) {
  if (!rawBytes || !columns || columns <= 0) return rawBytes;
  const rowWidth = columns + 1;
  const numRows = Math.floor(rawBytes.length / rowWidth);
  if (numRows <= 0) return rawBytes;
  const out = new Uint8Array(numRows * columns);
  for (let r = 0; r < numRows; r++) {
    const filterType = rawBytes[r * rowWidth];
    const rowInOffset = r * rowWidth + 1;
    const rowOutOffset = r * columns;
    const prevRowOutOffset = (r - 1) * columns;
    for (let c = 0; c < columns; c++) {
      const raw = rawBytes[rowInOffset + c];
      const left = c > 0 ? out[rowOutOffset + c - 1] : 0;
      const up = r > 0 ? out[prevRowOutOffset + c] : 0;
      const upLeft = r > 0 && c > 0 ? out[prevRowOutOffset + c - 1] : 0;
      let val = raw;
      if (filterType === 1) {
        val = (raw + left) & 0xff;
      } else if (filterType === 2) {
        val = (raw + up) & 0xff;
      } else if (filterType === 3) {
        val = (raw + Math.floor((left + up) / 2)) & 0xff;
      } else if (filterType === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        const pr = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
        val = (raw + pr) & 0xff;
      }
      out[rowOutOffset + c] = val;
    }
  }
  return out;
}

export async function repairTruncatedPdfBuffer(input, options = {}) {
  const isArrayBuffer = input instanceof ArrayBuffer;
  const uint8 = isArrayBuffer
    ? new Uint8Array(input)
    : input instanceof Uint8Array
    ? input
    : new Uint8Array(input?.buffer || new ArrayBuffer(0));
  if (uint8.length < 32) return isArrayBuffer ? uint8.buffer : uint8;

  try {
    const decoder = new TextDecoder("latin1");
    const encoder = new TextEncoder();

    const headStr = decoder.decode(uint8.subarray(0, Math.min(2048, uint8.length)));
    if (!headStr.includes("%PDF-")) {
      return isArrayBuffer ? uint8.buffer : uint8;
    }

    const tailStr = decoder.decode(uint8.subarray(Math.max(0, uint8.length - 4096)));
    const isOldSinglePageRepair =
      tailStr.includes("%DAR_REPAIR_START%") && /\/Count\s+1\s*>>/.test(tailStr);
    const hasValidEof =
      tailStr.includes("%%EOF") &&
      tailStr.includes("startxref") &&
      !tailStr.includes("DAR_REPAIRED_EOF");
    if (hasValidEof && !options.force && !isOldSinglePageRepair) {
      return isArrayBuffer ? uint8.buffer : uint8;
    }

    let fullText = decoder.decode(uint8);
    // Strip any older repair suffix if re-repairing
    const prevRepairMarker = fullText.indexOf("%DAR_REPAIR_START%");
    if (prevRepairMarker > 0) {
      fullText = fullText.slice(0, prevRepairMarker);
    }

    const lastEndObj = fullText.lastIndexOf("endobj");
    const cleanByteLen = lastEndObj >= 0 ? lastEndObj + 6 : fullText.length;

    // Clone prefix bytes so we can neutralize /Linearized and /XRef without shifting byte offsets
    const prefixBytes = uint8.slice(0, cleanByteLen);
    let cleanText = fullText.slice(0, cleanByteLen);

    // Neutralize /Linearized -> /Linearize_ and /XRef -> /XRe_ so PDF.js uses our reconstructed multi-page xref
    const linRegex = /\/Linearized\b/g;
    let lm;
    while ((lm = linRegex.exec(cleanText)) !== null) {
      prefixBytes[lm.index + 10] = 0x5f; // '_'
    }
    const xrefStreamRegex = /\/Type\s*\/XRef\b/g;
    while ((lm = xrefStreamRegex.exec(cleanText)) !== null) {
      const xIdx = cleanText.indexOf("/XRef", lm.index);
      if (xIdx >= 0) {
        prefixBytes[xIdx + 4] = 0x5f; // '/XRe_'
      }
    }
    cleanText = decoder.decode(prefixBytes);

    // Collect all complete indirect objects
    const objRegex = /(?:^|\r|\n)(\d+)\s+(\d+)\s+obj\b/g;
    const objOffsets = new Map();
    const objStarts = [];
    let m;
    while ((m = objRegex.exec(cleanText)) !== null) {
      const id = Number(m[1]);
      const pos = m.index + (m[0].startsWith("\r") || m[0].startsWith("\n") ? 1 : 0);
      objOffsets.set(id, pos);
      objStarts.push({ id, pos });
    }

    const pageIds = [];
    const pageIdSet = new Set();
    const referencedObjIds = new Set();
    const imageObjs = [];
    const objStmEntries = [];
    const candidateContentStreams = [];
    const fontObjIds = [];
    let maxObjId = 1;

    const recordReferencesFromPageDict = (dictStr) => {
      const refRe = /(\d+)\s+0\s+R\b/g;
      let rm;
      while ((rm = refRe.exec(dictStr)) !== null) {
        referencedObjIds.add(Number(rm[1]));
      }
    };

    for (let i = 0; i < objStarts.length; i++) {
      const { id, pos } = objStarts[i];
      if (id > maxObjId) maxObjId = id;
      const nextPos = i + 1 < objStarts.length ? objStarts[i + 1].pos : cleanByteLen;
      const objSlice = cleanText.slice(pos, Math.min(nextPos, pos + 131072));
      const streamIdx = objSlice.indexOf("stream");
      const dictText = streamIdx > 0 ? objSlice.slice(0, streamIdx) : objSlice;

      if (/\/Type\s*\/Font\b/i.test(dictText)) {
        fontObjIds.push(id);
      }

      if (/\/Type\s*\/Page\b(?![a-zA-Z])/i.test(dictText)) {
        if (!pageIdSet.has(id)) {
          pageIdSet.add(id);
          pageIds.push(id);
          recordReferencesFromPageDict(dictText);
        }
      } else if (/\/Type\s*\/ObjStm\b/i.test(dictText) && streamIdx > 0) {
        const firstMatch = dictText.match(/\/First\s+(\d+)/);
        if (firstMatch) {
          const firstOffset = Number(firstMatch[1]);
          const predMatch = dictText.match(/\/Predictor\s+(\d+)/);
          const colMatch = dictText.match(/\/Columns\s+(\d+)/);
          let dataStart = pos + streamIdx + 6;
          if (prefixBytes[dataStart] === 0x0d && prefixBytes[dataStart + 1] === 0x0a) dataStart += 2;
          else if (prefixBytes[dataStart] === 0x0a || prefixBytes[dataStart] === 0x0d) dataStart += 1;
          const endStreamIdx = objSlice.indexOf("endstream", streamIdx + 6);
          if (endStreamIdx > 0) {
            let dataEnd = pos + endStreamIdx;
            while (
              dataEnd > dataStart &&
              (prefixBytes[dataEnd - 1] === 0x0a || prefixBytes[dataEnd - 1] === 0x0d)
            ) {
              dataEnd--;
            }
            objStmEntries.push({
              id,
              firstOffset,
              predictor: predMatch ? Number(predMatch[1]) : 1,
              columns: colMatch ? Number(colMatch[1]) : 0,
              isFlate: /\/FlateDecode\b/i.test(dictText),
              bytes: prefixBytes.subarray(dataStart, dataEnd),
            });
          }
        }
      } else if (/\/Subtype\s*\/Image\b/i.test(dictText)) {
        const wMatch = dictText.match(/\/Width\s+(\d+)/);
        const hMatch = dictText.match(/\/Height\s+(\d+)/);
        const w = wMatch ? Number(wMatch[1]) : 595;
        const h = hMatch ? Number(hMatch[1]) : 842;
        if (w >= 200 && h >= 250) {
          imageObjs.push({ id, width: w, height: h });
        }
      } else if (
        streamIdx > 0 &&
        !/\/Type\s*\/(XRef|XRe_|ObjStm|Metadata|FontDescriptor)\b/i.test(dictText) &&
        !/\/Subtype\s*\/(Image|Form|Type1C|CIDFontType0C|OpenType|XML)\b/i.test(dictText) &&
        !/\/(Length1|Length2|Length3|N\s+\d+|First\s+\d+)\b/i.test(dictText)
      ) {
        let dataStart = pos + streamIdx + 6;
        if (prefixBytes[dataStart] === 0x0d && prefixBytes[dataStart + 1] === 0x0a) dataStart += 2;
        else if (prefixBytes[dataStart] === 0x0a || prefixBytes[dataStart] === 0x0d) dataStart += 1;
        const endStreamIdx = objSlice.indexOf("endstream", streamIdx + 6);
        if (endStreamIdx > 0) {
          let dataEnd = pos + endStreamIdx;
          while (
            dataEnd > dataStart &&
            (prefixBytes[dataEnd - 1] === 0x0a || prefixBytes[dataEnd - 1] === 0x0d)
          ) {
            dataEnd--;
          }
          candidateContentStreams.push({
            id,
            isFlate: /\/FlateDecode\b/i.test(dictText),
            bytes: prefixBytes.subarray(dataStart, dataEnd),
          });
        }
      }
    }

    // Unpack compressed Object Streams (/Type /ObjStm) so compressed /Type /Page objects become accessible
    let extraObjsStr = "\n%DAR_REPAIR_START%\n";
    if (objStmEntries.length > 0) {
      for (const stm of objStmEntries) {
        let rawBytes = stm.isFlate ? await decompressFlateBytes(stm.bytes) : stm.bytes;
        if (rawBytes && stm.predictor >= 10 && stm.columns > 0) {
          rawBytes = unfilterPngPredictor(rawBytes, stm.columns);
        }
        if (!rawBytes || rawBytes.length <= stm.firstOffset) continue;
        const stmText = decoder.decode(rawBytes);
        const headerPart = stmText.slice(0, stm.firstOffset).trim();
        const bodyPart = stmText.slice(stm.firstOffset);
        const tokens = headerPart.split(/\s+/).map(Number);
        const pairs = [];
        for (let k = 0; k + 1 < tokens.length; k += 2) {
          if (Number.isFinite(tokens[k]) && Number.isFinite(tokens[k + 1])) {
            pairs.push({ objId: tokens[k], relOffset: tokens[k + 1] });
          }
        }
        for (let k = 0; k < pairs.length; k++) {
          const { objId, relOffset } = pairs[k];
          const nextRel = k + 1 < pairs.length ? pairs[k + 1].relOffset : bodyPart.length;
          if (relOffset < 0 || relOffset >= bodyPart.length) continue;
          const objContent = bodyPart.slice(relOffset, nextRel).trim();
          if (!objContent) continue;
          if (objId > maxObjId) maxObjId = objId;

          const thisObjOffset = cleanByteLen + extraObjsStr.length;
          const unwrappedObj = `${objId} 0 obj\n${objContent}\nendobj\n`;
          extraObjsStr += unwrappedObj;
          objOffsets.set(objId, thisObjOffset);

          if (/\/Type\s*\/Font\b/i.test(objContent)) {
            fontObjIds.push(objId);
          }

          if (/\/Type\s*\/Page\b(?![a-zA-Z])/i.test(objContent) && !pageIdSet.has(objId)) {
            pageIdSet.add(objId);
            pageIds.push(objId);
            recordReferencesFromPageDict(objContent);
          }
        }
      }
    }

    // CRITICAL FIX: In linearized scanned PDFs, Page 1 has an explicit /Type /Page in the header
    // (pageIds.length === 1), while Pages 2..N had their /Type /Page dicts at the truncated end of the file!
    // Synthesize a valid /Type /Page for EVERY page-sized /Subtype /Image that is not yet referenced by an existing page!
    if (imageObjs.length > pageIds.length) {
      for (const img of imageObjs) {
        if (referencedObjIds.has(img.id)) continue;
        // Skip the very first image if pageIdsalready has Page 1 and img is the first image
        if (pageIds.length === 1 && img === imageObjs[0] && imageObjs.length > 1) {
          referencedObjIds.add(img.id);
          continue;
        }
        const contentObjId = ++maxObjId;
        const pageObjId = ++maxObjId;
        const pageW = 595;
        const pageH = Math.round((img.height / Math.max(1, img.width)) * 595) || 842;
        const streamCmd = `q ${pageW} 0 0 ${pageH} 0 0 cm /Im${img.id} Do Q`;

        const contentOffset = cleanByteLen + extraObjsStr.length;
        const contentObj = `${contentObjId} 0 obj\n<< /Length ${streamCmd.length} >>\nstream\n${streamCmd}\nendstream\nendobj\n`;
        extraObjsStr += contentObj;
        objOffsets.set(contentObjId, contentOffset);

        const pageOffset = cleanByteLen + extraObjsStr.length;
        const pageObj = `${pageObjId} 0 obj\n<< /Type /Page /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im${img.id} ${img.id} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`;
        extraObjsStr += pageObj;
        objOffsets.set(pageObjId, pageOffset);
        pageIds.push(pageObjId);
      }
    }

    // CRITICAL FIX: For text/vector linearized PDFs where /Type /Page dictionaries for Pages 2..N were at the end,
    // recover unreferenced page content streams that contain PDF text/drawing operators (BT ... ET / Do / Tj / TJ)
    if (pageIds.length <= 1 && candidateContentStreams.length > 1) {
      const fontMapEntries = fontObjIds.map((fid, idx) => `/F${idx + 1} ${fid} 0 R /F${fid} ${fid} 0 R`).join(" ");
      const xobjEntries = imageObjs.map((im) => `/Im${im.id} ${im.id} 0 R /X${im.id} ${im.id} 0 R`).join(" ");
      for (const cStm of candidateContentStreams) {
        if (referencedObjIds.has(cStm.id)) continue;
        const raw = cStm.isFlate ? await decompressFlateBytes(cStm.bytes) : cStm.bytes;
        if (!raw || raw.length < 32) continue;
        const sample = decoder.decode(raw.subarray(0, Math.min(2048, raw.length)));
        const looksLikePageContent =
          (/\bBT\b/.test(sample) && /\b(ET|Tf|Tj|TJ|Td|TD|Tm)\b/.test(sample)) ||
          (/\bq\b/.test(sample) && /\b(cm|Do|re|rg|RG)\b/.test(sample));
        if (!looksLikePageContent) continue;

        const pageObjId = ++maxObjId;
        const pageOffset = cleanByteLen + extraObjsStr.length;
        const pageObj = `${pageObjId} 0 obj\n<< /Type /Page /MediaBox [0 0 595 842] /Resources << /Font << ${fontMapEntries} >> /XObject << ${xobjEntries} >> >> /Contents ${cStm.id} 0 R >>\nendobj\n`;
        extraObjsStr += pageObj;
        objOffsets.set(pageObjId, pageOffset);
        pageIds.push(pageObjId);
        referencedObjIds.add(cStm.id);
      }
    }

    // If still 0 pages exist, synthesize 1 valid fallback page so PDF.js never throws InvalidPDFException
    if (pageIds.length === 0) {
      const pageObjId = ++maxObjId;
      const pageOffset = cleanByteLen + extraObjsStr.length;
      const pageObj = `${pageObjId} 0 obj\n<< /Type /Page /MediaBox [0 0 595 842] /Resources << >> >>\nendobj\n`;
      extraObjsStr += pageObj;
      objOffsets.set(pageObjId, pageOffset);
      pageIds.push(pageObjId);
    }

    const pagesObjId = ++maxObjId;
    const catalogObjId = ++maxObjId;
    const kidsRefs = pageIds.map((pid) => `${pid} 0 R`).join(" ");

    const pagesObjOffset = cleanByteLen + extraObjsStr.length;
    const pagesObjStr = `${pagesObjId} 0 obj\n<< /Type /Pages /Kids [ ${kidsRefs} ] /Count ${pageIds.length} >>\nendobj\n`;
    extraObjsStr += pagesObjStr;
    objOffsets.set(pagesObjId, pagesObjOffset);

    const catalogObjOffset = cleanByteLen + extraObjsStr.length;
    const catalogObjStr = `${catalogObjId} 0 obj\n<< /Type /Catalog /Pages ${pagesObjId} 0 R >>\nendobj\n`;
    extraObjsStr += catalogObjStr;
    objOffsets.set(catalogObjId, catalogObjOffset);

    const totalSize = catalogObjId + 1;
    const xrefOffset = cleanByteLen + extraObjsStr.length;
    let xrefStr = `xref\n0 ${totalSize}\n0000000000 65535 f \n`;
    for (let id = 1; id < totalSize; id++) {
      const off = objOffsets.get(id);
      if (off !== undefined) {
        xrefStr += `${String(off).padStart(10, "0")} 00000 n \n`;
      } else {
        xrefStr += `0000000000 65535 f \n`;
      }
    }
    const trailerStr = `trailer\n<< /Size ${totalSize} /Root ${catalogObjId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n%DAR_REPAIRED_EOF%\n`;
    const suffixBytes = encoder.encode(extraObjsStr + xrefStr + trailerStr);

    const out = new Uint8Array(cleanByteLen + suffixBytes.length);
    out.set(prefixBytes, 0);
    out.set(suffixBytes, cleanByteLen);
    return isArrayBuffer ? out.buffer : out;
  } catch {
    return isArrayBuffer ? uint8.buffer : uint8;
  }
}

export async function deleteFirestorePdfChunks(pdfUrl) {
  if (!pdfUrl || !String(pdfUrl).startsWith(FIRESTORE_PDF_PREFIX)) return;
  const fileId = sanitizeId(String(pdfUrl).slice(FIRESTORE_PDF_PREFIX.length), "pdf");
  // Delete from server disk storage (/api/book-pdf/:fileId)
  for (const url of getApiCandidateUrls(`/api/book-pdf/${encodeURIComponent(fileId)}`)) {
    fetch(url, { method: "DELETE" }).catch(() => {});
  }
  if (!canAttemptFirestoreRead() || !canAttemptFirestoreWrite()) return;
  try {
    const q = query(collection(db, "book_files"), where("file_id", "==", fileId));
    const snap = await getDocs(q);
    await Promise.allSettled(snap.docs.map((d) => deleteDoc(doc(db, "book_files", d.id))));
  } catch (err) {
    if (isReadQuotaExceededError(err)) markReadQuotaExhausted();
    else if (isWriteQuotaExceededError(err)) markWriteQuotaExhausted();
  }
}

async function handleLocalOrCloudUpload({ file, onProgress }) {
  if (!file) throw new Error("لم يتم اختيار ملف");

  // PDF files: store directly on the persistent Express server disk (/api/upload-pdf)
  // AND in local IndexedDB so all books are 100% free to read on all days with ZERO Firestore quota limit!
  if (file.type === "application/pdf" || file.name?.toLowerCase().endsWith(".pdf")) {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.length === 0) {
      throw new Error("ملف PDF فارغ");
    }
    const totalChunks = Math.ceil(bytes.length / PDF_CHUNK_RAW_BYTES);
    if (totalChunks > 1000) {
      throw new Error("حجم ملف PDF كبير جداً (الحد الأقصى 400 ميجابايت)");
    }

    const fileId = sanitizeId(`pdf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, "pdf");
    const safeFileName = truncStr(file.name || "book.pdf", 300);
    const pdfUrl = `${FIRESTORE_PDF_PREFIX}${fileId}`;

    onProgress?.({ percent: 35, loaded: Math.round(bytes.length * 0.35), total: bytes.length, speedText: "جاري الحفظ..." });

    // 1. Store immediately in local IndexedDB so the book is 100% ready to read right away
    await offlineDB.cachePdf(pdfUrl, buffer, pdfUrl, safeFileName).catch(() => {});

    // 2. Persist complete PDF on the server disk (/api/upload-pdf) synchronously so all devices can read it for free forever
    let uploadedToServer = false;
    for (const uploadUrl of getApiCandidateUrls(`/api/upload-pdf?fileId=${encodeURIComponent(fileId)}`)) {
      try {
        const res = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": "application/pdf" },
          body: buffer,
        });
        if (res.ok) {
          uploadedToServer = true;
          break;
        }
      } catch {}
    }

    // 3. Persist PDF chunks in Firestore book_files so the Google Play Android app and all devices can download and read the book
    if (totalChunks <= 45 && canAttemptFirestoreWrite()) {
      const now = new Date().toISOString();
      const syncLimit = Math.min(totalChunks, 8);
      for (let idx = 0; idx < syncLimit; idx++) {
        if (!canAttemptFirestoreWrite()) break;
        const start = idx * PDF_CHUNK_RAW_BYTES;
        const end = Math.min(bytes.length, start + PDF_CHUNK_RAW_BYTES);
        const chunkBytes = bytes.subarray(start, end);
        const chunkData = uint8ToBase64(chunkBytes);
        const chunkId = sanitizeId(`${fileId}_p${idx}`, "chk");
        try {
          await setDoc(doc(db, "book_files", chunkId), {
            id: chunkId,
            file_id: fileId,
            chunk_index: idx,
            total_chunks: totalChunks,
            file_name: safeFileName,
            mime_type: "application/pdf",
            size_bytes: bytes.length,
            chunk_data: chunkData,
            created_date: now,
          });
          const pct = Math.min(98, 40 + Math.round(((idx + 1) / totalChunks) * 58));
          onProgress?.({ percent: pct, loaded: end, total: bytes.length, speedText: "جاري المزامنة السحابية..." });
        } catch (err) {
          if (isQuotaExceededError(err)) {
            markWriteQuotaExhausted();
          }
          break;
        }
      }
      if (totalChunks > syncLimit && canAttemptFirestoreWrite()) {
        (async () => {
          for (let idx = syncLimit; idx < totalChunks; idx++) {
            if (!canAttemptFirestoreWrite()) break;
            const start = idx * PDF_CHUNK_RAW_BYTES;
            const end = Math.min(bytes.length, start + PDF_CHUNK_RAW_BYTES);
            const chunkBytes = bytes.subarray(start, end);
            const chunkData = uint8ToBase64(chunkBytes);
            const chunkId = sanitizeId(`${fileId}_p${idx}`, "chk");
            try {
              await setDoc(doc(db, "book_files", chunkId), {
                id: chunkId,
                file_id: fileId,
                chunk_index: idx,
                total_chunks: totalChunks,
                file_name: safeFileName,
                mime_type: "application/pdf",
                size_bytes: bytes.length,
                chunk_data: chunkData,
                created_date: now,
              });
            } catch (err) {
              if (isQuotaExceededError(err)) markWriteQuotaExhausted();
              break;
            }
          }
        })().catch(() => {});
      }
    }

    onProgress?.({ percent: 100, loaded: bytes.length, total: bytes.length, speedText: "جاهز ✓" });
    return { file_url: pdfUrl, url: pdfUrl };
  }

  // Image files: compress to compact Data URL so multiple book covers fit inside the 460KB live catalog bundle document
  if (file.type?.startsWith("image/")) {
    let dataUrl = await compressImageToDataUrl(file, 640, 0.76);
    if (dataUrl.length > 55000) {
      dataUrl = await compressImageToDataUrl(file, 480, 0.68);
    }
    if (dataUrl.length > 460000) {
      dataUrl = await compressImageToDataUrl(file, 360, 0.58);
    }
    if (dataUrl.length > 480000) {
      throw new Error("حجم الصورة كبير جداً بعد الضغط — يرجى اختيار صورة أصغر");
    }
    return { file_url: dataUrl, url: dataUrl };
  }

  // Other files (custom fonts, etc.): convert to Data URL and enforce Firestore 500KB field limit
  const dataUrl = await compressImageToDataUrl(file);
  if (dataUrl.length > 460000) {
    throw new Error("حجم الملف كبير جداً للتخزين السحابي (الحد الأقصى ~320 كيلوبايت)، استخدم ملفاً أصغر أو رابطاً مباشراً");
  }
  return { file_url: dataUrl, url: dataUrl };
}

// ─── YouTube Metadata Resolver (Replaces Base44 fetchVideoMeta function) ──────
async function fetchVideoMetaFromUrl(url) {
  if (!url) return {};
  const ytMatch = String(url).match(
    /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  const videoId = ytMatch ? ytMatch[1] : "";
  const defaultThumb = videoId ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg` : "";

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    const res = await fetch(oembedUrl);
    if (res.ok) {
      const json = await res.json();
      return {
        data: {
          title: json.title || "",
          channel_name: json.author_name || "",
          thumbnail: defaultThumb || json.thumbnail_url || "",
          duration: "",
        },
      };
    }
  } catch {}

  return {
    data: {
      title: "",
      channel_name: "",
      thumbnail: defaultThumb,
      duration: "",
    },
  };
}

// ─── Instantiate Entities Map ─────────────────────────────────────────────────
const BookEntity = createPublicCatalogEntity({
  collectionName: "books",
  sanitizeFn: sanitizeBook,
  getCachedAll: offlineDB.getCachedBooks,
  cacheAll: offlineDB.cacheBooks,
  replaceCachedAll: offlineDB.replaceCachedBooks,
  deleteCached: offlineDB.deleteCachedBook,
  seedList: seedBooks || [],
});

const VideoEntity = createPublicCatalogEntity({
  collectionName: "videos",
  sanitizeFn: sanitizeVideo,
  getCachedAll: offlineDB.getCachedVideos,
  cacheAll: offlineDB.cacheVideos,
  replaceCachedAll: offlineDB.replaceCachedVideos,
  deleteCached: offlineDB.deleteCachedVideo,
  seedList: seedVideos || [],
});

const VideoChannelEntity = createPublicCatalogEntity({
  collectionName: "video_channels",
  sanitizeFn: sanitizeVideoChannel,
  getCachedAll: offlineDB.getCachedVideoChannels,
  cacheAll: offlineDB.cacheVideoChannels,
  replaceCachedAll: offlineDB.replaceCachedVideoChannels,
  deleteCached: offlineDB.deleteCachedVideoChannel,
  seedList: seedVideoChannels || [],
});

const SocialChannelEntity = createPublicCatalogEntity({
  collectionName: "social_channels",
  sanitizeFn: sanitizeSocialChannel,
  getCachedAll: offlineDB.getCachedSocialChannels,
  cacheAll: offlineDB.cacheSocialChannels,
  replaceCachedAll: offlineDB.replaceCachedSocialChannels,
  deleteCached: offlineDB.deleteCachedSocialChannel,
  seedList: seedSocialChannels || [],
});

const AppSettingsEntity = createPublicCatalogEntity({
  collectionName: "app_settings",
  sanitizeFn: sanitizeAppSetting,
  getCachedAll: offlineDB.getCachedSettings,
  cacheAll: offlineDB.cacheSettings,
  replaceCachedAll: offlineDB.replaceCachedSettings,
  deleteCached: offlineDB.deleteCachedSetting,
  seedList: dedupedSeedSettings,
});

const entitiesMap = {
  Book: BookEntity,
  Video: VideoEntity,
  VideoChannel: VideoChannelEntity,
  SocialChannel: SocialChannelEntity,
  AppSettings: AppSettingsEntity,
  Favorite: FavoriteEntity,
  AccountData: AccountDataEntity,
  User: UserEntity,
  Author: createLocalBackedEntity("Author", []),
  Category: createLocalBackedEntity("Category", []),
  TranslationLanguage: createLocalBackedEntity("TranslationLanguage", seedTranslationLanguages || []),
  Translation: createLocalBackedEntity("Translation", seedTranslations || []),
  BookTranslation: createLocalBackedEntity("BookTranslation", []),
  TranslationGlossary: createLocalBackedEntity("TranslationGlossary", []),
  ContactMessage: createLocalBackedEntity("ContactMessage", []),
};

const entitiesProxy = new Proxy(entitiesMap, {
  get(target, prop) {
    if (prop in target) return target[prop];
    if (typeof prop === "string") {
      target[prop] = createLocalBackedEntity(prop, []);
      return target[prop];
    }
    return undefined;
  },
});

// ─── Unified Client Exporting the Exact `base44` Interface ───────────────────
export const base44 = {
  entities: entitiesProxy,

  startRealtimeCatalogSync() {
    const unsubs = [
      BookEntity.subscribeRealtime?.(),
      VideoEntity.subscribeRealtime?.(),
      VideoChannelEntity.subscribeRealtime?.(),
      SocialChannelEntity.subscribeRealtime?.(),
      AppSettingsEntity.subscribeRealtime?.(),
    ].filter((fn) => typeof fn === "function");
    return () => {
      unsubs.forEach((fn) => {
        try { fn(); } catch {}
      });
    };
  },

  auth: {
    async me() {
      return readCurrentUserProfile();
    },

    async updateMe(patch = {}) {
      const current = readCurrentUserProfile();
      const updated = {
        ...current,
        ...patch,
        updated_date: new Date().toISOString(),
      };
      writeCurrentUserProfile(updated);
      await UserEntity.update(updated.id, updated).catch(() => {});

      if (canAttemptFirestoreWrite() && isVerifiedUser() && auth.currentUser) {
        const docId = sanitizeId(auth.currentUser.uid, "usr");
        let serverUser = null;
        if (canAttemptFirestoreRead()) {
          try {
            const snap = await getDoc(doc(db, "users", docId));
            if (snap.exists()) serverUser = snap.data();
          } catch (err) {
            if (isQuotaExceededError(err)) markReadQuotaExhausted();
          }
        }
        const isOwnerEmail = isOwnerAddress(
          serverUser?.email || updated.email || auth.currentUser.email || ""
        );
        const sanitizedUser = {
          id: docId,
          uid: serverUser?.uid || docId,
          email: truncStr(serverUser?.email || updated.email || auth.currentUser.email || OWNER_EMAIL, 256),
          full_name: truncStr(updated.full_name || "", 200),
          role: serverUser
            ? isOwnerEmail && updated.role === "admin"
              ? "admin"
              : serverUser.role || "user"
            : updated.role === "admin"
            ? "admin"
            : "user",
          notifications_enabled: Boolean(updated.notifications_enabled ?? true),
          preferred_language: truncStr(updated.preferred_language || "العربية", 64),
          avatar_url: truncStr(updated.avatar_url || "", 500000),
          created_date: truncStr(serverUser?.created_date || updated.created_date || new Date().toISOString(), 64),
          updated_date: new Date().toISOString(),
        };
        try {
          await setDoc(doc(db, "users", docId), sanitizedUser);
        } catch (error) {
          if (isQuotaExceededError(error)) markWriteQuotaExhausted();
        }
      }
      return updated;
    },

    async isAuthenticated() {
      return !!readCurrentUserProfile();
    },

    async logout(redirectUrl) {
      try {
        localStorage.setItem("dau_logged_out", "true");
        localStorage.removeItem(USER_PROFILE_KEY);
        localStorage.removeItem("dau_account_email");
        localStorage.removeItem("dau_full_name");
        localStorage.removeItem("base44_access_token");
        localStorage.removeItem("token");
        Object.keys(localStorage).forEach((k) => {
          if (k.startsWith("email_verified_")) localStorage.removeItem(k);
        });
        await auth.signOut();
      } catch {}
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("dau-email-change"));
        window.dispatchEvent(new Event("dau-email-verified"));
        window.dispatchEvent(new Event("dau-avatar-change"));
      }
      if (redirectUrl && typeof window !== "undefined") {
        window.location.href = redirectUrl;
      }
    },

    async signInWithVerifiedEmail(email, fullName) {
      const normalized = truncStr(String(email || "").trim().toLowerCase(), 256);
      if (!normalized) return null;
      const current = readCurrentUserProfile() || {};
      const isSameEmail = String(current.email || "").trim().toLowerCase() === normalized;
      const now = new Date().toISOString();
      const profileId = isSameEmail && current.id ? current.id : sanitizeId(`otp_${normalized}`, "usr");
      const resolvedFullName = truncStr(
        fullName ||
          (isSameEmail ? current.full_name : "") ||
          localStorage.getItem("dau_full_name") ||
          normalized.split("@")[0] ||
          "مستخدم DAR AL TAWHID",
        200
      );
      try {
        localStorage.removeItem("dau_logged_out");
        localStorage.setItem("dau_account_email", normalized);
        localStorage.setItem("dau_full_name", resolvedFullName);
        localStorage.setItem(`email_verified_${normalized}`, "1");
      } catch {}
      const profile = {
        ...(isSameEmail ? current : {}),
        id: profileId,
        uid: isSameEmail && current.uid ? current.uid : profileId,
        email: normalized,
        full_name: resolvedFullName,
        role: isOwnerAddress(normalized) ? "admin" : isSameEmail && current.role ? current.role : "user",
        notifications_enabled: isSameEmail ? (current.notifications_enabled ?? true) : true,
        preferred_language: truncStr((isSameEmail && current.preferred_language) || "العربية", 64),
        verified: true,
        created_date: truncStr((isSameEmail && current.created_date) || now, 64),
        updated_date: now,
      };
      writeCurrentUserProfile(profile);
      await UserEntity.update(profile.id, profile).catch(() => {});
      saveToServerCatalogStore("users", profile).catch(() => {});
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("dau-email-change"));
        window.dispatchEvent(new Event("dau-email-verified"));
      }
      return profile;
    },

    async signInWithGoogle() {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        const err = new Error("لا يوجد اتصال بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مرة أخرى.");
        err.code = "NETWORK_ERROR";
        throw err;
      }
      localStorage.removeItem("dau_logged_out");
      const basicGoogleProvider = new GoogleAuthProvider();
      basicGoogleProvider.addScope("https://www.googleapis.com/auth/userinfo.email");
      basicGoogleProvider.addScope("https://www.googleapis.com/auth/userinfo.profile");
      basicGoogleProvider.setCustomParameters({ prompt: "select_account" });
      let result;
      try {
        result = await signInWithPopup(auth, basicGoogleProvider);
      } catch (error) {
        const code = error?.code || "";
        if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
          const err = new Error("تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.");
          err.code = "POPUP_CLOSED";
          throw err;
        }
        if (code === "auth/network-request-failed") {
          const err = new Error("تعذر الاتصال بخادم مصادقة Google. يرجى التحقق من الشبكة أو استخدام تسجيل الدخول برمز التحقق (OTP).");
          err.code = "NETWORK_ERROR";
          throw err;
        }
        if (
          code === "auth/unauthorized-domain" ||
          code === "auth/operation-not-supported-in-this-environment" ||
          code === "auth/popup-blocked"
        ) {
          const err = new Error("تعذر فتح نافذة تسجيل الدخول عبر Google في هذا المتصفح. يمكنك استخدام تسجيل الدخول برمز التحقق (OTP).");
          err.code = "WEBVIEW_GOOGLE_BLOCKED";
          throw err;
        }
        const err = new Error("تعذر إتمام تسجيل الدخول عبر Google حالياً.");
        err.code = code || "AUTH_ERROR";
        throw err;
      }
      const fbUser = result?.user;
      if (!fbUser?.email) {
        throw new Error("NO_EMAIL");
      }
      if (fbUser.displayName) {
        try {
          localStorage.setItem("dau_full_name", fbUser.displayName);
        } catch {}
      }
      if (fbUser.photoURL) {
        try {
          const norm = fbUser.email.trim().toLowerCase();
          if (!localStorage.getItem(`dau_avatar_${norm}`)) {
            localStorage.setItem(`dau_avatar_${norm}`, fbUser.photoURL);
            window.dispatchEvent(new Event("dau-avatar-change"));
          }
        } catch {}
      }
      return await this.signInWithVerifiedEmail(fbUser.email, fbUser.displayName);
    },

    async redirectToLogin() {
      try {
        return await this.signInWithGoogle();
      } catch (err) {
        if (typeof window !== "undefined") {
          window.location.href = "/verify-email";
        }
        return null;
      }
    },
  },

  users: {
    async inviteUser(email, role = "user") {
      if (!email) throw new Error("يرجى إدخال البريد الإلكتروني");
      const now = new Date().toISOString();
      const id = sanitizeId(`inv_${email}`, "usr");
      return UserEntity.create({
        id,
        uid: id,
        email: truncStr(email, 256),
        full_name: email.split("@")[0],
        role: role === "admin" ? "admin" : "user",
        notifications_enabled: true,
        preferred_language: "العربية",
        created_date: now,
        updated_date: now,
      });
    },
  },

  integrations: {
    Core: {
      UploadFile: handleLocalOrCloudUpload,
      UploadPublicFile: handleLocalOrCloudUpload,

      async SendEmail({ to, subject, body, html, cc = undefined, bcc = undefined, token = null }) {
        return sendGmailMessage({ to, subject, body, html, cc, bcc, token });
      },

      async InvokeLLM({ prompt, response_json_schema = undefined }) {
        const books = await BookEntity.list("-created_date", 200).catch(() => []);
        const rawPrompt = String(prompt || "");
        const quotedMatch = rawPrompt.match(/["«]([^"»]+)["»]/);
        const q = (quotedMatch ? quotedMatch[1] : rawPrompt).trim().toLowerCase();
        const matched = books.filter(
          (b) =>
            String(b.title || "").toLowerCase().includes(q) ||
            String(b.author || "").toLowerCase().includes(q) ||
            String(b.category || "").toLowerCase().includes(q) ||
            String(b.description || "").toLowerCase().includes(q)
        );
        if (response_json_schema) {
          return {
            matching_ids: matched.map((b) => b.id),
            explanation: matched.length > 0 ? `تم العثور على ${matched.length} كتاب مطابق` : "لم يتم العثور على كتب مطابقة",
          };
        }
        const listToFormat = matched.length > 0 ? matched.slice(0, 5) : books.slice(0, 5);
        if (listToFormat.length === 0) {
          return "لم يتم العثور على كتب مطابقة في المكتبة حالياً.";
        }
        return listToFormat
          .map(
            (b, i) =>
              `${i + 1}. **${b.title}** — المؤلف: ${b.author || "غير محدد"} (${b.category || "عام"})${
                b.description ? `\n   ${b.description}` : ""
              }`
          )
          .join("\n\n");
      },
    },
  },

  functions: {
    async invoke(fnName, payload = {}) {
      if (fnName === "fetchVideoMeta") {
        return fetchVideoMetaFromUrl(payload?.url);
      }

      if (fnName === "sendContactMessage") {
        const now = new Date().toISOString();
        const id = sanitizeId(`msg_${Date.now()}`, "msg");
        const msg = {
          id,
          name: truncStr(payload?.name || "زائر", 200),
          email: truncStr(payload?.email || "visitor@example.com", 256),
          message: truncStr(payload?.message || "", 5000),
          ownerUid: auth.currentUser?.uid || "anonymous",
          created_date: now,
        };
        await entitiesMap.ContactMessage.create(msg);
        if (canAttemptFirestoreWrite() && isVerifiedUser() && auth.currentUser) {
          try {
            await setDoc(doc(db, "contact_messages", id), msg);
          } catch (error) {
            if (!isNetworkLikeError(error)) {
              handleFirestoreError(error, OperationType.CREATE, `contact_messages/${id}`);
            }
          }
        }
        return { data: { ok: true, id } };
      }

      if (fnName === "deleteAccountRequest") {
        const user = readCurrentUserProfile();
        if (user?.email) {
          const accs = await AccountDataEntity.filter({ account_email: user.email });
          for (const a of accs) {
            await AccountDataEntity.delete(a.id);
          }
        }
        return { data: { ok: true } };
      }

      return { data: { ok: true } };
    },
  },
};
