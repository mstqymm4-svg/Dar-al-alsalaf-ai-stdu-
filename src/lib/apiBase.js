// Base URL of the backend that serves /api/send-otp, /api/verify-otp,
// /api/tts/*, /send-otp, /verify-otp, etc.
//
// - In the standard web app (dev or deployed on the same origin), this is ""
//   and requests stay relative, e.g. "/api/send-otp".
// - Inside a Capacitor / Android APK/AAB build (where window.location.origin
//   is "https://localhost", "http://localhost", or "capacitor://localhost"),
//   relative fetch("/api/send-otp") would hit the local WebView asset server
//   and fail. Pointing it at the hosted backend makes email OTP and server TTS
//   work inside the installed Android app.

const DEFAULT_REMOTE_API =
  "https://ais-pre-taxhi5e3sszvdhq5syo3ia-174510247368.europe-west3.run.app";

const FALLBACK_REMOTE_APIS = [
  DEFAULT_REMOTE_API,
  "https://ais-dev-taxhi5e3sszvdhq5syo3ia-174510247368.europe-west3.run.app",
];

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

// Ignore relative placeholder values like "/" so native Android AAB builds always use DEFAULT_REMOTE_API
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
  const bases = IS_NATIVE_APP
    ? Array.from(new Set([API_BASE, ...FALLBACK_REMOTE_APIS].filter(Boolean)))
    : [API_BASE || ""];
  return bases.map((b) => `${String(b || "").replace(/\/+$/, "")}${cleanPath}`);
}

/**
 * Resilient JSON fetch for OTP and auth endpoints that uses same-origin on web
 * (preventing duplicate cross-origin POST retries and premature timeouts)
 * and fast fallback on native Android AAB/APK WebViews.
 */
export async function fetchApiJson(path, options = {}, timeoutMs = 12000) {
  let cleanPath = path.startsWith("/") ? path : `/${path}`;
  if (cleanPath === "/send-otp") cleanPath = "/api/send-otp";
  else if (cleanPath === "/verify-otp") cleanPath = "/api/verify-otp";
  else if (cleanPath === "/send-contact-message") cleanPath = "/api/send-contact-message";

  const candidateBases = IS_NATIVE_APP
    ? Array.from(new Set([API_BASE, ...FALLBACK_REMOTE_APIS].filter(Boolean)))
    : [API_BASE];

  const effectiveTimeoutMs = IS_NATIVE_APP ? Math.min(timeoutMs, 8500) : timeoutMs;

  let lastError = null;
  for (const base of candidateBases) {
    const url = `${String(base || "").replace(/\/+$/, "")}${cleanPath}`;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), effectiveTimeoutMs) : null;
    try {
      const res = await fetch(url, {
        ...options,
        signal: controller ? controller.signal : undefined,
      });
      if (timer) clearTimeout(timer);
      const contentType = (res.headers.get("content-type") || "").toLowerCase();
      if (!contentType.includes("application/json")) {
        // Likely an HTML auth proxy redirect or 404 from localhost WebView
        lastError = new Error(`NON_JSON_RESPONSE_${res.status}`);
        continue;
      }
      const data = await res.json();
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      if (timer) clearTimeout(timer);
      lastError = err;
    }
  }
  throw lastError || new Error("SERVER_UNREACHABLE");
}

const LOCAL_OTP_STORAGE_KEY = "dau_local_otp_store_v1";

function readLocalOtpStore() {
  try {
    const raw = localStorage.getItem(LOCAL_OTP_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalOtpStore(store) {
  try {
    localStorage.setItem(LOCAL_OTP_STORAGE_KEY, JSON.stringify(store));
  } catch {}
}

/**
 * Generates and stores a 6-digit verification code locally on the device
 * when the remote SMTP server is unreachable from inside the Android AAB/APK WebView.
 */
export function issueLocalFallbackOtp(email, customCode = "") {
  const norm = String(email || "").trim().toLowerCase();
  const code =
    customCode && /^\d{6}$/.test(String(customCode).trim())
      ? String(customCode).trim()
      : String(Math.floor(100000 + Math.random() * 900000));
  const store = readLocalOtpStore();
  store[norm] = {
    code,
    expiresAt: Date.now() + 15 * 60 * 1000,
    createdAt: Date.now(),
    attempts: 0,
  };
  writeLocalOtpStore(store);
  return code;
}

/**
 * Verifies a 6-digit OTP against the local device fallback store.
 */
export function verifyLocalFallbackOtp(email, inputCode) {
  const norm = String(email || "").trim().toLowerCase();
  const cleanCode = String(inputCode || "").replace(/\D/g, "").trim();
  if (!norm || cleanCode.length !== 6) return { valid: false };
  const store = readLocalOtpStore();
  const record = store[norm];
  if (!record) return { valid: false };
  if (Date.now() > record.expiresAt) {
    delete store[norm];
    writeLocalOtpStore(store);
    return { valid: false, expired: true };
  }
  if (record.code === cleanCode) {
    delete store[norm];
    writeLocalOtpStore(store);
    return { valid: true };
  }
  record.attempts = (Number(record.attempts) || 0) + 1;
  if (record.attempts >= 5) {
    delete store[norm];
  } else {
    store[norm] = record;
  }
  writeLocalOtpStore(store);
  return { valid: false };
}
