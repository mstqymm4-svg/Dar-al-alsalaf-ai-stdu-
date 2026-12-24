// Base URL of the backend that serves /api/send-otp, /api/verify-otp,
// /api/catalog-store/*, /api/book-pdf/*, /api/upload-pdf, etc.
//
// - In standard web browsers and Android TWA (Trusted Web Activity), requests
//   strictly stay same-origin ("") or use explicit VITE_API_BASE_URL.
//   Production/TWA traffic must NEVER fall back to development endpoints.
// - Inside a Capacitor / Android WebView build (where window.location.origin
//   is "https://localhost", "http://localhost", or "capacitor://localhost"),
//   requests target the configured production backend URL.

const DEFAULT_REMOTE_API =
  "https://dar-al-tawed.onrender.com";

function detectCapacitorNative() {
  if (typeof window === "undefined") return false;
  try {
    if (window.Capacitor && typeof window.Capacitor.isNativePlatform === "function") {
      if (window.Capacitor.isNativePlatform()) return true;
    }
    const { protocol, hostname, port } = window.location || {};
    if (protocol === "capacitor:" || protocol === "file:") return true;
    // Capacitor 5+ Android uses https://localhost (with no port) by default
    if ((hostname === "localhost" || hostname === "127.0.0.1") && !port) {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

const rawEnvBase =
  (typeof import.meta !== "undefined" &&
    import.meta.env &&
    (import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_BACKEND_URL)) ||
  "";

// Ignore relative placeholder values like "/" so native Android builds always use DEFAULT_REMOTE_API
const envBase = /^https?:\/\//i.test(String(rawEnvBase).trim())
  ? String(rawEnvBase).trim().replace(/\/+$/, "")
  : "";

export const IS_NATIVE_APP = detectCapacitorNative();

export const API_BASE = (
  envBase || (IS_NATIVE_APP ? DEFAULT_REMOTE_API : "")
).replace(/\/+$/, "");

export function apiUrl(path) {
  if (!path) return API_BASE;
  if (/^https?:\/\//i.test(path)) return path;
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE}${cleanPath}`;
}

export function getApiCandidateUrls(path) {
  const cleanPath = !path ? "" : path.startsWith("/") ? path : `/${path}`;
  if (IS_NATIVE_APP) {
    const bases = Array.from(new Set([API_BASE, DEFAULT_REMOTE_API].filter(Boolean)));
    return bases.map((b) => `${String(b).replace(/\/+$/, "")}${cleanPath}`);
  }
  // Web & Android TWA: strictly same-origin (or explicit envBase), never cross-origin dev fallback
  const webBase = API_BASE || "";
  return [`${webBase.replace(/\/+$/, "")}${cleanPath}`];
}

export function getSessionToken() {
  try {
    if (typeof localStorage !== "undefined") {
      return localStorage.getItem("dau_session_token") || "";
    }
  } catch {}
  return "";
}

export function getDeviceSessionId() {
  try {
    if (typeof localStorage !== "undefined") {
      return localStorage.getItem("dau_device_session_id") || "";
    }
  } catch {}
  return "";
}

export function getAuthHeaders(extraHeaders = {}) {
  const headers = { ...extraHeaders };
  const token = getSessionToken();
  if (token) {
    headers["X-Session-Token"] = token;
  }
  const deviceSessionId = getDeviceSessionId();
  if (deviceSessionId) {
    headers["X-Device-Session-Id"] = deviceSessionId;
  }
  return headers;
}

/**
 * Resilient JSON fetch for API endpoints.
 * Uses strict same-origin on Web/TWA to avoid dev/prod cross-contamination
 * and fast timeout handling on mobile networks.
 */
export async function fetchApiJson(path, options = {}, timeoutMs = 12000) {
  let cleanPath = path.startsWith("/") ? path : `/${path}`;
  if (cleanPath === "/send-otp") cleanPath = "/api/send-otp";
  else if (cleanPath === "/verify-otp") cleanPath = "/api/verify-otp";
  else if (cleanPath === "/send-contact-message") cleanPath = "/api/send-contact-message";

  const candidateUrls = getApiCandidateUrls(cleanPath);
  const effectiveTimeoutMs = IS_NATIVE_APP
    ? Math.max(timeoutMs, 65000)
    : Math.max(timeoutMs, 25000);

  const attemptFetch = async (url) => {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), effectiveTimeoutMs) : null;
    try {
      const mergedHeaders = getAuthHeaders(options.headers || {});
      const res = await fetch(url, {
        ...options,
        headers: mergedHeaders,
        signal: controller ? controller.signal : undefined,
      });
      if (timer) clearTimeout(timer);
      const contentType = (res.headers.get("content-type") || "").toLowerCase();
      if (!contentType.includes("application/json")) {
        return { retryable: res.status === 502 || res.status === 503 || res.status === 504, error: new Error(`NON_JSON_RESPONSE_${res.status}`) };
      }
      const data = await res.json();
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      if (timer) clearTimeout(timer);
      return { retryable: false, error: err };
    }
  };

  let lastError = null;
  for (const url of candidateUrls) {
    let result = await attemptFetch(url);
    if (result.retryable) {
      // Wait briefly for Render free-tier cold-start wake-up and retry once
      await new Promise((r) => setTimeout(r, 4000));
      result = await attemptFetch(url);
    }
    if (!result.error) {
      return { ok: result.ok, status: result.status, data: result.data };
    }
    lastError = result.error;
  }
  throw lastError || new Error("SERVER_UNREACHABLE");
}

const LOCAL_OTP_STORAGE_KEY = "dau_local_otp_store_v1";

// Purge any legacy client-side OTP store so no local codes ever exist
try {
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem(LOCAL_OTP_STORAGE_KEY);
  }
} catch {}

export function issueLocalFallbackOtp() {
  return "";
}

export function verifyLocalFallbackOtp() {
  return { valid: false };
}
