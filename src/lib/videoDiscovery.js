// ─────────────────────────────────────────────────────────────────────────────
// DAR AL TAWHID – Intelligent Video & Shorts Discovery Engine
// Provides session-stable randomized discovery ordering, deduplication,
// watched-video deprioritization, pagination helpers, and navigation state.
// ─────────────────────────────────────────────────────────────────────────────

import { extractVideoId } from "./youtubeMeta.js";

const SEED_STORAGE_KEY = "dau_video_discovery_seed_v2";
const LAST_SHORT_STORAGE_KEY = "dau_last_active_short_id_v1";
const SCROLL_Y_STORAGE_KEY = "dau_videos_scroll_y_v1";

/**
 * Mulberry32 deterministic PRNG
 */
export function createMulberry32(seed) {
  let a = (Number(seed) || 1337981) >>> 0;
  return function nextRandom() {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Simple FNV-1a 32-bit string hash for stable item key mixing
 */
export function hashString32(str) {
  const s = String(str || "");
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Returns the active session's discovery seed, creating one if none exists.
 */
export function getSessionDiscoverySeed() {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      const existing = window.sessionStorage.getItem(SEED_STORAGE_KEY);
      if (existing && !Number.isNaN(Number(existing))) {
        return Number(existing) >>> 0;
      }
      const fresh = ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 4827193;
      window.sessionStorage.setItem(SEED_STORAGE_KEY, String(fresh));
      return fresh;
    }
  } catch {
    // sessionStorage unavailable
  }
  return 982451653;
}

/**
 * Generates and stores a new session discovery seed (used when user refreshes feed).
 */
export function refreshSessionDiscoverySeed() {
  const current = getSessionDiscoverySeed();
  let next = ((Date.now() ^ Math.floor(Math.random() * 0xffffffff) ^ (current + 0x9e3779b9)) >>> 0) || 7919;
  if (next === current) {
    next = (current + 104729) >>> 0;
  }
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      window.sessionStorage.setItem(SEED_STORAGE_KEY, String(next));
    }
  } catch {
    // ignore
  }
  return next;
}

/**
 * Deterministic Fisher-Yates shuffle that guarantees a non-sequential permutation
 * for arrays with >= 3 elements.
 */
export function seededShuffle(items, seed = 1337) {
  if (!Array.isArray(items) || items.length <= 1) {
    return Array.isArray(items) ? [...items] : [];
  }

  const arr = [...items];
  const rng = createMulberry32(seed >>> 0);

  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }

  // Guarantee non-trivial permutation (never identical to input sequential order 0,1,2,3...)
  if (arr.length >= 3) {
    let isIdentical = true;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] !== items[i]) {
        isIdentical = false;
        break;
      }
    }
    if (isIdentical) {
      // Rotate/swap elements deterministically
      const first = arr[0];
      arr[0] = arr[2];
      arr[2] = arr[1];
      arr[1] = first;
    }
  }

  return arr;
}

/**
 * Removes invalid, hidden, deleted, or duplicate video items by entity ID or canonical YouTube videoId / URL.
 */
export function deduplicateVideos(videos) {
  if (!Array.isArray(videos)) return [];
  const seenIds = new Set();
  const seenMediaKeys = new Set();
  const result = [];

  for (const v of videos) {
    if (!v || typeof v !== "object") continue;
    if (v.visible === false || v.deleted === true || v.is_deleted === true) continue;

    const rawUrl = String(v.youtube_url || v.video_url || "").trim();
    if (!rawUrl) continue;

    const entityId = v.id ? String(v.id) : "";
    if (entityId && seenIds.has(entityId)) continue;

    const ytId = extractVideoId(rawUrl);
    const mediaKey = ytId ? `yt:${ytId}:${v.video_type || "normal"}` : `url:${rawUrl}`;

    if (mediaKey && seenMediaKeys.has(mediaKey)) continue;

    if (entityId) seenIds.add(entityId);
    if (mediaKey) seenMediaKeys.add(mediaKey);
    result.push(v);
  }

  return result;
}

/**
 * Builds a randomized discovery feed:
 * - Filters out unavailable/deleted videos and deduplicates
 * - Prioritizes unwatched videos in a randomized session order (including older and newer videos fairly)
 * - Appends watched videos in a randomized session order so no video is ever lost
 * - Avoids channel clustering (back-to-back videos from the exact same channel when variety exists)
 * - Remains 100% deterministic for the given session seed so re-renders never reshuffle the list
 */
export function buildDiscoveryFeed(videos, { seed = 1337, watchedIds = new Set() } = {}) {
  const unique = deduplicateVideos(videos);
  if (unique.length <= 1) return unique;

  const watchedSet =
    watchedIds instanceof Set
      ? watchedIds
      : new Set(Array.isArray(watchedIds) ? watchedIds : []);

  const unwatched = [];
  const watched = [];

  for (const v of unique) {
    if (v?.id && watchedSet.has(v.id)) {
      watched.push(v);
    } else {
      unwatched.push(v);
    }
  }

  const shuffledUnwatched = diversifyChannelClusters(seededShuffle(unwatched, seed >>> 0));
  const shuffledWatched = diversifyChannelClusters(
    seededShuffle(watched, (seed ^ 0x9e3779b9) >>> 0)
  );

  return [...shuffledUnwatched, ...shuffledWatched];
}

/**
 * Paginates a discovery feed deterministically without duplicate or dropped videos.
 */
export function paginateDiscoveryFeed(feed, page = 1, pageSize = 18) {
  const safeFeed = Array.isArray(feed) ? feed : [];
  const safePageSize = Math.max(1, Number(pageSize) || 18);
  const safePage = Math.max(1, Number(page) || 1);
  const startIndex = (safePage - 1) * safePageSize;
  const endIndex = Math.min(safeFeed.length, startIndex + safePageSize);
  return {
    items: safeFeed.slice(0, endIndex),
    pageSlice: safeFeed.slice(startIndex, endIndex),
    total: safeFeed.length,
    hasMore: endIndex < safeFeed.length,
    nextPage: endIndex < safeFeed.length ? safePage + 1 : null,
  };
}

/**
 * Light pass to avoid 3+ consecutive videos from the exact same channel when other channels exist.
 */
function diversifyChannelClusters(list) {
  if (!Array.isArray(list) || list.length < 4) return list;
  const arr = [...list];
  for (let i = 2; i < arr.length; i++) {
    const ch0 = arr[i - 2]?.channel_id || arr[i - 2]?.channel_name || "";
    const ch1 = arr[i - 1]?.channel_id || arr[i - 1]?.channel_name || "";
    const ch2 = arr[i]?.channel_id || arr[i]?.channel_name || "";
    if (ch0 && ch0 === ch1 && ch1 === ch2) {
      for (let k = i + 1; k < Math.min(arr.length, i + 10); k++) {
        const chk = arr[k]?.channel_id || arr[k]?.channel_name || "";
        if (chk !== ch2) {
          const tmp = arr[i];
          arr[i] = arr[k];
          arr[k] = tmp;
          break;
        }
      }
    }
  }
  return arr;
}

/**
 * Remembers the last active Short ID in sessionStorage so returning from another page restores position.
 */
export function saveLastActiveShortId(videoId) {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      if (videoId) {
        window.sessionStorage.setItem(LAST_SHORT_STORAGE_KEY, String(videoId));
      } else {
        window.sessionStorage.removeItem(LAST_SHORT_STORAGE_KEY);
      }
    }
  } catch {}
}

export function getLastActiveShortId() {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      return window.sessionStorage.getItem(LAST_SHORT_STORAGE_KEY) || "";
    }
  } catch {}
  return "";
}

/**
 * Saves and restores vertical scroll position on the Videos page.
 */
export function saveVideosScrollY(y) {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      window.sessionStorage.setItem(SCROLL_Y_STORAGE_KEY, String(Math.max(0, Math.round(Number(y) || 0))));
    }
  } catch {}
}

export function getSavedVideosScrollY() {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      const val = Number(window.sessionStorage.getItem(SCROLL_Y_STORAGE_KEY));
      return Number.isFinite(val) && val > 0 ? val : 0;
    }
  } catch {}
  return 0;
}

/**
 * Local per-user followed channels storage helper
 */
export function getFollowedChannels(userEmail) {
  try {
    const key = `dau_followed_channels_${userEmail || "guest"}`;
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

export function toggleFollowedChannel(userEmail, channelIdentifier) {
  if (!channelIdentifier) return { followed: false, set: new Set() };
  try {
    const key = `dau_followed_channels_${userEmail || "guest"}`;
    const current = getFollowedChannels(userEmail);
    let followed = false;
    if (current.has(channelIdentifier)) {
      current.delete(channelIdentifier);
      followed = false;
    } else {
      current.add(channelIdentifier);
      followed = true;
    }
    localStorage.setItem(key, JSON.stringify(Array.from(current)));
    return { followed, set: current };
  } catch {
    return { followed: false, set: new Set() };
  }
}
