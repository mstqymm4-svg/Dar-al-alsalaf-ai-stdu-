import {
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  sendPasswordResetEmail,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  deleteUser,
} from "firebase/auth";
import {
  firebaseApp as app,
  auth,
  browserPopupRedirectResolver,
  markRedirectSignInPending,
  consumeRedirectSignInPending,
} from "@/lib/firebaseApp";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  limit,
  getDocFromServer,
  getDocsFromServer,
  setLogLevel,
} from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";
import * as offlineDB from "@/lib/offlineDB";
import { sendGmailMessage } from "@/lib/gmailService";
import { apiUrl, getApiCandidateUrls, getAuthHeaders, IS_NATIVE_APP } from "@/lib/apiBase";
import {
  isFirebaseStorageUrl,
  uploadPdfToFirebaseStorage,
  deletePdfFromFirebaseStorage,
  isStorageBucketMissingError,
  isStorageAuthError,
} from "@/lib/firebaseStorage";

import seedBooks from "../../data-export/Books.json";
import seedVideos from "../../data-export/Videos.json";
import seedVideoChannels from "../../data-export/VideoChannels.json";
import seedSocialChannels from "../../data-export/SocialChannels.json";
import seedAppSettings from "../../data-export/AppSettings.json";
const seedAccountData = [];
import seedTranslationLanguages from "../../data-export/TranslationLanguages.json";
import seedTranslations from "../../data-export/Translations.json";

// ─── Firebase Initialization ──────────────────────────────────────────────────
try {
  setLogLevel("silent");
} catch {}

let firestoreDb;
try {
  firestoreDb = initializeFirestore(
    app,
    {
      experimentalAutoDetectLongPolling: true,
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  try {
    firestoreDb = initializeFirestore(
      app,
      { experimentalAutoDetectLongPolling: true },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    firestoreDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}
export const db = firestoreDb;
export { auth };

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
    // Pause Firestore reads briefly (5 minutes) so transient spikes never lock out sync for half an hour
    localStorage.setItem(READ_QUOTA_UNTIL_KEY, String(Date.now() + 5 * 60 * 1000));
  } catch {}
}

export function clearReadQuotaExhausted() {
  try {
    localStorage.removeItem(READ_QUOTA_UNTIL_KEY);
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
    // Pause Firestore writes briefly (2 minutes) so DevPanel saves retry quickly once quota resets
    localStorage.setItem(WRITE_QUOTA_UNTIL_KEY, String(Date.now() + 2 * 60 * 1000));
  } catch {}
}

export function clearWriteQuotaExhausted() {
  try {
    localStorage.removeItem(WRITE_QUOTA_UNTIL_KEY);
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
 * Uses direct Firestore REST API v1 first (~200ms, bypasses SDK long-polling stalls on secondary devices/WebViews)
 * with Firebase JS SDK as fallback.
 */
let _bundleLastRemoteOk = false;
let _bundleRemoteAuthoritative = null;

function getFirestoreAppSettingRestUrl(docId = LIVE_CATALOG_BUNDLE_DOC_ID) {
  const projectId = encodeURIComponent(firebaseConfig.projectId || "");
  const databaseId = encodeURIComponent(firebaseConfig.firestoreDatabaseId || "(default)");
  const apiKey = encodeURIComponent(firebaseConfig.apiKey || "");
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/app_settings/${encodeURIComponent(docId)}?key=${apiKey}`;
}

async function resolveShardedCatalogBundle(parsed, readDocValueFn) {
  if (!parsed || typeof parsed !== "object") return null;
  if (!parsed.sharded || !Array.isArray(parsed.shardKeys) || parsed.shardKeys.length === 0) {
    return parsed.collections ? parsed : null;
  }
  const shardValues = await Promise.all(parsed.shardKeys.map((shardId) => readDocValueFn(shardId)));
  if (shardValues.some((v) => typeof v !== "string" || v.length === 0)) {
    throw new Error("Incomplete sharded catalog bundle");
  }
  const full = JSON.parse(shardValues.join(""));
  return full && typeof full === "object" && full.collections ? full : null;
}

async function fetchFirestoreAppSettingValueViaRest(docId, timeoutMs = 5500) {
  const url = getFirestoreAppSettingRestUrl(docId);
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      method: "GET",
      cache: "no-store",
      signal: controller ? controller.signal : undefined,
    });
    if (timer) clearTimeout(timer);
    if (res.status === 429) {
      markReadQuotaExhausted();
      return { ok: false, quota: true };
    }
    if (res.status === 404) {
      return { ok: false, notFound: true };
    }
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const errStatus = String(json?.error?.status || "").toUpperCase();
      const errMsg = String(json?.error?.message || "");
      if (errStatus === "RESOURCE_EXHAUSTED" || isQuotaExceededError(errMsg)) {
        markReadQuotaExhausted();
        return { ok: false, quota: true };
      }
      return { ok: false, error: errMsg || `HTTP ${res.status}` };
    }
    clearReadQuotaExhausted();
    const rawJson = json?.fields?.setting_value?.stringValue;
    return { ok: true, value: typeof rawJson === "string" ? rawJson : "" };
  } catch (err) {
    if (timer) clearTimeout(timer);
    return { ok: false, error: err?.message || "REST read error" };
  }
}

async function fetchFirestoreBundleViaRest(timeoutMs = 5500) {
  const mainRes = await fetchFirestoreAppSettingValueViaRest(LIVE_CATALOG_BUNDLE_DOC_ID, timeoutMs);
  if (!mainRes.ok) return mainRes;
  try {
    if (!mainRes.value) return { ok: false, error: "Empty bundle payload" };
    const parsed = JSON.parse(mainRes.value);
    const resolved = await resolveShardedCatalogBundle(parsed, async (shardId) => {
      const shardRes = await fetchFirestoreAppSettingValueViaRest(shardId, Math.max(timeoutMs, 7000));
      if (!shardRes.ok) throw new Error(shardRes.error || `Shard read failed (${shardId})`);
      return shardRes.value;
    });
    if (resolved) {
      return { ok: true, bundle: resolved };
    }
    return { ok: false, error: "Invalid bundle payload" };
  } catch (err) {
    return { ok: false, error: err?.message || "REST bundle parse error" };
  }
}

function emitCloudSaveWarning(reason) {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent("dau_cloud_save_warning", { detail: { reason } }));
  } catch {}
}

function emitCloudSaveOk() {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent("dau_cloud_save_ok"));
  } catch {}
}

function buildCloudWriteWarningMessage(fallback = "") {
  if (isReadQuotaExceededError(fallback)) {
    return "تم بلوغ حد القراءة اليومي في Firestore (HTTP 429) — يتجدد تلقائياً عند منتصف الليل بتوقيت Pacific.";
  }
  if (isWriteQuotaExceededError(fallback) || isWriteQuotaExhausted()) {
    return "تم بلوغ حد الكتابة اليومي في Firestore (HTTP 429) — التعديلات لم تُحفظ سحابياً بعد.";
  }
  if (!auth.currentUser) {
    return "لم يتم تسجيل دخول حساب المشرف في Firebase — كلمة مرور لوحة المطور تفتح الخادم المحلي فقط ولا تحفظ في Firestore.";
  }
  if (!auth.currentUser.emailVerified) {
    return "حساب Firebase الحالي غير موثّق البريد — يرجى تسجيل الدخول بحساب مشرف موثّق للحفظ الدائم في Firestore.";
  }
  const f = String(fallback || "").toLowerCase();
  if (f.includes("permission") || f.includes("403") || f.includes("unauth")) {
    return "رفضت قواعد Firestore الحفظ (صلاحيات المشرف) — تأكد من تسجيل الدخول بحساب مشرف معتمد.";
  }
  if (isReadQuotaExhausted()) {
    return "تم بلوغ حد القراءة اليومي في Firestore (HTTP 429) — تم حفظ التعديلات على الخادم المحلي فقط حتى يتجدد الحد.";
  }
  return "تعذر حفظ التعديلات في Firestore حالياً — الحفظ محلي مؤقت فقط وقد لا يستمر بعد إعادة التحميل.";
}

async function writeFirestoreBundleViaRest(docPayload, timeoutMs = 8000, docId = LIVE_CATALOG_BUNDLE_DOC_ID) {
  const url = getFirestoreAppSettingRestUrl(docId);
  const body = {
    fields: {
      id: { stringValue: String(docPayload.id || docId) },
      setting_key: { stringValue: String(docPayload.setting_key || LIVE_CATALOG_BUNDLE_SETTING_KEY) },
      setting_value: { stringValue: String(docPayload.setting_value || "") },
      setting_type: { stringValue: String(docPayload.setting_type || "json_bundle") },
      changed_by: { stringValue: String(docPayload.changed_by || OWNER_EMAIL) },
      created_date: { stringValue: String(docPayload.created_date || "2026-01-01T00:00:00.000Z") },
      updated_date: { stringValue: String(docPayload.updated_date || new Date().toISOString()) },
    },
  };
  const headers = { "Content-Type": "application/json" };
  try {
    if (auth.currentUser && typeof auth.currentUser.getIdToken === "function") {
      const idToken = await auth.currentUser.getIdToken();
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
    }
  } catch {}
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      method: "PATCH",
      headers,
      cache: "no-store",
      body: JSON.stringify(body),
      signal: controller ? controller.signal : undefined,
    });
    if (timer) clearTimeout(timer);
    const json = await res.json().catch(() => null);
    if (res.status === 429) {
      const errMsg = String(json?.error?.message || "RESOURCE_EXHAUSTED");
      if (isReadQuotaExceededError(errMsg)) {
        markReadQuotaExhausted();
      } else {
        markWriteQuotaExhausted();
      }
      return { ok: false, quota: true, error: errMsg };
    }
    if (!res.ok) {
      const errStatus = String(json?.error?.status || "").toUpperCase();
      const errMsg = String(json?.error?.message || `HTTP ${res.status}`);
      if (errStatus === "RESOURCE_EXHAUSTED" || isQuotaExceededError(errMsg)) {
        if (isReadQuotaExceededError(errMsg)) {
          markReadQuotaExhausted();
        } else {
          markWriteQuotaExhausted();
        }
        return { ok: false, quota: true, error: errMsg };
      }
      return { ok: false, error: errMsg };
    }
    clearWriteQuotaExhausted();
    return { ok: true };
  } catch (err) {
    if (timer) clearTimeout(timer);
    return { ok: false, error: err?.message || "REST write error" };
  }
}

async function fetchFirestoreCatalogBundle({ force = false } = {}) {
  const now = Date.now();
  const ttl = force ? 30 * 1000 : 10 * 60 * 1000;
  if (_bundleMemCache && _bundleLastRemoteOk && now - _bundleFetchedAt < ttl) {
    return { ok: true, fromRemote: true, bundle: _bundleMemCache };
  }
  if (_bundleInFlight) return _bundleInFlight;

  const runner = (async () => {
    try {
      if (!canAttemptFirestoreRead()) {
        const cached = readCachedCatalogBundle();
        _bundleLastRemoteOk = false;
        return { ok: false, fromRemote: false, bundle: cached };
      }

      // 1. Primary fast path: Direct Firestore REST API v1 (no SDK long-polling hangs or stale IndexedDB)
      const restRes = await fetchFirestoreBundleViaRest(5500);
      if (restRes.ok && restRes.bundle) {
        const parsed = restRes.bundle;
        if (Array.isArray(parsed.deletedIds)) {
          for (const delId of parsed.deletedIds) {
            markDeletedId(delId);
          }
        }
        _bundleFetchedAt = Date.now();
        _bundleLastRemoteOk = true;
        _bundleRemoteAuthoritative = parsed;
        writeCachedCatalogBundle(parsed);
        return { ok: true, fromRemote: true, bundle: parsed };
      }
      if (restRes.quota) {
        const cached = readCachedCatalogBundle();
        _bundleLastRemoteOk = false;
        return { ok: false, fromRemote: false, bundle: cached };
      }

      // 2. Fallback: Firebase JS SDK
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
          const parsedRaw = JSON.parse(rawJson);
          const parsed = await resolveShardedCatalogBundle(parsedRaw, async (shardId) => {
            const sSnap = await getDoc(doc(db, "app_settings", shardId));
            return sSnap.exists() ? String(sSnap.data()?.setting_value || "") : "";
          });
          if (parsed && typeof parsed === "object" && parsed.collections) {
            if (Array.isArray(parsed.deletedIds)) {
              for (const delId of parsed.deletedIds) {
                markDeletedId(delId);
              }
            }
            _bundleFetchedAt = Date.now();
            _bundleLastRemoteOk = true;
            _bundleRemoteAuthoritative = parsed;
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
      if (_bundleInFlight === runner) {
        _bundleInFlight = null;
      }
    }
  })();

  _bundleInFlight = runner;
  return runner;
}

let _bundleWriteTimer = null;
const _liveCollectionSnapshots = new Map();
const _locallyMutatedCollections = new Set();
const _hydratedRemoteCollections = new Set();

function getSeedFallback(col) {
  switch (col) {
    case "app_settings":
      return typeof dedupedSeedSettings !== "undefined" && Array.isArray(dedupedSeedSettings)
        ? dedupedSeedSettings
        : seedAppSettings || [];
    case "books":
      return seedBooks || [];
    case "videos":
      return seedVideos || [];
    case "video_channels":
      return seedVideoChannels || [];
    case "social_channels":
      return seedSocialChannels || [];
    default:
      return [];
  }
}

function buildCurrentLocalBundleObject(remoteBundleOverride = null) {
  const remoteBundle = remoteBundleOverride || _bundleRemoteAuthoritative || readCachedCatalogBundle() || { collections: {}, deletedIds: [] };
  const deleted = getDeletedIds();
  if (Array.isArray(remoteBundle?.deletedIds)) {
    for (const d of remoteBundle.deletedIds) {
      if (d) deleted.add(String(d));
    }
  }
  const getCol = (col) => {
    const live = _liveCollectionSnapshots.has(col) ? _liveCollectionSnapshots.get(col) : null;
    const remote = Array.isArray(remoteBundle?.collections?.[col]) ? remoteBundle.collections[col] : null;
    let raw;
    if (_locallyMutatedCollections.has(col) && Array.isArray(live)) {
      if (col === "app_settings" && Array.isArray(remote)) {
        // Merge remote settings with locally mutated settings so un-touched keys from another device are preserved
        const mergedMap = new Map();
        for (const item of remote) {
          if (!item || isInternalBundleSetting(item)) continue;
          const k = String(item.setting_key || item.id || "");
          if (k) mergedMap.set(k, item);
        }
        for (const item of live) {
          if (!item || isInternalBundleSetting(item)) continue;
          const k = String(item.setting_key || item.id || "");
          if (!k) continue;
          const prev = mergedMap.get(k);
          if (!prev || String(item.updated_date || "") >= String(prev.updated_date || "")) {
            mergedMap.set(k, item);
          }
        }
        raw = Array.from(mergedMap.values());
      } else {
        raw = live;
      }
    } else if (Array.isArray(remote)) {
      // Never overwrite an un-mutated remote collection with local/seed snapshot!
      raw = remote;
    } else if (_hydratedRemoteCollections.has(col) && Array.isArray(live)) {
      raw = live;
    } else if (Array.isArray(live)) {
      raw = live;
    } else {
      raw = getSeedFallback(col);
    }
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
        if (!b) return b;
        // Keep book TOC when compact; omit only if extraordinarily massive (>60 KB)
        try {
          if (b.toc && JSON.stringify(b.toc).length > 60000) {
            const { toc: _omitToc, ...rest } = b;
            return rest;
          }
        } catch {}
        return b;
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
    _locallyMutatedCollections.add(collectionName);
    const nextBundle = buildCurrentLocalBundleObject();
    writeCachedCatalogBundle(nextBundle);
  }
}

function serializeCatalogBundleUnderLimit(rawBundle, maxChars = 460000) {
  let serialized = JSON.stringify(rawBundle);
  if (serialized.length <= maxChars) return serialized;

  const stripHeavyField = (val, limit) => {
    if (typeof val !== "string") return val;
    if (val.startsWith("data:") && val.length > limit) return "";
    return val;
  };

  for (const dataLimit of [60000, 20000, 4000, 1000, 0]) {
    const compacted = {
      ...rawBundle,
      collections: {
        app_settings: (rawBundle.collections?.app_settings || []).map((s) => ({
          ...s,
          setting_value: stripHeavyField(s?.setting_value, dataLimit || 15000),
          previous_value: null,
          description: null,
        })),
        books: (rawBundle.collections?.books || []).map((b) => {
          const { toc: _omitToc, ...rest } = b || {};
          return {
            ...rest,
            description:
              dataLimit === 0 && typeof rest.description === "string" && rest.description.length > 350
                ? rest.description.slice(0, 350)
                : rest.description,
            cover_image: stripHeavyField(rest.cover_image, dataLimit),
            pdf_url: typeof rest.pdf_url === "string" && rest.pdf_url.startsWith("data:") ? stripHeavyField(rest.pdf_url, dataLimit) : rest.pdf_url,
          };
        }),
        videos: (rawBundle.collections?.videos || []).map((v) => ({
          ...v,
          description:
            dataLimit === 0 && typeof v?.description === "string" && v.description.length > 250
              ? v.description.slice(0, 250)
              : v?.description,
          thumbnail: stripHeavyField(v?.thumbnail, dataLimit),
          video_url: typeof v?.video_url === "string" && v.video_url.startsWith("data:") ? stripHeavyField(v?.video_url, dataLimit) : v?.video_url,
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

let _bundlePushChain = Promise.resolve(true);

async function pushClientFirestoreBundleNow() {
  if (_bundleWriteTimer) {
    clearTimeout(_bundleWriteTimer);
    _bundleWriteTimer = null;
  }

  const task = async () => {
    // Always hydrate latest remote bundle before first write on this session so we never clobber other collections!
    let remoteForMerge = _bundleRemoteAuthoritative;
    if (!remoteForMerge && canAttemptFirestoreRead()) {
      const fetched = await fetchFirestoreCatalogBundle({ force: true }).catch(() => null);
      if (fetched?.fromRemote && fetched.bundle) {
        remoteForMerge = fetched.bundle;
      }
    }

    const nextBundle = buildCurrentLocalBundleObject(remoteForMerge);
    _bundleFetchedAt = Date.now();
    writeCachedCatalogBundle(nextBundle);

    if (!canAttemptFirestoreWrite()) return false;
    const fullSerialized = JSON.stringify(nextBundle);
    const now = new Date().toISOString();
    const actorEmail = auth.currentUser?.email || OWNER_EMAIL;
    const SINGLE_DOC_MAX = 440000;
    const SHARD_CHUNK_SIZE = 410000;

    const writeDocWithFallback = async (docId, settingKey, value, settingType) => {
      const docPayload = {
        id: docId,
        setting_key: settingKey,
        setting_value: value,
        setting_type: settingType,
        changed_by: actorEmail,
        created_date: "2026-01-01T00:00:00.000Z",
        updated_date: now,
      };
      let restRes = await writeFirestoreBundleViaRest(docPayload, 10000, docId);
      if (restRes.ok) return true;
      if (!restRes.quota) {
        await new Promise((r) => setTimeout(r, 350));
        restRes = await writeFirestoreBundleViaRest(docPayload, 10000, docId);
        if (restRes.ok) return true;
      }
      if (!restRes.quota && canAttemptFirestoreWrite()) {
        try {
          await Promise.race([
            setDoc(doc(db, "app_settings", docId), docPayload),
            new Promise((_, reject) => setTimeout(() => reject(new Error("SDK bundle write timeout")), 6000)),
          ]);
          return true;
        } catch (err) {
          if (isWriteQuotaExceededError(err)) markWriteQuotaExhausted();
        }
      }
      return false;
    };

    let allOk = false;
    if (fullSerialized.length <= SINGLE_DOC_MAX) {
      allOk = await writeDocWithFallback(
        LIVE_CATALOG_BUNDLE_DOC_ID,
        LIVE_CATALOG_BUNDLE_SETTING_KEY,
        fullSerialized,
        "json_bundle"
      );
    } else {
      // Split huge catalogs cleanly across multiple app_settings shard docs (no stripping, unlimited capacity!)
      const shardKeys = [];
      const slices = [];
      for (let offset = 0; offset < fullSerialized.length; offset += SHARD_CHUNK_SIZE) {
        const idx = slices.length;
        shardKeys.push(`set___live_catalog_shard_${idx}__`);
        slices.push(fullSerialized.slice(offset, offset + SHARD_CHUNK_SIZE));
      }
      const shardResults = await Promise.all(
        slices.map((slice, idx) =>
          writeDocWithFallback(
            shardKeys[idx],
            `__live_catalog_shard_${idx}__`,
            slice,
            "json_bundle_shard"
          )
        )
      );
      if (shardResults.every(Boolean)) {
        const manifest = JSON.stringify({
          sharded: true,
          shardCount: shardKeys.length,
          shardKeys,
          deletedIds: nextBundle.deletedIds || [],
          updatedAt: nextBundle.updatedAt,
        });
        allOk = await writeDocWithFallback(
          LIVE_CATALOG_BUNDLE_DOC_ID,
          LIVE_CATALOG_BUNDLE_SETTING_KEY,
          manifest,
          "json_bundle_manifest"
        );
      }
    }

    if (allOk) {
      _bundleLastRemoteOk = true;
      _bundleRemoteAuthoritative = nextBundle;
      return true;
    }
    return false;
  };

  // Serialize bundle pushes so rapid edits never overwrite each other out of order
  const chained = _bundlePushChain.catch(() => false).then(task);
  _bundlePushChain = chained;
  return chained;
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

let _serverCatalogStoreUnreachableUntil = 0;

function getCatalogStoreUrls(path) {
  // On standard web browsers, only hit same-origin `/api/catalog-store/*` (never cross-origin dev/pre proxy URLs
  // that return 404/HTML auth redirects and stall Device 2!). On Capacitor native Android, try configured API_BASE.
  if (!IS_NATIVE_APP) {
    const clean = path.startsWith("/") ? path : `/${path}`;
    return [clean];
  }
  return getApiCandidateUrls(path).slice(0, 1);
}

async function fetchServerCatalogStore(collectionName) {
  if (Date.now() < _serverCatalogStoreUnreachableUntil) {
    return { items: [], deletedIds: [], updatedAt: "", ok: false };
  }
  const urls = getCatalogStoreUrls(`/api/catalog-store/${encodeURIComponent(collectionName)}`);
  const catalogTimeoutMs = IS_NATIVE_APP ? 6500 : 4500;
  for (const url of urls) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), catalogTimeoutMs) : null;
    try {
      const res = await fetch(url, {
        cache: "no-store",
        headers: getAuthHeaders(),
        signal: controller ? controller.signal : undefined,
      });
      if (timer) clearTimeout(timer);
      if (!res || !res.ok) {
        _serverCatalogStoreUnreachableUntil = Date.now() + 60000;
        continue;
      }
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!ct.includes("application/json")) {
        _serverCatalogStoreUnreachableUntil = Date.now() + 60000;
        continue;
      }
      const data = await res.json();
      if (data && data.ok !== false) {
        _serverCatalogStoreUnreachableUntil = 0;
        const rawItems = Array.isArray(data.items) ? data.items : [];
        const items =
          collectionName === "app_settings"
            ? rawItems.filter((x) => !isInternalBundleSetting(x))
            : rawItems;
        return {
          ok: true,
          items,
          deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
          updatedAt: String(data.updatedAt || ""),
        };
      }
    } catch {
      if (timer) clearTimeout(timer);
      _serverCatalogStoreUnreachableUntil = Date.now() + 60000;
    }
  }
  return { items: [], deletedIds: [], updatedAt: "", ok: false };
}

async function saveToServerCatalogStore(collectionName, item) {
  return saveBatchToServerCatalogStore(collectionName, [item]);
}

async function saveBatchToServerCatalogStore(collectionName, items) {
  const payloadItems = Array.isArray(items) ? items.filter(Boolean) : [];
  if (payloadItems.length === 0) return { ok: true, verified: true };
  // Never skip admin writes due to a previous read timeout/error
  const urls = getCatalogStoreUrls(`/api/catalog-store/${encodeURIComponent(collectionName)}`);
  const writeTimeoutMs = IS_NATIVE_APP ? 45000 : 15000;
  let lastErr = "Server save network error";
  for (const url of urls) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), writeTimeoutMs) : null;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(payloadItems.length === 1 ? { item: payloadItems[0] } : { items: payloadItems }),
        signal: controller ? controller.signal : undefined,
      });
      if (timer) clearTimeout(timer);
      if (!res || !res.ok) {
        const errBody = await res?.json?.().catch(() => null);
        lastErr = errBody?.error || `HTTP ${res?.status || 0}`;
        continue;
      }
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!ct.includes("application/json")) continue;
      const data = await res.json().catch(() => null);
      if (data && data.ok === true) {
        _serverCatalogStoreUnreachableUntil = 0;
        return { ok: true, verified: Boolean(data.verified) };
      }
      lastErr = data?.error || "Unverified server response";
    } catch (err) {
      if (timer) clearTimeout(timer);
      lastErr = err?.message || "Server save network error";
    }
  }
  return { ok: false, error: lastErr };
}

async function deleteFromServerCatalogStore(collectionName, docId) {
  // Never skip admin deletes due to a previous read timeout/error
  const urls = getCatalogStoreUrls(`/api/catalog-store/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`);
  const deleteTimeoutMs = IS_NATIVE_APP ? 45000 : 15000;
  let lastErr = "Server delete network error";
  for (const url of urls) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), deleteTimeoutMs) : null;
    try {
      const res = await fetch(url, {
        method: "DELETE",
        headers: getAuthHeaders(),
        signal: controller ? controller.signal : undefined,
      });
      if (timer) clearTimeout(timer);
      if (!res || !res.ok) {
        const errBody = await res?.json?.().catch(() => null);
        lastErr = errBody?.error || `HTTP ${res?.status || 0}`;
        continue;
      }
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!ct.includes("application/json")) continue;
      const data = await res.json().catch(() => null);
      if (data && data.ok === true) {
        _serverCatalogStoreUnreachableUntil = 0;
        return { ok: true, verified: Boolean(data.verified) };
      }
      lastErr = data?.error || "Unverified server delete response";
    } catch (err) {
      if (timer) clearTimeout(timer);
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
  const email = String(auth.currentUser?.email || "").trim().toLowerCase();
  return Boolean(
    auth.currentUser &&
      auth.currentUser.emailVerified &&
      email &&
      isOwnerAddress(email)
  );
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
    return rawToc.filter((x) => x && !x.isAuto).slice(0, 1200);
  }
  if (typeof rawToc === "string") {
    try {
      const parsed = JSON.parse(rawToc);
      return Array.isArray(parsed)
        ? parsed.filter((x) => x && !x.isAuto).slice(0, 1200)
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
        const cached = await getCachedAll().catch(() => []);
        const cachedBundle = readCachedCatalogBundle();
        if (Array.isArray(cachedBundle?.deletedIds)) {
          for (const delId of cachedBundle.deletedIds) {
            markDeletedId(delId);
          }
        }
        const hasBundleCol = Array.isArray(cachedBundle?.collections?.[collectionName]);
        const bundleItems = hasBundleCol ? cachedBundle.collections[collectionName] : [];

        const hasAuthoritativeLocalBundle = hasBundleCol;
        let working;
        if (collectionName === "app_settings") {
          working = hasBundleCol
            ? reconcileAuthoritativeCatalogItems(cached, [bundleItems])
            : filterDeleted(cached);
        } else if (hasBundleCol) {
          working = reconcileAuthoritativeCatalogItems(cached, [bundleItems]);
        } else {
          working = filterDeleted(cached);
        }

        const base = mergeSeedWithItems(working, hasAuthoritativeLocalBundle);
        const withPending = applyPendingOpsToCatalogList(collectionName, base, sanitizeFn);
        const cleaned = filterDeleted(withPending);
        memCache = cleaned;
        if (hasAuthoritativeLocalBundle || cached.length > 0) {
          updateLocalBundleSnapshot(collectionName, cleaned);
        }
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

    // Ensure memCache reflects pending ops before pushing the bundle
    const current = await loadLocalList().catch(() => []);
    updateLocalBundleSnapshot(collectionName, current, true);

    const serverResults = await Promise.all(
      ops.map((op) => {
        if (op.op === "delete") {
          return deleteFromServerCatalogStore(collectionName, op.docId).catch(() => ({ ok: false }));
        }
        if ((op.op === "create" || op.op === "update") && op.payload) {
          return saveToServerCatalogStore(collectionName, op.payload).catch(() => ({ ok: false }));
        }
        return Promise.resolve({ ok: false });
      })
    );

    const pushed = await pushClientFirestoreBundleNow().catch(() => false);
    if (pushed) {
      for (const op of ops) {
        clearPendingCatalogOp(collectionName, op.docId);
      }
      return;
    }

    for (let i = 0; i < ops.length; i++) {
      if (serverResults[i]?.ok && isWriteQuotaExhausted()) {
        clearPendingCatalogOp(collectionName, ops[i].docId);
      }
    }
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
    const isAdmin = canWriteAdminFirestore();
    const targetQuery =
      !isAdmin && collectionName === "books"
        ? query(colRef, where("status", "==", "published"))
        : !isAdmin && collectionName === "videos"
        ? query(colRef, where("visible", "==", true))
        : colRef;
    try {
      const snap = await Promise.race([
        getDocsFromServer(targetQuery),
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
          getDocs(targetQuery),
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

  async function fetchFromFirestore({ notifyOnDiff = false, forceBundle = false } = {}) {
    if (inFlightFetch && !forceBundle) return inFlightFetch;

    const runner = (async () => {
      const fetchStartedAt = Date.now();
      try {
        await flushPendingForThisCollection();
        const [localBefore, bundleRes, serverStore] = await Promise.all([
          loadLocalList().catch(() => []),
          fetchFirestoreCatalogBundle({ force: forceBundle }),
          fetchServerCatalogStore(collectionName).catch(() => ({ items: [], deletedIds: [], updatedAt: "", ok: false })),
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

        // Query the multi-doc Firestore collection directly ONLY if BOTH the 1-doc bundle AND server store are unavailable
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

        const bundleUpdatedAt = String(bundleRes?.bundle?.updatedAt || "");
        const serverUpdatedAt = String(serverStore?.updatedAt || "");

        let docs;
        if (collectionName === "app_settings") {
          const remoteLists = [];
          if (hasRemoteBundleCol && serverStore.ok) {
            if (bundleUpdatedAt && serverUpdatedAt && bundleUpdatedAt >= serverUpdatedAt) {
              remoteLists.push(serverStore.items, bundleItems);
            } else {
              remoteLists.push(bundleItems, serverStore.items);
            }
          } else {
            if (hasRemoteBundleCol) remoteLists.push(bundleItems);
            if (serverStore.ok) remoteLists.push(serverStore.items);
          }
          if (directFs.ok) remoteLists.push(directFs.items);
          // When authoritative remote settings exist, use remote as base (not stale local/seed cache!)
          docs =
            remoteLists.length > 0
              ? reconcileAuthoritativeCatalogItems([], remoteLists)
              : localBefore;
          docs = mergeSeedWithItems(docs, hasAuthoritativeRemote);
        } else if (serverStore.ok && hasRemoteBundleCol) {
          // Pick the fresher authoritative source so items deleted in the newer store are NOT resurrected by an older container
          if (bundleUpdatedAt && serverUpdatedAt && bundleUpdatedAt > serverUpdatedAt) {
            docs = reconcileAuthoritativeCatalogItems(localBefore, [bundleItems]);
          } else if (serverUpdatedAt && bundleUpdatedAt && serverUpdatedAt > bundleUpdatedAt) {
            docs = reconcileAuthoritativeCatalogItems(localBefore, [serverStore.items]);
          } else {
            docs = reconcileAuthoritativeCatalogItems(localBefore, [bundleItems, serverStore.items]);
          }
        } else if (hasRemoteBundleCol) {
          docs = reconcileAuthoritativeCatalogItems(localBefore, [bundleItems]);
        } else if (serverStore.ok) {
          docs = reconcileAuthoritativeCatalogItems(localBefore, [serverStore.items]);
        } else if (directFs.ok) {
          docs = reconcileAuthoritativeCatalogItems(localBefore, [directFs.items]);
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
        if (hasAuthoritativeRemote) {
          _hydratedRemoteCollections.add(collectionName);
        }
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
        if ((changed || hasAuthoritativeRemote) && notifyOnDiff) {
          dispatchChanged();
        }

        return docs;
      } catch (error) {
        return loadLocalList();
      } finally {
        if (inFlightFetch === runner) {
          inFlightFetch = null;
        }
      }
    })();

    inFlightFetch = runner;
    return runner;
  }

  return {
    async list(sort = "-created_date", limit = 1000) {
      if (navigator.onLine && lastNetworkFetchAt === 0) {
        const remoteFirst = await Promise.race([
          fetchFromFirestore({ notifyOnDiff: true }),
          new Promise((resolve) => setTimeout(() => resolve(null), 6500)),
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
      const items = navigator.onLine ? await fetchFromFirestore({ notifyOnDiff: true }) : localItems;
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
      if (navigator.onLine && lastNetworkFetchAt === 0) {
        await Promise.race([
          fetchFromFirestore({ notifyOnDiff: false }),
          new Promise((r) => setTimeout(r, 3000)),
        ]).catch(() => {});
      }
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

      // Primary cross-device cloud write: 1-doc Firestore REST bundle (~200ms) + local server store in parallel
      const [, serverRes, bundlePushed] = await Promise.all([
        cacheAll([item]).catch(() => false),
        saveToServerCatalogStore(collectionName, item).catch(() => ({ ok: false })),
        pushClientFirestoreBundleNow().catch(() => false),
      ]);

      // Background individual doc mirror (best-effort, never blocks or delays DevPanel save)
      if (canAttemptFirestoreWrite()) {
        writeDocSafelyToFirestore(item.id, item, item).catch((err) => {
          if (isWriteQuotaExceededError(err)) markWriteQuotaExhausted();
        });
      }

      if (bundlePushed) {
        clearPendingCatalogOp(collectionName, item.id);
        emitCloudSaveOk();
        dispatchChanged();
        return item;
      }

      emitCloudSaveWarning(buildCloudWriteWarningMessage());

      const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
      if (isOnline && !serverRes?.ok && !isWriteQuotaExhausted()) {
        throw new Error(buildCloudWriteWarningMessage());
      }

      if (serverRes?.ok) {
        clearPendingCatalogOp(collectionName, item.id);
      }
      dispatchChanged();
      return item;
    },

    async update(id, payload) {
      if (navigator.onLine && lastNetworkFetchAt === 0) {
        await Promise.race([
          fetchFromFirestore({ notifyOnDiff: false }),
          new Promise((r) => setTimeout(r, 3000)),
        ]).catch(() => {});
      }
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

      const [, serverRes, bundlePushed] = await Promise.all([
        cacheAll([updated]).catch(() => false),
        saveToServerCatalogStore(collectionName, updated).catch(() => ({ ok: false })),
        pushClientFirestoreBundleNow().catch(() => false),
      ]);

      if (canAttemptFirestoreWrite()) {
        writeDocSafelyToFirestore(updated.id, updated, existing).catch((err) => {
          if (isWriteQuotaExceededError(err)) markWriteQuotaExhausted();
        });
      }

      if (bundlePushed) {
        clearPendingCatalogOp(collectionName, updated.id);
        emitCloudSaveOk();
        dispatchChanged();
        return updated;
      }

      emitCloudSaveWarning(buildCloudWriteWarningMessage());

      const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
      if (isOnline && !serverRes?.ok && !isWriteQuotaExhausted()) {
        throw new Error(buildCloudWriteWarningMessage());
      }

      if (serverRes?.ok) {
        clearPendingCatalogOp(collectionName, updated.id);
      }
      dispatchChanged();
      return updated;
    },

    async batchUpdate(entries) {
      const list = Array.isArray(entries) ? entries.filter(Boolean) : [];
      if (list.length === 0) return [];
      if (navigator.onLine && lastNetworkFetchAt === 0) {
        await Promise.race([
          fetchFromFirestore({ notifyOnDiff: false }),
          new Promise((r) => setTimeout(r, 3000)),
        ]).catch(() => {});
      }
      const existingList = await loadLocalList().catch(() => []);
      const existingByKey = new Map();
      for (const row of existingList) {
        if (!row) continue;
        const k = collectionName === "app_settings" ? String(row.setting_key || row.id || "") : String(row.id || "");
        if (k) existingByKey.set(k, row);
      }

      const sanitizedItems = [];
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
      }

      if (typeof localStorage !== "undefined") {
        localStorage.setItem(`dau_${collectionName}_initialized`, "true");
      }
      upsertMemCacheItems(sanitizedItems);

      // Single atomic Firestore REST bundle write (1 write unit total even for 20+ settings!)
      const [, serverRes, bundlePushed] = await Promise.all([
        cacheAll(sanitizedItems).catch(() => false),
        saveBatchToServerCatalogStore(collectionName, sanitizedItems).catch(() => ({ ok: false })),
        pushClientFirestoreBundleNow().catch(() => false),
      ]);

      if (bundlePushed) {
        for (const item of sanitizedItems) {
          clearPendingCatalogOp(collectionName, item.id);
        }
        emitCloudSaveOk();
        dispatchChanged();
        return sanitizedItems;
      }

      emitCloudSaveWarning(buildCloudWriteWarningMessage());

      const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
      if (isOnline && !serverRes?.ok && !isWriteQuotaExhausted()) {
        throw new Error(buildCloudWriteWarningMessage());
      }

      if (serverRes?.ok) {
        for (const item of sanitizedItems) {
          clearPendingCatalogOp(collectionName, item.id);
        }
      }
      dispatchChanged();
      return sanitizedItems;
    },

    async delete(id) {
      if (navigator.onLine && lastNetworkFetchAt === 0) {
        await Promise.race([
          fetchFromFirestore({ notifyOnDiff: false }),
          new Promise((r) => setTimeout(r, 3000)),
        ]).catch(() => {});
      }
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

      const [, , serverDelRes, , bundlePushed] = await Promise.all([
        deleteCached ? deleteCached(rawId).catch(() => false) : Promise.resolve(true),
        deleteCached && cleanId !== rawId ? deleteCached(cleanId).catch(() => false) : Promise.resolve(true),
        deleteFromServerCatalogStore(collectionName, rawId).catch(() => ({ ok: false })),
        cleanId !== rawId ? deleteFromServerCatalogStore(collectionName, cleanId).catch(() => ({ ok: false })) : Promise.resolve({ ok: true }),
        pushClientFirestoreBundleNow().catch(() => false),
      ]);

      // Background cleanup of individual Firestore doc & PDF chunks
      if (canAttemptFirestoreWrite()) {
        deleteDoc(doc(db, collectionName, rawId)).catch(() => {});
        if (cleanId !== rawId) {
          deleteDoc(doc(db, collectionName, cleanId)).catch(() => {});
        }
        if (collectionName === "books" && toDeleteItem?.pdf_url) {
          deleteFirestorePdfChunks(toDeleteItem.pdf_url).catch(() => {});
        }
      }

      if (bundlePushed) {
        clearPendingCatalogOp(collectionName, rawId);
        dispatchChanged();
        return { id: rawId, deleted: true, verified: true };
      }

      const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
      if (isOnline && !serverDelRes?.ok && !isWriteQuotaExhausted()) {
        throw new Error("تعذر حذف العنصر من السحابة — تحقق من اتصال الإنترنت وحاول مرة أخرى");
      }

      if (serverDelRes?.ok) {
        clearPendingCatalogOp(collectionName, rawId);
      }
      dispatchChanged();
      return { id: rawId, deleted: true, verified: Boolean(serverDelRes?.ok) };
    },
    flushPending: flushPendingForThisCollection,
    syncFromServer: () => fetchFromFirestore({ notifyOnDiff: true, forceBundle: true }),
    subscribeRealtime() {
      if (realtimeUnsub) return realtimeUnsub;
      if (collectionName === "app_settings" && canAttemptFirestoreRead()) {
        try {
          const ref = doc(db, "app_settings", LIVE_CATALOG_BUNDLE_DOC_ID);
          const unsubSnap = onSnapshot(
            ref,
            async (snap) => {
              if (!snap || !snap.exists()) return;
              try {
                const rawJson = snap.data()?.setting_value;
                if (!rawJson || typeof rawJson !== "string") return;
                const parsedRaw = JSON.parse(rawJson);
                const parsed = await resolveShardedCatalogBundle(parsedRaw, async (shardId) => {
                  const rest = await fetchFirestoreAppSettingValueViaRest(shardId, 6000);
                  if (rest.ok) return rest.value;
                  const sSnap = await getDoc(doc(db, "app_settings", shardId));
                  return sSnap.exists() ? String(sSnap.data()?.setting_value || "") : "";
                });
                if (!parsed || typeof parsed !== "object" || !parsed.collections) return;
                const prevTs = _bundleMemCache?.updatedAt || "";
                if (parsed.updatedAt && parsed.updatedAt === prevTs) return;
                if (Array.isArray(parsed.deletedIds)) {
                  for (const delId of parsed.deletedIds) {
                    markDeletedId(delId);
                  }
                }
                _bundleFetchedAt = Date.now();
                _bundleLastRemoteOk = true;
                _bundleRemoteAuthoritative = parsed;
                writeCachedCatalogBundle(parsed);
                if (typeof window !== "undefined") {
                  for (const col of ["app_settings", "books", "videos", "video_channels", "social_channels"]) {
                    window.dispatchEvent(new CustomEvent("dau_bundle_remote_updated", { detail: { entity: col } }));
                  }
                }
              } catch {}
            },
            (err) => {
              if (isQuotaExceededError(err)) markReadQuotaExhausted();
            }
          );
          realtimeUnsub = () => {
            try { unsubSnap(); } catch {}
            realtimeUnsub = null;
          };
          return realtimeUnsub;
        } catch {}
      }
      if (typeof window !== "undefined") {
        const onBundleRemote = (e) => {
          if (e?.detail?.entity === collectionName) {
            fetchFromFirestore({ notifyOnDiff: true }).catch(() => {});
          }
        };
        window.addEventListener("dau_bundle_remote_updated", onBundleRemote);
        realtimeUnsub = () => {
          window.removeEventListener("dau_bundle_remote_updated", onBundleRemote);
          realtimeUnsub = null;
        };
        return realtimeUnsub;
      }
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
      if (!resolvedEmail && !auth.currentUser) {
        return null;
      }
      return {
        ...parsed,
        id: parsed?.id || (auth.currentUser?.uid ? sanitizeId(auth.currentUser.uid, "usr") : sanitizeId(`usr_${resolvedEmail}`, "usr")),
        uid: parsed?.uid || (auth.currentUser?.uid ? sanitizeId(auth.currentUser.uid, "usr") : sanitizeId(`usr_${resolvedEmail}`, "usr")),
        email: resolvedEmail,
        full_name: savedName || parsed?.full_name || auth.currentUser?.displayName || (resolvedEmail ? resolvedEmail.split("@")[0] : ""),
        avatar_url: resolvedAvatar,
        verified,
        notifications_enabled: parsed?.notifications_enabled ?? true,
        preferred_language: parsed?.preferred_language || "العربية",
        role: isOwnerAddress(resolvedEmail) && verified ? "admin" : "user",
      };
    }
  } catch {}

  const effectiveEmail = savedEmail || fbEmail || "";
  if (!effectiveEmail && !auth.currentUser) {
    return null;
  }
  const verified = isEmailMarkedVerified(effectiveEmail);
  const resolvedAvatar =
    (effectiveEmail ? localStorage.getItem(`dau_avatar_${effectiveEmail}`) : "") ||
    localStorage.getItem("dau_avatar_local") ||
    auth.currentUser?.photoURL ||
    "";

  return {
    id: auth.currentUser?.uid ? sanitizeId(auth.currentUser.uid, "usr") : sanitizeId(`usr_${effectiveEmail}`, "usr"),
    uid: auth.currentUser?.uid ? sanitizeId(auth.currentUser.uid, "usr") : sanitizeId(`usr_${effectiveEmail}`, "usr"),
    email: effectiveEmail,
    role: isOwnerAddress(effectiveEmail) && verified ? "admin" : "user",
    verified,
    notifications_enabled: true,
    preferred_language: "العربية",
    avatar_url: resolvedAvatar,
    full_name: savedName || auth.currentUser?.displayName || (effectiveEmail ? effectiveEmail.split("@")[0] : ""),
    created_date: new Date().toISOString(),
    updated_date: new Date().toISOString(),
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

// Complete any pending mobile redirect sign-in on boot only when a redirect was initiated
if (consumeRedirectSignInPending("google")) {
  getRedirectResult(auth, browserPopupRedirectResolver).catch(() => {});
}

let _lastExchangedUid = "";
async function exchangeFirebaseTokenForServerSession(fbUser, force = false) {
  if (!fbUser || !fbUser.emailVerified || typeof fbUser.getIdToken !== "function") return "";
  try {
    const existing = typeof localStorage !== "undefined" ? localStorage.getItem("dau_session_token") || "" : "";
    if (!force && existing && _lastExchangedUid === fbUser.uid) {
      return existing;
    }
    const idToken = await fbUser.getIdToken(Boolean(force));
    if (!idToken) return "";
    for (const url of getApiCandidateUrls("/api/auth/exchange-firebase-token")) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 25000) : null;
        try {
          const res = await fetch(url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ idToken }),
            signal: controller ? controller.signal : undefined,
          });
          if (timer) clearTimeout(timer);
          if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt === 0) {
            await new Promise((r) => setTimeout(r, 2500));
            continue;
          }
          if (!res.ok) break;
          const ct = (res.headers.get("content-type") || "").toLowerCase();
          if (!ct.includes("application/json")) break;
          const data = await res.json().catch(() => null);
          if (data?.ok && data?.sessionToken) {
            _lastExchangedUid = fbUser.uid;
            try {
              localStorage.setItem("dau_session_token", data.sessionToken);
            } catch {}
            return data.sessionToken;
          }
          break;
        } catch {
          if (timer) clearTimeout(timer);
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 1500));
          }
        }
      }
    }
  } catch {}
  return "";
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

  if (fbUser.emailVerified) {
    exchangeFirebaseTokenForServerSession(fbUser).catch(() => {});
  }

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
          const firestoreUserPayload = {
            id: serverUser?.id || syncedProfile.id,
            uid: serverUser?.uid || syncedProfile.uid,
            email: truncStr(serverUser?.email || syncedProfile.email, 256),
            full_name: truncStr(syncedProfile.full_name || "", 200),
            role: isOwner ? "admin" : serverUser?.role || "user",
            notifications_enabled: Boolean(syncedProfile.notifications_enabled ?? true),
            preferred_language: truncStr(syncedProfile.preferred_language || "العربية", 64),
            avatar_url: truncStr(syncedProfile.avatar_url || "", 500000),
            created_date: truncStr(serverUser?.created_date || syncedProfile.created_date, 64),
            updated_date: syncedProfile.updated_date,
          };
          await setDoc(userRef, firestoreUserPayload);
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

function base64ToUint8(b64) {
  const binary = atob(b64);
  const len = binary.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function uint8ToBase64(bytes) {
  const CHUNK = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

const MAX_FREE_FIRESTORE_PDF_BYTES = 15 * 1024 * 1024; // 15 MB (~30 Firestore docs)
const FIRESTORE_PDF_RAW_CHUNK_BYTES = 500 * 1024; // 500 KB raw -> ~667 KB base64 (< 750 KB rule limit)

async function uploadPdfToFirestoreChunks(fileId, bytes, safeFileName, onProgress) {
  const totalChunks = Math.ceil(bytes.length / FIRESTORE_PDF_RAW_CHUNK_BYTES);
  if (totalChunks < 1 || totalChunks > 1000) {
    throw new Error("حجم ملف PDF غير صالح للتخزين المجاني.");
  }
  const nowIso = new Date().toISOString();
  for (let i = 0; i < totalChunks; i++) {
    const start = i * FIRESTORE_PDF_RAW_CHUNK_BYTES;
    const end = Math.min(start + FIRESTORE_PDF_RAW_CHUNK_BYTES, bytes.length);
    const slice = bytes.subarray(start, end);
    const chunkDocId = sanitizeId(`${fileId}_c${i}`, "chunk");
    await setDoc(doc(db, "book_files", chunkDocId), {
      id: chunkDocId,
      file_id: fileId,
      chunk_index: i,
      total_chunks: totalChunks,
      file_name: safeFileName,
      mime_type: "application/pdf",
      size_bytes: bytes.length,
      chunk_data: uint8ToBase64(slice),
      created_date: nowIso,
    });
    const pct = Math.round(25 + ((i + 1) / totalChunks) * 65);
    onProgress?.({
      percent: Math.min(95, pct),
      loaded: end,
      total: bytes.length,
      speedText: `حفظ سحابي مجاني (${i + 1}/${totalChunks})...`,
    });
  }
}

const FIRESTORE_PDF_PREFIX = "firestore://book_files/";

export async function fetchFirestorePdfBuffer(pdfUrl, onProgress, metadata = {}, options = {}) {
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
  if (!options?.skipIdbCheck) {
    try {
      const matched = await offlineDB.findCachedPdfForBook({
        url: pdfUrl,
        bookId: metadata?.bookId,
        title: metadata?.title,
      });
      if (matched?.buffer && matched.buffer.byteLength > 0) {
        if (fileId !== "pdf_1795399837931_uh0mc" && matched.buffer.byteLength === 4455901) {
          await offlineDB.deleteCachedPdf(pdfUrl).catch(() => {});
          if (matched.url && matched.url !== pdfUrl) {
            await offlineDB.deleteCachedPdf(matched.url).catch(() => {});
          }
        } else {
          const forceReRepair = needsMultiPageReRepair(matched.buffer);
          const repairedCached = await repairTruncatedPdfBuffer(matched.buffer, { force: forceReRepair });
          if (forceReRepair || repairedCached.byteLength !== matched.buffer.byteLength) {
            await offlineDB.cachePdf(pdfUrl, repairedCached, metadata?.bookId || pdfUrl, matched.title || metadata?.title || "book.pdf").catch(() => {});
          }
          if (!needsMultiPageReRepair(repairedCached)) {
            return repairedCached;
          }
        }
      }
    } catch {}
  }

  // 2. Check Express server disk storage (/api/book-pdf/:fileId) across all candidate backend URLs
  // Skip if caller just checked HEAD /api/book-pdf/:fileId and confirmed it is not stored locally
  if (!options?.skipDiskCheck) {
    try {
      const cleanTitle = String(metadata?.title || "")
        .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
        .replace(/\.pdf$/i, "")
        .trim();
      const querySuffix = cleanTitle ? `?title=${encodeURIComponent(cleanTitle)}` : "";
      const candidateUrls = getApiCandidateUrls(`/api/book-pdf/${encodeURIComponent(fileId)}${querySuffix}`);
      for (const diskUrl of candidateUrls) {
        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 25000) : null;
        try {
          const diskRes = await fetch(diskUrl, { signal: controller ? controller.signal : undefined });
          if (timer) clearTimeout(timer);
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
        } catch {
          if (timer) clearTimeout(timer);
        }
      }
    } catch {}
  }

  let snap;
  try {
    if (options?.forceRetry) {
      clearReadQuotaExhausted();
    }
    if (!canAttemptFirestoreRead()) {
      throw new Error("resource-exhausted: local read quota cooldown");
    }
    const q = query(collection(db, "book_files"), where("file_id", "==", fileId), limit(250));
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
      throw new Error("ملف الكتاب غير موجود على الخادم حالياً وتجاوزت قراءات قاعدة البيانات الحد المجاني مؤقتاً. أعد المحاولة لاحقاً، أو أعد رفع الكتاب على تخزين سحابي دائم (Supabase أو Archive.org أو GitHub) حتى لا يُمسح عند إعادة التشغيل.");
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

  // Self-heal server disk storage (/api/upload-pdf) in background so future reads are served directly from disk
  (async () => {
    const authHeaders = getAuthHeaders({ "Content-Type": "application/pdf" });
    if (!authHeaders["X-Session-Token"]) return;
    for (const uploadUrl of getApiCandidateUrls(`/api/upload-pdf?fileId=${encodeURIComponent(fileId)}`)) {
      try {
        const res = await fetch(uploadUrl, {
          method: "POST",
          headers: authHeaders,
          body: finalBuffer,
        });
        if (res.ok) break;
      } catch {}
    }
  })().catch(() => {});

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
  if (!pdfUrl) return;
  if (isFirebaseStorageUrl(pdfUrl)) {
    await deletePdfFromFirebaseStorage(pdfUrl).catch(() => {});
    return;
  }
  if (!String(pdfUrl).startsWith(FIRESTORE_PDF_PREFIX)) return;
  const fileId = sanitizeId(String(pdfUrl).slice(FIRESTORE_PDF_PREFIX.length), "pdf");
  // Delete from server disk storage (/api/book-pdf/:fileId)
  for (const url of getApiCandidateUrls(`/api/book-pdf/${encodeURIComponent(fileId)}`)) {
    fetch(url, { method: "DELETE", headers: getAuthHeaders() }).catch(() => {});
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

let _lastVerifiedAdminAt = 0;
export async function ensureAdminServerSession(forceRefresh = false) {
  try {
    if (typeof auth.authStateReady === "function" && !auth.currentUser) {
      await Promise.race([auth.authStateReady(), new Promise((r) => setTimeout(r, 3000))]);
    }
  } catch {}

  if (forceRefresh) {
    _lastVerifiedAdminAt = 0;
    if (auth.currentUser?.emailVerified) {
      await exchangeFirebaseTokenForServerSession(auth.currentUser, true).catch(() => "");
    }
  } else if (!getAuthHeaders()["X-Session-Token"] && auth.currentUser?.emailVerified) {
    await exchangeFirebaseTokenForServerSession(auth.currentUser, false).catch(() => "");
  }

  // Verify token is accepted by current server instance (Render restarts rotate ephemeral secret)
  if (!forceRefresh && Date.now() - _lastVerifiedAdminAt < 45000 && getAuthHeaders()["X-Session-Token"]) {
    return true;
  }
  try {
    const res = await fetch(apiUrl("/api/dev/session"), {
      cache: "no-store",
      headers: getAuthHeaders(),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.ok && data?.isAdmin) {
      _lastVerifiedAdminAt = Date.now();
      return true;
    }
    if (auth.currentUser?.emailVerified) {
      const refreshed = await exchangeFirebaseTokenForServerSession(auth.currentUser, true).catch(() => "");
      if (refreshed) {
        _lastVerifiedAdminAt = Date.now();
        return true;
      }
    }
  } catch {}
  return Boolean(getAuthHeaders()["X-Session-Token"]);
}

export async function getAdminUploadHeaders(extraHeaders = {}) {
  const hdrs = getAuthHeaders(extraHeaders);
  try {
    if (auth.currentUser?.emailVerified && typeof auth.currentUser.getIdToken === "function") {
      const idToken = await auth.currentUser.getIdToken(false).catch(() => "");
      if (idToken) hdrs["X-Firebase-Id-Token"] = idToken;
    }
  } catch {}
  return hdrs;
}

async function requestSupabaseSignedUploadUrl(folder, fileName, contentType) {
  const requestSignedUrl = async () =>
    fetch(apiUrl("/api/storage/signed-upload-url"), {
      method: "POST",
      headers: await getAdminUploadHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        folder,
        fileName: fileName || `${folder}_${Date.now()}`,
        contentType,
      }),
    });
  let signRes = await requestSignedUrl();
  if (signRes.status === 401 && auth.currentUser?.emailVerified) {
    await ensureAdminServerSession(true);
    signRes = await requestSignedUrl();
  }
  if (!signRes.ok) {
    const errBody = await signRes.json().catch(() => null);
    const err = new Error(errBody?.error || `Signed URL failed (HTTP ${signRes.status})`);
    err.status = signRes.status;
    throw err;
  }
  const signData = await signRes.json().catch(() => null);
  if (!signData?.ok || !signData?.signedUrl || !signData?.publicUrl) {
    throw new Error("Invalid signed upload URL response");
  }
  return signData;
}

function putBlobWithXhr(signedUrl, blob, contentType, onXhrProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl, true);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onXhrProgress?.(ev.loaded, ev.total);
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        let detail = "";
        try {
          const parsed = JSON.parse(xhr.responseText || "{}");
          detail = parsed?.message || parsed?.error || "";
        } catch {}
        reject(new Error(detail ? `Supabase upload failed (${xhr.status}): ${detail}` : `Supabase upload failed (HTTP ${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error("تعذر الاتصال بـ Supabase Storage"));
    xhr.ontimeout = () => reject(new Error("انتهت مهلة الرفع إلى Supabase Storage"));
    xhr.timeout = 300000;
    xhr.send(blob);
  });
}

let _cachedStorageStatus = null;
let _cachedStorageStatusAt = 0;
export async function getCloudStorageStatus(force = false) {
  if (!force && _cachedStorageStatus && Date.now() - _cachedStorageStatusAt < 30000) {
    return _cachedStorageStatus;
  }
  try {
    const res = await fetch(apiUrl("/api/storage/status"), { cache: "no-store" });
    if (res.ok) {
      _cachedStorageStatus = await res.json();
      _cachedStorageStatusAt = Date.now();
      return _cachedStorageStatus;
    }
  } catch {}
  return _cachedStorageStatus;
}

const CLOUD_PROVIDER_LABELS = {
  auto: "التخزين السحابي المجاني",
  archive_org: "Archive.org (سعة غير محدودة)",
  github_releases: "GitHub Releases",
  appwrite: "Appwrite Cloud (2 جيجابايت)",
  mega: "Mega.nz (20 جيجابايت)",
  supabase: "Supabase Storage",
};

const PROVIDER_STATUS_KEY_MAP = {
  archive_org: "archiveOrg",
  github_releases: "githubReleases",
  appwrite: "appwrite",
  mega: "mega",
  supabase: "supabase",
};

async function uploadFileViaFreeCloudProvider(file, folder, onProgress, preferredProvider = "auto") {
  if (!file) return null;
  await ensureAdminServerSession(false);
  const contentType = file.type || "application/octet-stream";
  const providerKey = String(preferredProvider || "auto").trim().toLowerCase() || "auto";
  const SINGLE_SUPA_MAX = 25 * 1024 * 1024;
  const MULTIPART_SLICE_SIZE = 20 * 1024 * 1024;
  const CHUNKED_CLOUD_THRESHOLD = 16 * 1024 * 1024; // Bypass 32 MB Cloud Run / proxy body limits
  const CLOUD_CHUNK_SIZE = 8 * 1024 * 1024;

  const status = await getCloudStorageStatus(true);
  const activeProviders = status?.providers || {};
  const hasLargeFreePool = Boolean(
    activeProviders.archiveOrg ||
      activeProviders.githubReleases ||
      activeProviders.appwrite ||
      activeProviders.mega
  );

  // If user explicitly picked one of the 5 providers and it's not configured on the server, fail fast with clear Arabic guidance
  if (providerKey !== "auto" && status?.providers) {
    const statusProp = PROVIDER_STATUS_KEY_MAP[providerKey];
    if (statusProp && !activeProviders[statusProp]) {
      const label = CLOUD_PROVIDER_LABELS[providerKey] || providerKey;
      const err = new Error(
        `مزود ${label} غير مربوط بعد — أضف مفاتيحه من تبويب «التخزين» أو اختر «تلقائي».`
      );
      err.code = "PROVIDER_NOT_CONFIGURED";
      throw err;
    }
  }

  const uploadViaBufferedXhr = async (targetProvider) => {
    const label = CLOUD_PROVIDER_LABELS[targetProvider] || CLOUD_PROVIDER_LABELS.auto;
    const proxyUrl = apiUrl(
      `/api/upload-media?folder=${encodeURIComponent(folder)}&fileName=${encodeURIComponent(file.name || "asset.bin")}&provider=${encodeURIComponent(targetProvider)}`
    );
    const sendBufferedXhr = async () => {
      const authHdrs = await getAdminUploadHeaders({ "Content-Type": contentType });
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", proxyUrl, true);
        Object.entries(authHdrs).forEach(([k, v]) => {
          if (v) xhr.setRequestHeader(k, String(v));
        });
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            const ratio = ev.loaded / ev.total;
            const pct = Math.min(93, Math.max(8, Math.round(8 + ratio * 85)));
            onProgress?.({
              percent: pct,
              loaded: ev.loaded,
              total: ev.total,
              speedText: ratio >= 0.99 ? `جاري تثبيت الملف في ${label}...` : `جاري الرفع إلى ${label}...`,
            });
          }
        };
        xhr.onload = () => {
          let parsed = null;
          try {
            parsed = JSON.parse(xhr.responseText || "{}");
          } catch {}
          resolve({ status: xhr.status, ok: xhr.status >= 200 && xhr.status < 300, data: parsed });
        };
        xhr.onerror = () => reject(new Error("تعذر الاتصال بالخادم للرفع السحابي"));
        xhr.ontimeout = () => reject(new Error("انتهت مهلة الرفع السحابي"));
        xhr.timeout = 600000;
        xhr.send(file);
      });
    };

    let res = await sendBufferedXhr();
    if (res.status === 401 && auth.currentUser?.emailVerified) {
      await ensureAdminServerSession(true);
      res = await sendBufferedXhr();
    }
    if (res.ok && res.data?.ok && res.data?.file_url) {
      return {
        file_url: res.data.file_url,
        url: res.data.file_url,
        storage: res.data.provider || targetProvider,
        verified: true,
      };
    }
    throw new Error(res.data?.error || `تعذر الرفع إلى ${label} (HTTP ${res.status})`);
  };

  const uploadViaChunkedCloud = async (targetProvider) => {
    const label = CLOUD_PROVIDER_LABELS[targetProvider] || CLOUD_PROVIDER_LABELS.auto;
    const totalChunks = Math.max(1, Math.ceil(file.size / CLOUD_CHUNK_SIZE));
    const uploadId = sanitizeId(`cld_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, "cld");

    for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
      const start = chunkIndex * CLOUD_CHUNK_SIZE;
      const end = Math.min(file.size, start + CLOUD_CHUNK_SIZE);
      const chunkBlob = file.slice(start, end);
      const chunkUrl = apiUrl(
        `/api/upload-media-chunk?uploadId=${encodeURIComponent(uploadId)}&chunkIndex=${chunkIndex}&totalChunks=${totalChunks}&totalSize=${file.size}&folder=${encodeURIComponent(folder)}&fileName=${encodeURIComponent(file.name || "asset.bin")}&provider=${encodeURIComponent(targetProvider)}&mimeType=${encodeURIComponent(contentType)}`
      );
      const sendChunk = async () =>
        fetch(chunkUrl, {
          method: "POST",
          headers: await getAdminUploadHeaders({ "Content-Type": "application/octet-stream" }),
          body: chunkBlob,
        });

      let res = null;
      let data = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        res = await sendChunk();
        if (res.status === 401 && auth.currentUser?.emailVerified) {
          await ensureAdminServerSession(true);
          res = await sendChunk();
        }
        if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt === 0) {
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }
        break;
      }
      if ((res.status === 404 || res.status === 405 || res.status === 501) && file.size <= 95 * 1024 * 1024) {
        return await uploadViaBufferedXhr(targetProvider);
      }
      data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `تعذر الرفع إلى ${label} (HTTP ${res.status})`);
      }
      const pct = Math.min(96, Math.max(8, Math.round(8 + ((chunkIndex + 1) / totalChunks) * 86)));
      onProgress?.({
        percent: pct,
        loaded: end,
        total: file.size,
        speedText:
          chunkIndex === totalChunks - 1
            ? `جاري التثبيت في ${label}...`
            : `جاري رفع الجزء ${chunkIndex + 1}/${totalChunks} إلى ${label}...`,
      });
      if (chunkIndex === totalChunks - 1 && data?.file_url) {
        return {
          file_url: data.file_url,
          url: data.file_url,
          storage: data.provider || targetProvider,
          verified: true,
        };
      }
    }
    throw new Error(`تعذر إكمال الرفع إلى ${label}`);
  };

  const uploadViaServerPool = async (targetProvider) => {
    const label = CLOUD_PROVIDER_LABELS[targetProvider] || CLOUD_PROVIDER_LABELS.auto;

    // Files > 16 MB use chunked cloud upload so 32 MB / 100 MB proxy limits never block large books
    if (file.size > CHUNKED_CLOUD_THRESHOLD) {
      return await uploadViaChunkedCloud(targetProvider);
    }

    const streamUrl = apiUrl(
      `/api/upload-media-stream?folder=${encodeURIComponent(folder)}&fileName=${encodeURIComponent(file.name || "asset.bin")}&provider=${encodeURIComponent(targetProvider)}`
    );

    const sendStreamXhr = async () => {
      const authHdrs = await getAdminUploadHeaders({
        "Content-Type": contentType,
        "X-File-Size": String(file.size),
      });
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", streamUrl, true);
        Object.entries(authHdrs).forEach(([k, v]) => {
          if (v) xhr.setRequestHeader(k, String(v));
        });
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            const ratio = ev.loaded / ev.total;
            const pct = Math.min(93, Math.max(8, Math.round(8 + ratio * 85)));
            const speedText =
              ratio >= 0.99
                ? `جاري تثبيت الملف في ${label}...`
                : `جاري الرفع إلى ${label}...`;
            onProgress?.({
              percent: pct,
              loaded: ev.loaded,
              total: ev.total,
              speedText,
            });
          }
        };
        xhr.onload = () => {
          let parsed = null;
          try {
            parsed = JSON.parse(xhr.responseText || "{}");
          } catch {}
          resolve({ status: xhr.status, ok: xhr.status >= 200 && xhr.status < 300, data: parsed });
        };
        xhr.onerror = () => reject(new Error("تعذر الاتصال بالخادم للرفع السحابي"));
        xhr.ontimeout = () => reject(new Error("انتهت مهلة الرفع السحابي"));
        xhr.timeout = 900000;
        xhr.send(file);
      });
    };

    let streamRes = null;
    try {
      streamRes = await sendStreamXhr();
      if (streamRes.status === 401 && auth.currentUser?.emailVerified) {
        await ensureAdminServerSession(true);
        streamRes = await sendStreamXhr();
      }
      if (streamRes.ok && streamRes.data?.ok && streamRes.data?.file_url) {
        return {
          file_url: streamRes.data.file_url,
          url: streamRes.data.file_url,
          storage: streamRes.data.provider || targetProvider,
          verified: true,
        };
      }
    } catch (streamErr) {
      if (file.size <= 95 * 1024 * 1024) {
        return await uploadViaBufferedXhr(targetProvider);
      }
      throw streamErr;
    }

    // If streaming failed with proxy limit or unavailable (413/404/405/501), try chunked cloud or buffered /api/upload-media
    if (streamRes.status === 413 || streamRes.status === 404 || streamRes.status === 405 || streamRes.status === 501) {
      try {
        return await uploadViaChunkedCloud(targetProvider);
      } catch {}
      if (file.size <= 95 * 1024 * 1024) {
        return await uploadViaBufferedXhr(targetProvider);
      }
    }

    throw new Error(streamRes.data?.error || `تعذر الرفع إلى ${label} (HTTP ${streamRes.status})`);
  };

  const uploadViaSupabaseDirect = async () => {
    // Direct browser -> Supabase signed URL (<= 25 MB) OR automatic 20 MB Multipart split (<= 500 MB)
    if (file.size <= SINGLE_SUPA_MAX) {
      const signData = await requestSupabaseSignedUploadUrl(
        folder,
        file.name || `${folder}_${Date.now()}`,
        contentType
      );
      onProgress?.({ percent: 15, loaded: 0, total: file.size, speedText: "جاري الرفع إلى Supabase Storage..." });
      await putBlobWithXhr(signData.signedUrl, file, contentType, (loaded, total) => {
        const pct = Math.min(97, Math.max(15, Math.round(15 + (loaded / total) * 82)));
        onProgress?.({
          percent: pct,
          loaded,
          total,
          speedText: "جاري الرفع إلى Supabase Storage...",
        });
      });
      return {
        file_url: signData.publicUrl,
        url: signData.publicUrl,
        storage: "supabase",
        verified: true,
      };
    }

    if (file.size <= 500 * 1024 * 1024) {
      const totalParts = Math.ceil(file.size / MULTIPART_SLICE_SIZE);
      const baseSlug = sanitizeId(String(file.name || "asset").replace(/\.[^.]+$/, ""), "mp");
      const uploadedParts = [];
      let uploadedOffset = 0;

      for (let i = 0; i < totalParts; i++) {
        const start = i * MULTIPART_SLICE_SIZE;
        const end = Math.min(file.size, start + MULTIPART_SLICE_SIZE);
        const sliceBlob = file.slice(start, end);
        const partSign = await requestSupabaseSignedUploadUrl(
          folder,
          `${baseSlug}.part${i}.bin`,
          "application/octet-stream"
        );
        const speedText = `جاري رفع الجزء ${i + 1} من ${totalParts} إلى السحابة...`;
        await putBlobWithXhr(partSign.signedUrl, sliceBlob, "application/octet-stream", (loaded) => {
          const totalLoaded = Math.min(file.size, uploadedOffset + loaded);
          const pct = Math.min(94, Math.max(5, Math.round((totalLoaded / file.size) * 90 + 4)));
          onProgress?.({
            percent: pct,
            loaded: totalLoaded,
            total: file.size,
            speedText,
          });
        });
        uploadedOffset += sliceBlob.size;
        uploadedParts.push({ url: partSign.publicUrl, size: sliceBlob.size });
      }

      const manifestPayload = JSON.stringify({
        v: 1,
        fileName: file.name || `${baseSlug}.bin`,
        contentType,
        totalSize: file.size,
        partSize: MULTIPART_SLICE_SIZE,
        parts: uploadedParts,
      });
      const manifestBlob = new Blob([manifestPayload], { type: "application/json" });
      const manifestSign = await requestSupabaseSignedUploadUrl(
        folder,
        `${baseSlug}.darmanifest.json`,
        "application/json"
      );
      onProgress?.({ percent: 96, loaded: file.size, total: file.size, speedText: "جاري تثبيت فهرس الأجزاء..." });
      await putBlobWithXhr(manifestSign.signedUrl, manifestBlob, "application/json");
      return {
        file_url: manifestSign.publicUrl,
        url: manifestSign.publicUrl,
        storage: "supabase_multipart",
        partsCount: uploadedParts.length,
        verified: true,
      };
    }

    throw new Error("حجم الملف يتجاوز حد التقسيم التلقائي في Supabase (500 ميجابايت).");
  };

  // Explicit single provider selected by admin
  if (providerKey !== "auto") {
    if (providerKey === "supabase") {
      try {
        return await uploadViaSupabaseDirect();
      } catch (directErr) {
        if (file.size <= 48 * 1024 * 1024) {
          return await uploadViaServerPool("supabase");
        }
        throw directErr;
      }
    }
    return await uploadViaServerPool(providerKey);
  }

  const cloudErrors = [];

  // Auto mode: try server cloud pool first if any large provider is configured
  if (hasLargeFreePool || !status) {
    try {
      const serverRes = await uploadViaServerPool("auto");
      if (serverRes?.file_url) return serverRes;
    } catch (poolErr) {
      const msg = String(poolErr?.message || poolErr || "");
      if (msg) cloudErrors.push(msg);
      console.warn("Server cloud pool skipped/failed:", msg);
    }
  }

  // Fallback to Supabase direct signed / multipart if configured
  if (activeProviders.supabase || !status) {
    try {
      const supaRes = await uploadViaSupabaseDirect();
      if (supaRes?.file_url) return supaRes;
    } catch (supaErr) {
      const msg = String(supaErr?.message || supaErr || "");
      if (msg) cloudErrors.push(msg);
      console.warn("Supabase direct upload skipped/failed:", msg);
    }
  }

  return cloudErrors.length > 0 ? { file_url: "", errorMessage: cloudErrors.join(" | ") } : null;
}

async function isPdfFileByMagicOrMeta(file) {
  if (!file) return false;
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name || "")) return true;
  try {
    const headBuf = await file.slice(0, Math.min(1024, file.size || 0)).arrayBuffer();
    const headText = new TextDecoder("latin1").decode(new Uint8Array(headBuf));
    return headText.includes("%PDF-");
  } catch {
    return false;
  }
}

async function handleLocalOrCloudUpload({ file, onProgress, provider = "auto", forcePdf = false }) {
  if (!file) throw new Error("لم يتم اختيار ملف");

  const requestedProvider = String(provider || "auto").trim().toLowerCase() || "auto";
  const isPdf = Boolean(forcePdf) || (await isPdfFileByMagicOrMeta(file));

  // PDF files: Explicit provider OR Free Cloud Pool (when configured) -> Firebase Storage -> Firestore chunks (<=15MB) -> Chunked server disk (<=150MB)
  if (isPdf) {
    const fileSize = Number(file.size || 0);
    if (fileSize < 64) {
      throw new Error("ملف PDF فارغ أو تالف");
    }
    const headerBuf = await file.slice(0, Math.min(1024, fileSize)).arrayBuffer();
    const headerText = new TextDecoder("latin1").decode(new Uint8Array(headerBuf));
    if (!headerText.includes("%PDF-")) {
      throw new Error("الملف المرفوع ليس ملف PDF صالحاً (%PDF-)");
    }
    if (fileSize > 1900 * 1024 * 1024) {
      throw new Error("حجم ملف PDF يتجاوز الحد الأقصى المسموح (1.9 جيجابايت)");
    }

    const fileId = sanitizeId(`pdf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, "pdf");
    const safeFileName = truncStr(
      /\.pdf$/i.test(file.name || "") ? file.name : `${file.name || "book"}.pdf`,
      300
    );

    onProgress?.({ percent: 5, loaded: 0, total: fileSize, speedText: "جاري التحضير..." });

    if (requestedProvider !== "auto") {
      const explicitCloudRes = await uploadFileViaFreeCloudProvider(file, "books", onProgress, requestedProvider);
      if (explicitCloudRes?.file_url) {
        if (fileSize <= 30 * 1024 * 1024) {
          const buf = await file.arrayBuffer().catch(() => null);
          if (buf) await offlineDB.cachePdf(explicitCloudRes.file_url, buf, explicitCloudRes.file_url, safeFileName).catch(() => {});
        }
        onProgress?.({ percent: 100, loaded: fileSize, total: fileSize, speedText: "جاهز ✓" });
        return {
          file_url: explicitCloudRes.file_url,
          url: explicitCloudRes.file_url,
          status: "uploaded",
          verified: true,
          storage: explicitCloudRes.storage,
          partsCount: explicitCloudRes.partsCount,
          size: fileSize,
        };
      }
      throw new Error(explicitCloudRes?.errorMessage || "تعذر رفع الملف إلى المزود السحابي المحدد");
    }

    let cloudErrorMsg = "";
    let firebaseErrorMsg = "";

    const storageStatus = await getCloudStorageStatus(true);
    const activeProviders = storageStatus?.providers || {};
    const hasAnyCloudPool = Boolean(
      activeProviders.archiveOrg ||
        activeProviders.githubReleases ||
        activeProviders.appwrite ||
        activeProviders.mega ||
        activeProviders.supabase
    );

    // 1. In Auto mode, prioritize configured Free Cloud Pool immediately (avoids 10s Firebase 404 timeout)
    if (hasAnyCloudPool) {
      const cloudRes = await uploadFileViaFreeCloudProvider(file, "books", onProgress, "auto");
      if (cloudRes?.file_url) {
        if (fileSize <= 30 * 1024 * 1024) {
          const buf = await file.arrayBuffer().catch(() => null);
          if (buf) await offlineDB.cachePdf(cloudRes.file_url, buf, cloudRes.file_url, safeFileName).catch(() => {});
        }
        onProgress?.({ percent: 100, loaded: fileSize, total: fileSize, speedText: "جاهز ✓" });
        return {
          file_url: cloudRes.file_url,
          url: cloudRes.file_url,
          status: "uploaded",
          verified: true,
          storage: cloudRes.storage,
          partsCount: cloudRes.partsCount,
          size: fileSize,
        };
      }
      if (cloudRes?.errorMessage) {
        cloudErrorMsg = cloudRes.errorMessage;
      }
    }

    // 2. Try Firebase Storage (<= 150 MB) only when cloud pool isn't available or didn't handle it; never block fallbacks on error
    if (fileSize <= 150 * 1024 * 1024) {
      try {
        const storageRes = await uploadPdfToFirebaseStorage(file, {
          fileId,
          onProgress,
        });
        if (fileSize <= 30 * 1024 * 1024) {
          const buf = await file.arrayBuffer().catch(() => null);
          if (buf) await offlineDB.cachePdf(storageRes.downloadUrl, buf, storageRes.downloadUrl, safeFileName).catch(() => {});
        }
        onProgress?.({ percent: 100, loaded: fileSize, total: fileSize, speedText: "جاهز ✓" });
        return {
          file_url: storageRes.downloadUrl,
          url: storageRes.downloadUrl,
          storage_path: storageRes.storagePath,
          status: "uploaded",
          verified: true,
          storage: "firebase_storage",
          size: fileSize,
        };
      } catch (storageErr) {
        if (isStorageAuthError(storageErr)) {
          firebaseErrorMsg = "ليس لديك صلاحية رفع الملفات إلى Firebase Storage.";
        } else if (!isStorageBucketMissingError(storageErr)) {
          firebaseErrorMsg = String(storageErr?.message || "تعذر الرفع إلى Firebase Storage.");
        }
      }
    }

    // 3. Free Spark-tier Firestore chunks (<= 15 MB) + Chunked Server Disk Upload (<= 150 MB, 4 MB chunks bypass all proxies)
    if (fileSize > 150 * 1024 * 1024) {
      throw new Error(
        cloudErrorMsg ||
          "لرفع كتب ضخمة (أكبر من 150 ميجابايت حتى 1.9 جيجا) مجاناً: اربط أحد الخوادم الخمسة (Archive.org أو GitHub Releases أو Appwrite أو Mega أو Supabase) من تبويب «التخزين» — أو الصق الرابط المباشر."
      );
    }

    const refUrl = `${FIRESTORE_PDF_PREFIX}${fileId}`;
    let savedInFirestore = false;
    let savedOnServer = false;
    let serverErrorMsg = "";
    let firestoreErrorMsg = "";
    let smallFileBuffer = null;

    if (
      fileSize <= MAX_FREE_FIRESTORE_PDF_BYTES &&
      canWriteAdminFirestore() &&
      canAttemptFirestoreWrite()
    ) {
      try {
        smallFileBuffer = await file.arrayBuffer();
        const bytes = new Uint8Array(smallFileBuffer);
        onProgress?.({ percent: 25, loaded: 0, total: fileSize, speedText: "جاري الحفظ السحابي المجاني..." });
        await uploadPdfToFirestoreChunks(fileId, bytes, safeFileName, onProgress);
        savedInFirestore = true;
      } catch (fsErr) {
        firestoreErrorMsg = String(fsErr?.message || "");
        if (isQuotaExceededError(fsErr)) {
          markWriteQuotaExhausted();
        }
      }
    }

    const attemptChunkedServerUpload = async () => {
      const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB chunks stay well under all reverse-proxy limits
      const totalChunks = Math.max(1, Math.ceil(fileSize / CHUNK_SIZE));
      await ensureAdminServerSession(false);

      const postWithRetry = async (url, contentTypeHdr, body) => {
        for (let attempt = 0; attempt < 2; attempt++) {
          let res = await fetch(url, {
            method: "POST",
            headers: getAuthHeaders({ "Content-Type": contentTypeHdr }),
            body,
          });
          if (res.status === 401 && auth.currentUser?.emailVerified) {
            await ensureAdminServerSession(true);
            res = await fetch(url, {
              method: "POST",
              headers: getAuthHeaders({ "Content-Type": contentTypeHdr }),
              body,
            });
          }
          if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt === 0) {
            await new Promise((r) => setTimeout(r, 2000));
            continue;
          }
          return res;
        }
        return null;
      };

      if (totalChunks === 1) {
        const singleUrl = apiUrl(`/api/upload-pdf?fileId=${encodeURIComponent(fileId)}`);
        const res = await postWithRetry(singleUrl, "application/pdf", file);
        const data = await res?.json().catch(() => ({}));
        return { res: res || { ok: false, status: 500 }, data: data || {} };
      }

      for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
        const start = chunkIndex * CHUNK_SIZE;
        const end = Math.min(fileSize, start + CHUNK_SIZE);
        const chunkBlob = file.slice(start, end);
        const chunkUrl = apiUrl(
          `/api/upload-pdf-chunk?fileId=${encodeURIComponent(fileId)}&chunkIndex=${chunkIndex}&totalChunks=${totalChunks}&totalSize=${fileSize}`
        );
        const res = await postWithRetry(chunkUrl, "application/octet-stream", chunkBlob);
        const data = await res?.json().catch(() => ({}));
        if (!res?.ok || !data?.ok) {
          return { res: res || { ok: false, status: 500 }, data: data || {} };
        }
        const pct = Math.min(96, Math.max(15, Math.round(15 + ((chunkIndex + 1) / totalChunks) * 80)));
        onProgress?.({
          percent: pct,
          loaded: end,
          total: fileSize,
          speedText: `جاري رفع الجزء ${chunkIndex + 1} من ${totalChunks} إلى الخادم...`,
        });
        if (chunkIndex === totalChunks - 1) {
          return { res, data };
        }
      }
      return { res: { ok: false, status: 500 }, data: {} };
    };

    if (!savedInFirestore) {
      onProgress?.({ percent: 15, loaded: 0, total: fileSize, speedText: "جاري الحفظ على الخادم..." });
    }
    try {
      const { res, data } = await attemptChunkedServerUpload();
      if (res.ok && data?.ok) {
        savedOnServer = true;
      } else if (res.status === 401) {
        serverErrorMsg = "يلزم تسجيل الدخول بحساب المشرف لرفع ملف PDF.";
      } else {
        serverErrorMsg = data?.error || `تعذر رفع ملف PDF إلى الخادم (HTTP ${res.status}).`;
      }
    } catch (netErr) {
      serverErrorMsg = netErr?.message || "تعذر الاتصال بالخادم لرفع ملف PDF — تحقق من الإنترنت.";
    }

    if (!savedInFirestore && !savedOnServer) {
      const details = [cloudErrorMsg, serverErrorMsg, firebaseErrorMsg, firestoreErrorMsg].filter(Boolean).join(" — ");
      const sizeHint =
        fileSize > MAX_FREE_FIRESTORE_PDF_BYTES
          ? " للكتب الكبيرة (أكبر من 15 ميجابايت)، اربط أحد الخوادم الخمسة من تبويب «التخزين» — أو الصق الرابط المباشر."
          : "";
      throw new Error((details || "تعذر رفع ملف PDF.") + sizeHint);
    }

    if (fileSize <= 30 * 1024 * 1024) {
      const cacheBuf = smallFileBuffer || (await file.arrayBuffer().catch(() => null));
      if (cacheBuf) await offlineDB.cachePdf(refUrl, cacheBuf, refUrl, safeFileName).catch(() => {});
    }
    onProgress?.({ percent: 100, loaded: fileSize, total: fileSize, speedText: "جاهز ✓" });
    return {
      file_url: refUrl,
      url: refUrl,
      status: "uploaded",
      verified: true,
      storage: savedInFirestore ? "firestore_chunks" : "server_disk",
      size: fileSize,
      warning: savedInFirestore
        ? undefined
        : cloudErrorMsg
        ? `تم الحفظ على الخادم بعد تعذر السحابة (${cloudErrorMsg.slice(0, 80)}).`
        : "تم حفظ PDF على الخادم المحلي. للكتب الدائمة الكبيرة مجاناً اربط أحد الخوادم الخمسة من تبويب «التخزين» أو الصق رابطاً مباشراً.",
    };
  }

  // Video files: try Free Cloud Pool before prompting for direct links
  if (file.type?.startsWith("video/") || /\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(file.name || "")) {
    onProgress?.({ percent: 5, loaded: 0, total: file.size || 0, speedText: "جاري تحضير الفيديو للرفع السحابي..." });
    const cloudVideo = await uploadFileViaFreeCloudProvider(file, "videos", onProgress, requestedProvider);
    if (cloudVideo?.file_url) {
      onProgress?.({ percent: 100, loaded: file.size || 0, total: file.size || 0, speedText: "تم رفع الفيديو ✓" });
      return {
        file_url: cloudVideo.file_url,
        url: cloudVideo.file_url,
        status: "uploaded",
        verified: true,
        storage: cloudVideo.storage,
        size: file.size,
      };
    }
    throw new Error(
      "لرفع ملفات الفيديو مباشرة من الجهاز مجاناً، فعّل أحد مزودي التخزين السحابي المجاني (Archive.org أو GitHub Releases أو Appwrite أو Supabase) في Render — أو الصق رابط YouTube أو Google Drive أو Archive.org."
    );
  }

  // Image files: try Free Cloud Pool for large covers if configured, otherwise compact to Data URL
  if (file.type?.startsWith("image/")) {
    if (file.size > 450 * 1024) {
      const cloudImg = await uploadFileViaFreeCloudProvider(file, "images", onProgress, requestedProvider);
      if (cloudImg?.file_url) {
        return { file_url: cloudImg.file_url, url: cloudImg.file_url, storage: cloudImg.storage };
      }
    }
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

  // Other files (custom fonts, etc.): try Free Cloud Pool first for large fonts, then Data URL
  const isFont = /\.(ttf|otf|woff2?)$/i.test(file.name || "") || file.type?.includes("font");
  if (isFont && file.size > 260 * 1024) {
    const cloudFont = await uploadFileViaFreeCloudProvider(file, "fonts", onProgress, requestedProvider);
    if (cloudFont?.file_url) {
      return { file_url: cloudFont.file_url, url: cloudFont.file_url, storage: cloudFont.storage };
    }
  }
  const dataUrl = await compressImageToDataUrl(file);
  if (dataUrl.length > 460000) {
    throw new Error(
      isFont
        ? "حجم ملف الخط يتجاوز ~320 كيلوبايت. لتخزين الخطوط الكبيرة مجاناً فعّل أحد مزودي السحابة في Render أو استخدم صيغة WOFF2 أصغر."
        : "حجم الملف كبير جداً للتخزين السحابي (الحد الأقصى ~320 كيلوبايت)، استخدم ملفاً أصغر أو فعّل التخزين السحابي المجاني"
    );
  }
  return { file_url: dataUrl, url: dataUrl };
}

// ─── YouTube Metadata Resolver ───────────────────────────────────────────────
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

// ─── Unified Firebase + Express App Client ───────────────────────────────────
export const appClient = {
  entities: entitiesProxy,

  async refreshCatalogBundle() {
    const prevTs = _bundleMemCache?.updatedAt || "";
    const res = await fetchFirestoreCatalogBundle({ force: true });
    if (res?.fromRemote && res.bundle) {
      const nextTs = res.bundle.updatedAt || "";
      if (typeof window !== "undefined" && (!prevTs || nextTs !== prevTs)) {
        for (const col of ["app_settings", "books", "videos", "video_channels", "social_channels"]) {
          window.dispatchEvent(new CustomEvent("dau_bundle_remote_updated", { detail: { entity: col } }));
        }
      }
      return { ok: true, changed: !prevTs || nextTs !== prevTs, updatedAt: nextTs };
    }
    return { ok: false, changed: false, updatedAt: prevTs };
  },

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
      if (patch && typeof patch.full_name === "string" && patch.full_name.trim()) {
        try {
          localStorage.setItem("dau_user_full_name", patch.full_name.trim());
          localStorage.setItem("dau_full_name", patch.full_name.trim());
        } catch {}
      }
      const current = readCurrentUserProfile();
      if (!current) {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("dau-profile-change"));
        }
        return { ...patch, updated_date: new Date().toISOString() };
      }
      const updated = {
        ...current,
        ...patch,
        updated_date: new Date().toISOString(),
      };
      writeCurrentUserProfile(updated);
      if (updated.id) {
        await UserEntity.update(updated.id, updated).catch(() => {});
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("dau-profile-change"));
      }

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
          // Never allow client-side self-escalation to admin role
          role: serverUser
            ? serverUser.role === "admin"
              ? "admin"
              : "user"
            : isOwnerEmail && auth.currentUser.emailVerified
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
      let existingToken = "";
      try {
        existingToken = String(localStorage.getItem("dau_session_token") || "").trim();
      } catch {}
      if (existingToken) {
        const urls = getApiCandidateUrls("/api/auth/logout");
        Promise.allSettled(
          urls.map((url) =>
            fetch(url, {
              method: "POST",
              headers: { Authorization: `Bearer ${existingToken}` },
              keepalive: true,
              signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(2500) : undefined,
            }).catch(() => null)
          )
        ).catch(() => {});
      }
      try {
        localStorage.setItem("dau_logged_out", "true");
        localStorage.removeItem(USER_PROFILE_KEY);
        localStorage.removeItem("dau_account_email");
        localStorage.removeItem("dau_full_name");
        localStorage.removeItem("dau_user_full_name");
        localStorage.removeItem("base44_access_token");
        localStorage.removeItem("token");
        localStorage.removeItem("dau_session_token");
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

    async requestPasswordReset(email) {
      const target = String(email || "").trim().toLowerCase();
      if (!target || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
        throw new Error("يرجى إدخال بريد إلكتروني صحيح");
      }
      await sendPasswordResetEmail(auth, target);
      return { ok: true, email: target };
    },

    hasFirebasePasswordProvider() {
      const u = auth.currentUser;
      if (!u || !Array.isArray(u.providerData)) return false;
      return u.providerData.some((p) => p?.providerId === "password");
    },

    async changePasswordWithFirebase(currentPassword, newPassword) {
      const u = auth.currentUser;
      if (!u || !u.email) {
        const err = new Error("يرجى تسجيل الدخول بحساب Firebase أولاً.");
        err.code = "auth/no-current-user";
        throw err;
      }
      const hasPw = Array.isArray(u.providerData) && u.providerData.some((p) => p?.providerId === "password");
      if (!hasPw) {
        const err = new Error("لا يملك هذا الحساب مزوّد كلمة مرور مفعّل في Firebase.");
        err.code = "auth/no-password-provider";
        throw err;
      }
      if (!currentPassword) {
        const err = new Error("يرجى إدخال كلمة المرور الحالية.");
        err.code = "auth/missing-current-password";
        throw err;
      }
      const credential = EmailAuthProvider.credential(u.email, currentPassword);
      await reauthenticateWithCredential(u, credential);
      await updatePassword(u, newPassword);
      return { ok: true, passwordUpdatedAt: new Date().toISOString() };
    },

    async signInWithVerifiedEmail(email, fullName, options = {}) {
      const normalized = truncStr(String(email || "").trim().toLowerCase(), 256);
      if (!normalized) return null;
      const providedToken = String(options?.sessionToken || "").trim();
      const storedToken = (() => {
        try { return String(localStorage.getItem("dau_session_token") || "").trim(); } catch { return ""; }
      })();
      const hasFirebaseVerifiedMatch =
        Boolean(auth.currentUser?.emailVerified) &&
        String(auth.currentUser?.email || "").trim().toLowerCase() === normalized;
      const hasServerTokenProof = Boolean(providedToken || options?.firebaseVerified || hasFirebaseVerifiedMatch || storedToken);
      if (!hasServerTokenProof) {
        throw new Error("UNVERIFIED_EMAIL_SIGNIN_BLOCKED");
      }
      if (providedToken) {
        try { localStorage.setItem("dau_session_token", providedToken); } catch {}
      }
      const current = readCurrentUserProfile() || {};
      const isSameEmail = String(current.email || "").trim().toLowerCase() === normalized;
      const now = new Date().toISOString();
      const fbUidMatches =
        auth.currentUser?.uid &&
        String(auth.currentUser.email || "").trim().toLowerCase() === normalized
          ? sanitizeId(auth.currentUser.uid, "usr")
          : "";
      const profileId =
        fbUidMatches ||
        (isSameEmail && current.id ? current.id : sanitizeId(`otp_${normalized}`, "usr"));
      const resolvedFullName = truncStr(
        fullName ||
          (isSameEmail ? current.full_name : "") ||
          localStorage.getItem("dau_full_name") ||
          normalized.split("@")[0] ||
          "DAR AL TAWHID User",
        200
      );
      try {
        localStorage.removeItem("dau_logged_out");
        localStorage.setItem("dau_account_email", normalized);
        localStorage.setItem("dau_full_name", resolvedFullName);
        localStorage.setItem(`email_verified_${normalized}`, "1");
      } catch {}
      const grantAdmin =
        isOwnerAddress(normalized) && (hasFirebaseVerifiedMatch || Boolean(providedToken));
      const profile = {
        ...(isSameEmail ? current : {}),
        id: profileId,
        uid: fbUidMatches || (isSameEmail && current.uid ? current.uid : profileId),
        email: normalized,
        full_name: resolvedFullName,
        role: grantAdmin ? "admin" : isSameEmail && current.role === "admin" && hasFirebaseVerifiedMatch ? "admin" : "user",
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
      const lang = (() => {
        try {
          return localStorage.getItem("dev_app_lang") || "ar";
        } catch {
          return "ar";
        }
      })();
      const authMsgs = {
        ar: {
          offline: "لا يوجد اتصال بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مرة أخرى.",
          closed: "تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.",
          network: "تعذر الاتصال بخادم مصادقة Google. يرجى التحقق من الشبكة والمحاولة مرة أخرى.",
          blocked: "تعذر فتح نافذة تسجيل الدخول عبر Google. يرجى السماح بالنوافذ المنبثقة والمحاولة مرة أخرى.",
          generic: "تعذر إتمام تسجيل الدخول عبر Google حالياً.",
        },
        en: {
          offline: "No internet connection right now. Please check your network and try again.",
          closed: "Sign-in window was closed before completing.",
          network: "Could not reach Google authentication server. Please check your connection and try again.",
          blocked: "Could not open the Google sign-in window. Please allow popups and try again.",
          generic: "Could not complete Google sign-in right now.",
        },
        fr: {
          offline: "Aucune connexion Internet actuellement. Veuillez vérifier votre réseau et réessayer.",
          closed: "La fenêtre de connexion a été fermée avant la fin.",
          network: "Impossible de joindre le serveur d'authentification Google. Vérifiez votre connexion.",
          blocked: "Impossible d'ouvrir la fenêtre Google. Veuillez autoriser les pop-ups et réessayer.",
          generic: "Impossible de terminer la connexion Google pour le moment.",
        },
        ur: {
          offline: "اس وقت انٹرنیٹ کنکشن دستیاب نہیں۔ براہ کرم نیٹ ورک چیک کریں اور دوبارہ کوشش کریں۔",
          closed: "مکمل ہونے سے پہلے سائن ان ونڈو بند کر دی گئی۔",
          network: "Google تصدیقی سرور سے رابطہ نہیں ہو سکا۔ براہ کرم انٹرنیٹ چیک کریں۔",
          blocked: "Google سائن ان ونڈو نہیں کھل سکی۔ براہ کرم پاپ اپس کی اجازت دیں اور دوبارہ کوشش کریں۔",
          generic: "اس وقت Google کے ذریعے سائن ان مکمل نہیں ہو سکا۔",
        },
        hi: {
          offline: "अभी इंटरनेट कनेक्शन नहीं है। कृपया नेटवर्क जांचें और पुनः प्रयास करें।",
          closed: "प्रक्रिया पूरी होने से पहले साइन-इन विंडो बंद कर दी गई।",
          network: "Google प्रमाणीकरण सर्वर से कनेक्ट नहीं हो सका। कृपया इंटरनेट जांचें।",
          blocked: "Google साइन-इन विंडो नहीं खुल सकी। कृपया पॉपअप की अनुमति दें और पुनः प्रयास करें।",
          generic: "अभी Google साइन-इन पूरा नहीं हो सका।",
        },
        tr: {
          offline: "Şu anda internet bağlantısı yok. Lütfen ağınızı kontrol edip tekrar deneyin.",
          closed: "Giriş penceresi işlem tamamlanmadan kapatıldı.",
          network: "Google kimlik doğrulama sunucusuna ulaşılamadı. Bağlantınızı kontrol edin.",
          blocked: "Google giriş penceresi açılamadı. Lütfen açılır pencerelere izin verip tekrar deneyin.",
          generic: "Google ile giriş şu anda tamamlanamadı.",
        },
      };
      const m = authMsgs[lang] || authMsgs.ar;

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        const err = new Error(m.offline);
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
        result = await signInWithPopup(auth, basicGoogleProvider, browserPopupRedirectResolver);
      } catch (error) {
        const code = error?.code || "";
        if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
          const err = new Error(m.closed);
          err.code = "POPUP_CLOSED";
          throw err;
        }
        if (code === "auth/network-request-failed") {
          const err = new Error(m.network);
          err.code = "NETWORK_ERROR";
          throw err;
        }
        if (
          code === "auth/unauthorized-domain" ||
          code === "auth/operation-not-supported-in-this-environment" ||
          code === "auth/popup-blocked"
        ) {
          const inIframe = typeof window !== "undefined" && window.self !== window.top;
          const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
          const inWebView = /;\s*wv\)/i.test(ua) || (typeof window !== "undefined" && Boolean(window.Capacitor?.isNativePlatform?.()));
          if (!inIframe && !inWebView && code === "auth/popup-blocked") {
            try {
              markRedirectSignInPending("google");
              await signInWithRedirect(auth, basicGoogleProvider, browserPopupRedirectResolver);
              return null;
            } catch {}
          }
          const err = new Error(m.blocked);
          err.code = "WEBVIEW_GOOGLE_BLOCKED";
          throw err;
        }
        const err = new Error(m.generic);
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
          localStorage.setItem("dau_user_full_name", fbUser.displayName);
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
      await exchangeFirebaseTokenForServerSession(fbUser, true).catch(() => {});
      return await this.signInWithVerifiedEmail(fbUser.email, fbUser.displayName, {
        firebaseVerified: Boolean(fbUser.emailVerified),
      });
    },

    async redirectToLogin() {
      if (typeof window !== "undefined") {
        window.location.href = "/login";
      }
      return null;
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
        const fbUser = auth.currentUser;
        const targetEmail = String(
          payload?.email || user?.email || fbUser?.email || ""
        )
          .trim()
          .toLowerCase();

        if (targetEmail) {
          try {
            const accs = await AccountDataEntity.filter({ account_email: targetEmail });
            for (const a of accs) {
              await AccountDataEntity.delete(a.id);
            }
          } catch {}
        }

        let firebaseDeleted = false;
        let requiresRecentLogin = false;
        let firebaseDeleteError = "";
        const firestoreDeleteErrors = [];

        if (fbUser && isVerifiedUser() && navigator.onLine) {
          const uid = fbUser.uid;
          if (canAttemptFirestoreRead() && canAttemptFirestoreWrite()) {
            const deleteOwnedCollection = async (colName) => {
              try {
                const q = query(collection(db, colName), where("ownerUid", "==", uid));
                const snap = await getDocs(q);
                for (const d of snap.docs) {
                  try {
                    await deleteDoc(doc(db, colName, d.id));
                  } catch (err) {
                    firestoreDeleteErrors.push(`${colName}/${d.id}: ${err?.code || err?.message || "delete_failed"}`);
                    if (isQuotaExceededError(err)) {
                      markWriteQuotaExhausted();
                      return;
                    }
                  }
                }
              } catch (err) {
                firestoreDeleteErrors.push(`${colName}: ${err?.code || err?.message || "list_failed"}`);
                if (isQuotaExceededError(err)) {
                  markReadQuotaExhausted();
                }
              }
            };

            await deleteOwnedCollection("account_data");
            await deleteOwnedCollection("favorites");

            try {
              await deleteDoc(doc(db, "users", uid));
            } catch (err) {
              firestoreDeleteErrors.push(`users/${uid}: ${err?.code || err?.message || "delete_failed"}`);
              if (isQuotaExceededError(err)) {
                markWriteQuotaExhausted();
              }
            }
          } else {
            firestoreDeleteErrors.push("firestore_quota_or_offline");
          }
        }

        if (fbUser) {
          try {
            await deleteUser(fbUser);
            firebaseDeleted = true;
          } catch (err) {
            if (err?.code === "auth/requires-recent-login") {
              requiresRecentLogin = true;
            } else {
              firebaseDeleteError = String(err?.code || err?.message || "firebase_delete_failed");
            }
          }
        }

        const completeOk = !firebaseDeleteError && firestoreDeleteErrors.length === 0;
        return {
          data: {
            ok: completeOk,
            firebaseDeleted,
            requiresRecentLogin,
            firestoreDeleteErrors,
            firebaseDeleteError,
          },
        };
      }

      return { data: { ok: true } };
    },
  },
};
