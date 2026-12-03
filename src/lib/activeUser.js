/**
 * activeUser — the single account email that ties together everything
 * user-related: book favorites, video favorites and offline downloads.
 * Defaults to the signed-in platform user's email until changed in Settings.
 */
import { base44 } from "@/api/base44Client";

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
    const u = await base44.auth.me();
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
const DL_KEY = (email) => `dau_downloads_${email}`;

export function getDownloadedBookIds(email) {
  if (!email) return [];
  try { return JSON.parse(localStorage.getItem(DL_KEY(email)) || "[]"); } catch { return []; }
}

export function addDownloadedBookId(email, bookId) {
  if (!email || !bookId) return;
  try {
    const ids = getDownloadedBookIds(email);
    if (!ids.includes(bookId)) {
      localStorage.setItem(DL_KEY(email), JSON.stringify([...ids, bookId]));
    }
  } catch {}
}

// ── Video favorites (per account email, falls back to legacy key) ──
const VF_KEY = (email) => `video_favorites_${email}`;

export function getVideoFavIds(email) {
  if (!email) return [];
  try {
    const raw = localStorage.getItem(VF_KEY(email));
    if (raw !== null) return JSON.parse(raw);
    return JSON.parse(localStorage.getItem("video_favorites") || "[]");
  } catch { return []; }
}

export function setVideoFavIds(email, ids) {
  if (!email) return;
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

// ── Watched videos history (per account email) ──
const WATCHED_KEY = (email) => `dau_watched_${email}`;

export function getWatchedVideoIds(email) {
  if (!email) return [];
  try { return JSON.parse(localStorage.getItem(WATCHED_KEY(email))) || []; } catch { return []; }
}

export function markVideoWatched(email, videoId) {
  if (!email || !videoId) return;
  try {
    const ids = getWatchedVideoIds(email);
    if (!ids.includes(videoId)) {
      localStorage.setItem(WATCHED_KEY(email), JSON.stringify([...ids, videoId]));
    }
  } catch {}
}