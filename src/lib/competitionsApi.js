import { auth } from "@/lib/firebaseApp";
import { apiUrl, getAuthHeaders as getSessionHeaders } from "@/lib/apiBase";

const BASE = "/api/competitions";
let _sessionExchangePromise = null;

export async function ensureCompetitionSession(forceRefresh = false) {
  try {
    const existing =
      typeof localStorage !== "undefined" ? localStorage.getItem("dau_session_token") || "" : "";
    if (existing && !forceRefresh) return existing;

    const user = auth?.currentUser;
    if (!user || typeof user.getIdToken !== "function") return existing;

    if (!_sessionExchangePromise) {
      _sessionExchangePromise = (async () => {
        try {
          const idToken = await user.getIdToken(forceRefresh);
          if (!idToken) return "";
          const res = await fetch(apiUrl("/api/auth/exchange-firebase-token"), {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ idToken }),
            credentials: "include",
          });
          if (!res.ok) return "";
          const json = await res.json().catch(() => null);
          if (json?.ok && json?.sessionToken) {
            try {
              localStorage.setItem("dau_session_token", json.sessionToken);
            } catch {
              // ignore storage errors
            }
            return json.sessionToken;
          }
          return "";
        } catch {
          return "";
        } finally {
          _sessionExchangePromise = null;
        }
      })();
    }
    return await _sessionExchangePromise;
  } catch {
    return "";
  }
}

async function getAuthHeaders(extra = {}) {
  const headers = getSessionHeaders({ "Content-Type": "application/json", ...extra });
  try {
    const user = auth?.currentUser;
    if (user) {
      if (!headers["X-Session-Token"]) {
        const refreshed = await ensureCompetitionSession(false);
        if (refreshed) headers["X-Session-Token"] = refreshed;
      }
      const token = await user.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Public endpoints proceed without Authorization header
  }
  return headers;
}

async function request(path, { method = "GET", body, idempotencyKey, _retried = false } = {}) {
  const headers = await getAuthHeaders(
    idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}
  );
  const res = await fetch(apiUrl(`${BASE}${path}`), {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: "include",
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (res.status === 401 && !_retried && auth?.currentUser) {
    const refreshed = await ensureCompetitionSession(true);
    if (refreshed) {
      return request(path, { method, body, idempotencyKey, _retried: true });
    }
  }
  if (!res.ok || (json && json.ok === false)) {
    const err = new Error(json?.error || `تعذر إتمام الطلب (${res.status})`);
    err.status = res.status;
    err.data = json;
    throw err;
  }
  return json;
}

export function normalizeNumericText(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[\u2212\u2013\u2014]/g, "-")
    .replace(/[٬\u066C\s]+/g, "")
    .replace(/\u066B/g, ".")
    .trim();
}

export function parseCoordinatePair(raw) {
  if (typeof raw !== "string") return null;
  const ascii = raw
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[\u2212\u2013\u2014]/g, "-")
    .replace(/\u066B/g, ".")
    .trim();
  const match = ascii.match(/^(-?\d+(?:\.\d+)?)\s*[,،\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat: match[1], lng: match[2] };
}

export function parseMapLocationInput(raw) {
  const text = String(raw || "").trim();
  if (!text) return null;

  const pair = parseCoordinatePair(text);
  if (pair) {
    return { lat: Number(pair.lat), lng: Number(pair.lng) };
  }

  if (/^https?:\/\//i.test(text)) {
    let decoded = text;
    try {
      decoded = decodeURIComponent(text);
    } catch {}
    const patterns = [
      /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
      /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
      /[?&](?:q|ll|query|destination|center|sll)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/i,
      /[?&]mlat=(-?\d{1,2}\.\d+)[^#]*[?&]mlon=(-?\d{1,3}\.\d+)/i,
      /#map=\d+\/(-?\d{1,2}\.\d+)\/(-?\d{1,3}\.\d+)/,
    ];
    for (const re of patterns) {
      const m = decoded.match(re);
      if (m) {
        const lat = Number(m[1]);
        const lng = Number(m[2]);
        if (
          Number.isFinite(lat) &&
          Number.isFinite(lng) &&
          lat >= -90 &&
          lat <= 90 &&
          lng >= -180 &&
          lng <= 180
        ) {
          return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
        }
      }
    }
    if (/maps\.app\.goo\.gl|goo\.gl\/maps|google\.[a-z.]+\/maps|maps\.apple\.com|openstreetmap\.org/i.test(text)) {
      return { needsServerResolve: true, url: text };
    }
  }

  return null;
}

export function normalizeCoordinateValue(raw) {
  const s = normalizeNumericText(raw).replace(/,/g, ".");
  if (!s) return NaN;
  return Number(s);
}

export function normalizeUrlInput(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.startsWith("/") && !s.startsWith("//")) return s;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(s)) return `https://${s}`;
  return s;
}

export function safeLocalDatetimeToIso(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function qs(params = {}) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export function makeIdempotencyKey() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, "");
  }
  return `k_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

// ── Labels & Formatting Helpers ────────────────────────────────────────────
export const MODE_LABELS = {
  remote: "عن بُعد",
  in_person: "حضوري",
};

export const STATUS_LABELS = {
  draft: "مسودة",
  published: "منشورة",
  registration_open: "التسجيل مفتوح",
  registration_closed: "التسجيل مغلق",
  ongoing: "جارية حالياً",
  completed: "مكتملة",
  cancelled: "ملغاة",
  archived: "مؤرشفة",
};

export const REGISTRATION_STATUS_LABELS = {
  pending: "قيد المراجعة",
  approved: "مقبول",
  rejected: "مرفوض",
  cancelled: "ملغى",
};

export const ATTENDANCE_STATUS_LABELS = {
  present: "حاضر",
  absent: "غائب",
};

export const ROLE_LABELS = {
  system_admin: "مدير النظام",
  competitions_manager: "مدير المسابقات",
  organizer: "منظم",
  venue_supervisor: "مشرف موقع",
  data_reviewer: "مراجع بيانات",
};

export const NOTIFICATION_TYPE_LABELS = {
  new_competition: "مسابقة جديدة",
  registration_open: "فتح التسجيل",
  registration_confirmed: "تأكيد التسجيل",
  registration_rejected: "رفض التسجيل",
  registration_cancelled: "إلغاء التسجيل",
  reminder: "تذكير بالموعد",
  rescheduled: "تعديل الموعد",
  cancelled: "إلغاء مسابقة",
  participation_instructions: "تعليمات المشاركة",
  results_announced: "إعلان النتائج",
  competition_ended: "انتهاء المسابقة",
  announcement: "إعلان عام",
};

export function formatArabicDate(iso, withTime = false) {
  if (!iso) return "غير محدد";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "غير محدد";
  try {
    return d.toLocaleDateString("ar-SA", {
      year: "numeric",
      month: "short",
      day: "numeric",
      ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    });
  } catch {
    return d.toISOString().slice(0, withTime ? 16 : 10);
  }
}

export function getGoogleMapsDirectionsUrl(lat, lng, label = "") {
  const safeLat = Number(lat);
  const safeLng = Number(lng);
  if (!Number.isFinite(safeLat) || !Number.isFinite(safeLng)) return "#";
  const query = encodeURIComponent(`${safeLat},${safeLng}`);
  return `https://www.google.com/maps/dir/?api=1&destination=${query}${
    label ? `&destination_place_id=` : ""
  }`;
}

export function toDatetimeLocalValue(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

// ── Public & Participant API ───────────────────────────────────────────────
export const competitionsApi = {
  getMeta: () => request("/meta"),
  list: (params) => request(`/list${qs(params)}`),
  getVenues: () => request("/venues"),
  getById: (id) => request(`/${encodeURIComponent(id)}`),
  register: (id, payload, idempotencyKey) =>
    request(`/${encodeURIComponent(id)}/register`, {
      method: "POST",
      body: payload,
      idempotencyKey: idempotencyKey || makeIdempotencyKey(),
    }),
  cancelRegistration: (id) =>
    request(`/${encodeURIComponent(id)}/cancel-registration`, { method: "POST" }),
  getMyHistory: () => request("/history/me"),
  getMyCertificates: () => request("/certificates/me"),
  verifyCertificate: (code) => request(`/certificates/verify/${encodeURIComponent(code)}`),
  getMyNotifications: () => request("/notifications/me"),
  markNotificationRead: (id) =>
    request(`/notifications/${encodeURIComponent(id)}/read`, { method: "POST" }),

  // ── Admin / Staff RBAC API ───────────────────────────────────────────────
  admin: {
    getMyRole: () => request("/admin/me-role"),
    getOverview: () => request("/admin/overview"),
    listCompetitions: (params) => request(`/admin/competitions${qs(params)}`),
    createCompetition: (payload, idempotencyKey) =>
      request("/admin/competitions", {
        method: "POST",
        body: payload,
        idempotencyKey: idempotencyKey || makeIdempotencyKey(),
      }),
    updateCompetition: (id, payload) =>
      request(`/admin/competitions/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: payload,
      }),
    updateStatus: (id, status, reason = "") =>
      request(`/admin/competitions/${encodeURIComponent(id)}/status`, {
        method: "POST",
        body: { status, reason },
      }),
    deleteCompetition: (id, mode = "delete") =>
      request(
        `/admin/competitions/${encodeURIComponent(id)}${mode === "archive" ? "?mode=archive" : ""}`,
        { method: "DELETE" }
      ),
    listCategories: () => request("/admin/categories"),
    createCategory: (payload) =>
      request("/admin/categories", { method: "POST", body: payload }),
    listVenues: (params) => request(`/admin/venues${qs(params)}`),
    createVenue: (payload) => request("/admin/venues", { method: "POST", body: payload }),
    updateVenue: (id, payload) =>
      request(`/admin/venues/${encodeURIComponent(id)}`, { method: "PUT", body: payload }),
    deleteVenue: (id) =>
      request(`/admin/venues/${encodeURIComponent(id)}`, { method: "DELETE" }),
    geocode: (q) => request(`/admin/geocode${qs({ q })}`),
    reverseGeocode: (lat, lng) => request(`/admin/reverse-geocode${qs({ lat, lng })}`),
    resolveMapLink: (url) =>
      request("/admin/resolve-map-link", { method: "POST", body: { url } }),
    listRegistrations: (params) => request(`/admin/registrations${qs(params)}`),
    reviewRegistration: (id, status, reason = "") =>
      request(`/admin/registrations/${encodeURIComponent(id)}/review`, {
        method: "POST",
        body: { status, reason },
      }),
    getParticipantHistory: (userKey) =>
      request(`/admin/participants/${encodeURIComponent(userKey)}/history`),
    getAttendance: (params) => request(`/admin/attendance${qs(params)}`),
    markAttendance: (payload) =>
      request("/admin/attendance/mark", { method: "POST", body: payload }),
    checkInQr: (competitionId, code) =>
      request("/admin/attendance/check-in-qr", {
        method: "POST",
        body: { competitionId, code },
      }),
    listRoles: () => request("/admin/roles"),
    assignRole: (payload) => request("/admin/roles", { method: "POST", body: payload }),
    revokeRole: (id) =>
      request(`/admin/roles/${encodeURIComponent(id)}`, { method: "DELETE" }),
    getReports: (params) => request(`/admin/reports${qs(params)}`),
    listAwards: (params) => request(`/admin/awards${qs(params)}`),
    createAward: (payload) => request("/admin/awards", { method: "POST", body: payload }),
    assignWinner: (awardId, payload) =>
      request(`/admin/awards/${encodeURIComponent(awardId)}/assign-winner`, {
        method: "POST",
        body: payload,
      }),
    deleteAward: (id) =>
      request(`/admin/awards/${encodeURIComponent(id)}`, { method: "DELETE" }),
    listCertificates: (params) => request(`/admin/certificates${qs(params)}`),
    issueCertificate: (payload) =>
      request("/admin/certificates/issue", { method: "POST", body: payload }),
    revokeCertificate: (id, reason) =>
      request(`/admin/certificates/${encodeURIComponent(id)}/revoke`, {
        method: "POST",
        body: { reason },
      }),
    listNotifications: (params) => request(`/admin/notifications${qs(params)}`),
    createNotification: (payload) =>
      request("/admin/notifications", { method: "POST", body: payload }),
    getSettings: () => request("/admin/settings"),
    updateSettings: (payload) =>
      request("/admin/settings", { method: "PUT", body: payload }),
    listAuditLogs: (params) => request(`/admin/audit-logs${qs(params)}`),
  },
};
