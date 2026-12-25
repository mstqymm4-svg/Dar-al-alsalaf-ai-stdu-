/**
 * DAR AL TAWHID — Video Playback Core Service (VideoPlaybackCore)
 *
 * Responsibilities:
 * 1. Enforce a strict single-active-session invariant across Normal Video Player and Shorts Player.
 * 2. Provide monotonic session tokens + AbortController per playback session so stale async responses
 *    can never mutate a newly selected video's state.
 * 3. Manage explicit playback state machine (LOADING, READY, PLAYING, PAUSED, BUFFERING, ENDED, ERROR_*).
 * 4. Safely release HTML5 <video> and YouTube IFrame instances, timers, and blob URLs to prevent memory leaks.
 * 5. Provide command throttling/locking so rapid clicks never trigger conflicting play/pause or seek actions.
 * 6. Perform bounded preloading (metadata + poster image of ONLY the immediate next video).
 */

import {
  extractVideoId,
  isDirectVideoUrl,
  loadYouTubeIframeAPI,
  resolveYoutubeDirectStreamUrl,
} from "./youtubeMeta.js";
import {
  isVideoDownloadedOffline,
  getOfflineVideoBlobUrl,
} from "./offlineDB.js";
import { getCurrentT } from "./i18n.js";
import { normalizeCloudAssetUrl, isMultipartManifestUrl } from "./cloudLinks.js";
import { apiUrl } from "./apiBase.js";

// ─── Explicit Playback State Machine ─────────────────────────────────────────
export const PLAYBACK_STATES = Object.freeze({
  IDLE: "IDLE",
  LOADING: "LOADING",
  READY: "READY",
  PLAYING: "PLAYING",
  PAUSED: "PAUSED",
  BUFFERING: "BUFFERING",
  ENDED: "ENDED",
  ERROR_NETWORK: "ERROR_NETWORK",
  ERROR_INVALID_URL: "ERROR_INVALID_URL",
  ERROR_UNSUPPORTED: "ERROR_UNSUPPORTED",
  ERROR_SERVER: "ERROR_SERVER",
});

export function isErrorState(state) {
  return (
    state === PLAYBACK_STATES.ERROR_NETWORK ||
    state === PLAYBACK_STATES.ERROR_INVALID_URL ||
    state === PLAYBACK_STATES.ERROR_UNSUPPORTED ||
    state === PLAYBACK_STATES.ERROR_SERVER
  );
}

export function getErrorDescription(state, tOrIsRtl = null) {
  const tObj =
    tOrIsRtl && typeof tOrIsRtl === "object" ? tOrIsRtl : getCurrentT();
  switch (state) {
    case PLAYBACK_STATES.ERROR_NETWORK:
      return {
        title: tObj.playerErrNetworkTitle,
        subtitle: tObj.playerErrNetworkSub,
      };
    case PLAYBACK_STATES.ERROR_INVALID_URL:
      return {
        title: tObj.playerErrInvalidTitle,
        subtitle: tObj.playerErrInvalidSub,
      };
    case PLAYBACK_STATES.ERROR_UNSUPPORTED:
      return {
        title: tObj.playerErrUnsupportedTitle,
        subtitle: tObj.playerErrUnsupportedSub,
      };
    case PLAYBACK_STATES.ERROR_SERVER:
    default:
      return {
        title: tObj.playerErrServerTitle,
        subtitle: tObj.playerErrServerSub,
      };
  }
}

// ─── Global Single-Active-Player Coordinator ─────────────────────────────────
let globalSessionCounter = 0;
const activeSessions = new Map(); // sessionId -> { playerType, videoId, abortController, onTerminate }

/**
 * Starts a new exclusive playback session.
 * Automatically terminates any other active session (e.g. switching from Normal to Shorts or switching videos).
 */
export function beginExclusivePlaybackSession({
  playerType = "normal",
  videoId = "",
  onTerminate = null,
} = {}) {
  // Terminate all existing sessions first so two players can NEVER run simultaneously
  terminateAllPlaybackSessions();

  globalSessionCounter += 1;
  const sessionId = `vps_${globalSessionCounter}_${Date.now()}`;
  const abortController = new AbortController();

  const session = {
    sessionId,
    token: globalSessionCounter,
    playerType,
    videoId: String(videoId || ""),
    abortController,
    signal: abortController.signal,
    createdAt: Date.now(),
    disposed: false,
    blobUrls: new Set(),
    timers: new Set(),
    onTerminate,
  };

  activeSessions.set(sessionId, session);
  return session;
}

/**
 * Checks whether a session is still the sole active, non-disposed session.
 */
export function isSessionActive(session) {
  if (!session || session.disposed) return false;
  if (session.abortController?.signal?.aborted) return false;
  const current = activeSessions.get(session.sessionId);
  return Boolean(current && current.token === session.token && !current.disposed);
}

/**
 * Registers a timer (timeout or interval) with the session so it is automatically cleared on termination.
 */
export function registerSessionTimer(session, timerId, type = "timeout") {
  if (!session || !timerId) return timerId;
  session.timers.add({ id: timerId, type });
  return timerId;
}

/**
 * Registers an object/blob URL with the session so it is revoked when the session ends.
 */
export function registerSessionBlobUrl(session, blobUrl) {
  if (!session || !blobUrl || typeof blobUrl !== "string") return blobUrl;
  if (blobUrl.startsWith("blob:")) {
    session.blobUrls.add(blobUrl);
  }
  return blobUrl;
}

/**
 * Terminates a specific playback session and frees all associated resources.
 */
export function terminatePlaybackSession(sessionOrId) {
  const sessionId =
    typeof sessionOrId === "string" ? sessionOrId : sessionOrId?.sessionId;
  if (!sessionId) return;

  const session = activeSessions.get(sessionId);
  if (!session) return;

  session.disposed = true;
  activeSessions.delete(sessionId);

  try {
    session.abortController.abort();
  } catch {}

  // Clear all registered timers
  for (const t of session.timers) {
    try {
      if (t.type === "interval") clearInterval(t.id);
      else clearTimeout(t.id);
    } catch {}
  }
  session.timers.clear();

  // Revoke all registered blob URLs
  for (const url of session.blobUrls) {
    try {
      URL.revokeObjectURL(url);
    } catch {}
  }
  session.blobUrls.clear();

  if (typeof session.onTerminate === "function") {
    try {
      session.onTerminate();
    } catch {}
  }
}

/**
 * Terminates all active playback sessions across the entire app.
 */
export function terminateAllPlaybackSessions() {
  const keys = Array.from(activeSessions.keys());
  for (const key of keys) {
    terminatePlaybackSession(key);
  }
}

export function getActiveSessionCount() {
  return activeSessions.size;
}

// ─── DOM & Media Engine Cleanup Helpers ──────────────────────────────────────

/**
 * Completely releases an HTML5 <video> element so it stops decoding, frees buffers, and cannot play in the background.
 */
export function releaseNativeVideoElement(videoEl) {
  if (!videoEl) return;
  try {
    videoEl.pause();
  } catch {}
  try {
    videoEl.removeAttribute("src");
    videoEl.srcObject = null;
    videoEl.load();
  } catch {}
}

/**
 * Completely stops and destroys a YouTube IFrame Player instance and clears its container DOM.
 */
export function destroyYouTubePlayerInstance(playerRef, containerEl = null) {
  const player = playerRef && "current" in playerRef ? playerRef.current : playerRef;
  if (player) {
    try {
      if (typeof player.stopVideo === "function") {
        player.stopVideo();
      }
    } catch {}
    try {
      if (typeof player.destroy === "function") {
        player.destroy();
      }
    } catch {}
    if (playerRef && "current" in playerRef) {
      playerRef.current = null;
    }
  }
  if (containerEl) {
    try {
      containerEl.innerHTML = "";
    } catch {}
  }
}

// ─── Video Source Resolution (Offline DB -> Direct URL -> YouTube / Fallback) ─

export function validateVideoSource(video) {
  if (!video) {
    return { valid: false, reason: PLAYBACK_STATES.ERROR_INVALID_URL };
  }
  const rawInput = String(video.youtube_url || video.video_url || video.file_url || "").trim();
  if (!rawInput) {
    return { valid: false, reason: PLAYBACK_STATES.ERROR_INVALID_URL };
  }
  let rawUrl = /^https?:\/\//i.test(rawInput)
    ? normalizeCloudAssetUrl(rawInput, "video")
    : rawInput;
  if (isMultipartManifestUrl(rawUrl)) {
    rawUrl = apiUrl(`/api/multipart-media?m=${encodeURIComponent(rawUrl)}`);
  }
  const ytId = extractVideoId(rawUrl);
  const isDirect = isDirectVideoUrl(rawUrl) || isMultipartManifestUrl(rawInput);
  if (!ytId && !isDirect && !rawUrl.startsWith("http://") && !rawUrl.startsWith("https://") && !rawUrl.startsWith("/")) {
    return { valid: false, reason: PLAYBACK_STATES.ERROR_INVALID_URL };
  }
  return {
    valid: true,
    rawUrl,
    youtubeId: ytId,
    isDirect,
  };
}

/**
 * Resolves the initial playback source for a video within a guarded session.
 */
export async function resolveInitialVideoSource(video, session) {
  const validation = validateVideoSource(video);
  if (!validation.valid) {
    return {
      ok: false,
      errorState: validation.reason,
      mode: "none",
      src: "",
      youtubeId: null,
      isOffline: false,
    };
  }

  // 1. Check offline IndexedDB storage first
  if (video?.id) {
    try {
      const saved = await isVideoDownloadedOffline(video.id);
      if (!isSessionActive(session)) return { aborted: true };
      if (saved) {
        const bRes = await getOfflineVideoBlobUrl(video.id);
        const blobUrl = typeof bRes === "string" ? bRes : bRes?.blobUrl || null;
        if (!isSessionActive(session)) {
          if (blobUrl) {
            try {
              URL.revokeObjectURL(blobUrl);
            } catch {}
          }
          return { aborted: true };
        }
        if (blobUrl) {
          registerSessionBlobUrl(session, blobUrl);
          return {
            ok: true,
            mode: "native",
            src: blobUrl,
            youtubeId: validation.youtubeId,
            isOffline: true,
          };
        }
      }
    } catch {}
  }

  if (!isSessionActive(session)) return { aborted: true };

  // 2. If offline and not saved locally, report network error immediately
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      ok: false,
      errorState: PLAYBACK_STATES.ERROR_NETWORK,
      mode: "none",
      src: "",
      youtubeId: validation.youtubeId,
      isOffline: false,
    };
  }

  // 3. Direct MP4 / WebM / proxy URL
  if (validation.isDirect) {
    return {
      ok: true,
      mode: "native",
      src: validation.rawUrl,
      youtubeId: validation.youtubeId,
      isOffline: false,
    };
  }

  // 4. YouTube video ID: Start YouTube IFrame immediately (0ms pre-flight) so Android Chrome/TWA
  //    preserves User Gesture Activation for instant unmuted playback.
  //    Server MP4 stream resolution (/api/youtube-stream) stays available via resolveServerStreamFallback
  //    if YouTube embed is blocked or restricted.
  if (validation.youtubeId) {
    return {
      ok: true,
      mode: "youtube",
      src: validation.rawUrl,
      youtubeId: validation.youtubeId,
      isOffline: false,
    };
  }

  // 5. Fallback direct HTTP URL
  return {
    ok: true,
    mode: "native",
    src: validation.rawUrl,
    youtubeId: null,
    isOffline: false,
  };
}

/**
 * Resolves the server MP4 stream fallback for a YouTube video ID if the embed is restricted.
 */
export async function resolveServerStreamFallback(youtubeId, session) {
  if (!youtubeId || !isSessionActive(session)) return null;
  const streamUrl = await resolveYoutubeDirectStreamUrl(youtubeId);
  if (!isSessionActive(session)) return null;
  return streamUrl || null;
}

// ─── Command Guard (Prevents Conflicting Rapid Button Clicks) ────────────────
export function createCommandLock(cooldownMs = 140) {
  let lastExecTime = 0;
  return function canExecute() {
    const now = Date.now();
    if (now - lastExecTime < cooldownMs) return false;
    lastExecTime = now;
    return true;
  };
}

// ─── Bounded Next-Video Preloader (Strictly 1 Next Video Poster) ─────────────
const preloadedImages = new Set();

export function preloadSingleNextVideoPoster(nextVideo) {
  if (!nextVideo) return;
  const ytId = extractVideoId(nextVideo.youtube_url);
  const posterUrl =
    nextVideo.thumbnail ||
    (ytId ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` : "");
  if (!posterUrl || preloadedImages.has(posterUrl)) return;

  // Keep set bounded to max 30 entries so it never leaks memory
  if (preloadedImages.size >= 30) {
    const firstKey = preloadedImages.values().next().value;
    if (firstKey) preloadedImages.delete(firstKey);
  }
  preloadedImages.add(posterUrl);

  if (typeof Image !== "undefined") {
    const img = new Image();
    img.decoding = "async";
    img.src = posterUrl;
  }
}

export { loadYouTubeIframeAPI, extractVideoId, isDirectVideoUrl };
