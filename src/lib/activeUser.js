/**
 * activeUser — the single account email that ties together everything
 * user-related: book favorites, video favorites and offline downloads.
 * Defaults to the signed-in platform user's email until changed in Settings.
 */
import { appClient } from "@/api/appClient";

const EMAIL_KEY = "dau_account_email";

export function getAccountEmail(user = null) {
  try {
    if (localStorage.getItem("dau_logged_out") === "true") {
      return "";
    }
    const stored = (localStorage.getItem(EMAIL_KEY) || "").trim().toLowerCase();
    if (stored && stored !== "guest@local") return stored;
    if (user?.email && user.email !== "guest@local") {
      return String(user.email).trim().toLowerCase();
    }
    return "";
  } catch {
    return "";
  }
}

export async function getActiveUser() {
  try {
    const u = await appClient.auth.me();
    if (u && u.email) return u;
  } catch {}
  const fallbackEmail = getAccountEmail();
  return fallbackEmail ? { email: fallbackEmail, full_name: "مستخدم" } : null;
}

export function setAccountEmail(email) {
  try {
    const norm = (email || "").trim().toLowerCase();
    localStorage.setItem(EMAIL_KEY, norm);
    if (norm) {
      localStorage.removeItem("dau_logged_out");
    }
  } catch {}
}

// ── Offline downloads registry (per account email) ──
const DL_KEY = (email) => `dau_downloads_${email || "guest@local"}`;

export function getDownloadedBookIds(email) {
  try {
    const key = DL_KEY(email);
    const list = JSON.parse(localStorage.getItem(key) || "[]");
    if (Array.isArray(list) && list.length > 0) return list;
    if (email && email !== "guest@local") {
      return JSON.parse(localStorage.getItem(DL_KEY("guest@local")) || "[]");
    }
    return [];
  } catch {
    return [];
  }
}

export function addDownloadedBookId(email, bookId) {
  if (!bookId) return;
  try {
    const ids = getDownloadedBookIds(email);
    if (!ids.includes(bookId)) {
      localStorage.setItem(DL_KEY(email), JSON.stringify([...ids, bookId]));
    }
  } catch {}
}

// ── Video favorites (per account email, falls back to legacy key) ──
const VF_KEY = (email) => `video_favorites_${email || "guest@local"}`;

export function getVideoFavIds(email) {
  try {
    const raw = localStorage.getItem(VF_KEY(email));
    if (raw !== null) return JSON.parse(raw);
    return JSON.parse(localStorage.getItem("video_favorites") || "[]");
  } catch { return []; }
}

export function setVideoFavIds(email, ids) {
  try { localStorage.setItem(VF_KEY(email), JSON.stringify(ids)); } catch {}
}

// ── Profile avatar (per account email, with local device fallback) ──
const AVATAR_KEY = (email) => `dau_avatar_${email || "local"}`;

export function getAvatarUrl(email) {
  try {
    if (email && email !== "guest@local") {
      const byEmail = localStorage.getItem(AVATAR_KEY(email));
      if (byEmail) return byEmail;
    }
    return localStorage.getItem("dau_avatar_local") || "";
  } catch {
    return "";
  }
}

export function setAvatarUrl(email, url) {
  if (!url) return;
  try {
    if (email && email !== "guest@local") {
      localStorage.setItem(AVATAR_KEY(email), url);
    }
    localStorage.setItem("dau_avatar_local", url);
  } catch {}
}

// ── Profile cover image (per account email, defaults to the geometric visual identity) ──
export const DEFAULT_PROFILE_COVER = "/assets/default-cover.jpg";
const COVER_KEY = (email) => `dau_cover_${email || "local"}`;
const REMOVED_LEGACY_COVER_SUBSTR = "1796475533623_13db7e7c";

function normalizeCoverUrl(url) {
  if (!url || String(url).includes(REMOVED_LEGACY_COVER_SUBSTR)) {
    return "";
  }
  return url;
}

export function getCoverUrl(email) {
  try {
    if (email && email !== "guest@local") {
      const byEmail = normalizeCoverUrl(localStorage.getItem(COVER_KEY(email)));
      if (byEmail) return byEmail;
    }
    return normalizeCoverUrl(localStorage.getItem("dau_cover_local")) || DEFAULT_PROFILE_COVER;
  } catch {
    return DEFAULT_PROFILE_COVER;
  }
}

export function setCoverUrl(email, url) {
  if (!url) return;
  try {
    if (email && email !== "guest@local") {
      localStorage.setItem(COVER_KEY(email), url);
    }
    localStorage.setItem("dau_cover_local", url);
  } catch {}
}

export function resetCoverUrl(email) {
  try {
    if (email && email !== "guest@local") {
      localStorage.removeItem(COVER_KEY(email));
    }
    localStorage.removeItem("dau_cover_local");
  } catch {}
  return DEFAULT_PROFILE_COVER;
}

// ── Watched videos history (per account email) ──
const WATCHED_KEY = (email) => `dau_watched_${email || "guest@local"}`;

export function getWatchedVideoIds(email) {
  try {
    const raw = localStorage.getItem(WATCHED_KEY(email));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
    if (email && email !== "guest@local") {
      return JSON.parse(localStorage.getItem(WATCHED_KEY("guest@local")) || "[]");
    }
    return [];
  } catch {
    return [];
  }
}

export function markVideoWatched(email, videoId) {
  if (!videoId) return;
  try {
    const ids = getWatchedVideoIds(email);
    if (!ids.includes(videoId)) {
      localStorage.setItem(WATCHED_KEY(email), JSON.stringify([...ids, videoId]));
    }
    localStorage.setItem(`dau_watched_ts_${videoId}`, String(Date.now()));
  } catch {}
}