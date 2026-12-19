import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { appClient } from "@/api/appClient";
import { getActiveUser, getAccountEmail, markVideoWatched } from "@/lib/activeUser";
import { useT } from "@/lib/i18n";
import { catLabel } from "@/lib/i18n-terms";
import {
  PLAYBACK_STATES,
  isErrorState,
  getErrorDescription,
  beginExclusivePlaybackSession,
  isSessionActive,
  registerSessionTimer,
  terminatePlaybackSession,
  releaseNativeVideoElement,
  destroyYouTubePlayerInstance,
  resolveInitialVideoSource,
  resolveServerStreamFallback,
  createCommandLock,
  preloadSingleNextVideoPoster,
  extractVideoId,
  loadYouTubeIframeAPI,
} from "@/lib/videoPlaybackCore";
import {
  ArrowRight,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  RotateCcw,
  RotateCw,
  Settings,
  AlertTriangle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Clock,
  Layers,
  Tv,
  Calendar,
  Heart,
} from "lucide-react";

const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

const QUALITY_LABELS = {
  highres: "4K",
  hd2160: "2160p",
  hd1440: "1440p",
  hd1080: "1080p",
  hd720: "720p",
  large: "480p",
  medium: "360p",
  small: "240p",
  tiny: "144p",
  auto: "Auto",
};

function formatTime(sec) {
  if (!sec || isNaN(sec) || sec < 0) return "0:00";
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${m < 10 ? "0" : ""}${m}:${s < 10 ? "0" : ""}${s}`;
  }
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

/**
 * Attempt to lock the device screen orientation to landscape using
 * Standard Screen Orientation API, legacy APIs, and Android/Capacitor native bridges.
 */
async function requestSystemLandscapeOrientation() {
  let lockedBySystem = false;

  try {
    if (
      typeof window !== "undefined" &&
      window.screen?.orientation &&
      typeof window.screen.orientation.lock === "function"
    ) {
      try {
        await window.screen.orientation.lock("landscape");
        lockedBySystem = true;
      } catch {
        try {
          await window.screen.orientation.lock("landscape-primary");
          lockedBySystem = true;
        } catch {}
      }
    }
  } catch {}

  if (!lockedBySystem && typeof window !== "undefined" && window.screen) {
    const legacyLock =
      window.screen.lockOrientation ||
      window.screen.mozLockOrientation ||
      window.screen.msLockOrientation;
    if (typeof legacyLock === "function") {
      try {
        lockedBySystem = Boolean(legacyLock.call(window.screen, "landscape"));
      } catch {}
    }
  }

  // Android Native / WebView / Capacitor bridges when present
  try {
    if (typeof window !== "undefined") {
      if (typeof window.Android?.setOrientation === "function") {
        window.Android.setOrientation("landscape");
        lockedBySystem = true;
      }
      if (typeof window.AndroidBridge?.setLandscape === "function") {
        window.AndroidBridge.setLandscape(true);
        lockedBySystem = true;
      }
      if (window.Capacitor?.Plugins?.ScreenOrientation?.lock) {
        await window.Capacitor.Plugins.ScreenOrientation.lock({
          orientation: "landscape",
        });
        lockedBySystem = true;
      }
    }
  } catch {}

  return lockedBySystem;
}

/**
 * Unlock landscape orientation and restore portrait/default orientation.
 */
async function releaseSystemLandscapeOrientation() {
  try {
    if (
      typeof window !== "undefined" &&
      window.screen?.orientation &&
      typeof window.screen.orientation.unlock === "function"
    ) {
      window.screen.orientation.unlock();
    }
  } catch {}

  try {
    if (typeof window !== "undefined" && window.screen) {
      const legacyUnlock =
        window.screen.unlockOrientation ||
        window.screen.mozUnlockOrientation ||
        window.screen.msUnlockOrientation;
      if (typeof legacyUnlock === "function") {
        legacyUnlock.call(window.screen);
      }
    }
  } catch {}

  try {
    if (typeof window !== "undefined") {
      if (typeof window.Android?.setOrientation === "function") {
        window.Android.setOrientation("portrait");
      }
      if (typeof window.AndroidBridge?.setLandscape === "function") {
        window.AndroidBridge.setLandscape(false);
      }
      if (window.Capacitor?.Plugins?.ScreenOrientation?.unlock) {
        await window.Capacitor.Plugins.ScreenOrientation.unlock();
      }
    }
  } catch {}
}

export default function VideoPlayer({
  video,
  allVideos = [],
  onClose,
  isFav = false,
  onToggleFav,
}) {
  const t = useT();
  const isRtl = t.dir === "rtl";

  const [currentVideo, setCurrentVideo] = useState(video);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Playback state machine (isolated to Normal Video Player)
  const [playbackState, setPlaybackState] = useState(PLAYBACK_STATES.LOADING);
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const [playerMode, setPlayerMode] = useState("native"); // "native" | "youtube"
  const [nativeSrc, setNativeSrc] = useState("");
  const [canFallbackToYoutube, setCanFallbackToYoutube] = useState(false);

  // Time & progress
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [isDraggingSeek, setIsDraggingSeek] = useState(false);
  const [dragTime, setDragTime] = useState(0);
  const [hoverTime, setHoverTime] = useState(null);
  const [hoverPercent, setHoverPercent] = useState(0);

  // Audio, Speed, Quality & Fullscreen Landscape
  const [muted, setMuted] = useState(false);
  const [volume] = useState(100);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [availableQualities, setAvailableQualities] = useState(["auto"]);
  const [selectedQuality, setSelectedQuality] = useState("auto");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [viewportSize, setViewportSize] = useState(() => ({
    width: typeof window !== "undefined" ? window.innerWidth : 1280,
    height: typeof window !== "undefined" ? window.innerHeight : 720,
  }));
  const [stageLayoutTick, setStageLayoutTick] = useState(0);

  // Control visibility & compact settings menu
  const [showControls, setShowControls] = useState(true);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [seekRipple, setSeekRipple] = useState(null);
  const [detailsExpanded, setDetailsExpanded] = useState(false);

  // Refs (decoupled from effect dependencies so player never re-mounts unexpectedly)
  const sessionRef = useRef(null);
  const userRef = useRef(null);
  const fullscreenStageRef = useRef(null);
  const videoCanvasRef = useRef(null);
  const ytMountWrapperRef = useRef(null);
  const ytPlayerRef = useRef(null);
  const nativeVideoRef = useRef(null);
  const seekBarRef = useRef(null);
  const controlsTimerRef = useRef(null);
  const pollIntervalRef = useRef(null);
  const lastSavedTimeRef = useRef(0);
  const resumeTargetRef = useRef(0);
  const isDraggingSeekRef = useRef(false);
  const commandLockRef = useRef(createCommandLock(140));
  const seekLockRef = useRef(createCommandLock(90));

  useEffect(() => {
    setCurrentVideo(video);
  }, [video]);

  useEffect(() => {
    isDraggingSeekRef.current = isDraggingSeek;
  }, [isDraggingSeek]);

  // Lock background page scroll while VideoPlayer is mounted
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Load active user into ref without re-triggering player initialization
  useEffect(() => {
    let mounted = true;
    getActiveUser()
      .then((u) => {
        if (mounted) userRef.current = u || null;
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  // Preload ONLY the immediate next video's poster image (bounded preloading)
  useEffect(() => {
    if (!currentVideo?.id || !Array.isArray(allVideos) || allVideos.length < 2) return;
    const idx = allVideos.findIndex((v) => v?.id === currentVideo.id);
    const nextCandidate =
      idx >= 0 && idx + 1 < allVideos.length ? allVideos[idx + 1] : null;
    if (nextCandidate) {
      preloadSingleNextVideoPoster(nextCandidate);
    }
  }, [currentVideo?.id, allVideos]);

  // Save watch progress quietly in the background
  const saveWatchProgress = useCallback(
    async (timeSec, durSec, completed = false) => {
      if (!currentVideo?.id || !durSec || durSec <= 0) return;
      if (!completed && Math.abs(timeSec - lastSavedTimeRef.current) < 5) return;
      lastSavedTimeRef.current = timeSec;

      try {
        localStorage.setItem(
          `dau_vprog_${currentVideo.id}`,
          JSON.stringify({
            progress_seconds: Math.floor(timeSec),
            duration_seconds: Math.floor(durSec),
            completed,
            updated_at: Date.now(),
          })
        );
      } catch {}

      const activeUser = userRef.current;
      if (!activeUser?.email) return;

      try {
        const existing = await appClient.entities.WatchHistory.filter({
          user_email: activeUser.email,
          video_id: currentVideo.id,
        });
        const payload = {
          user_email: activeUser.email,
          video_id: currentVideo.id,
          video_title: currentVideo.title || "",
          video_thumbnail: currentVideo.thumbnail || "",
          youtube_url: currentVideo.youtube_url || "",
          progress_seconds: Math.floor(timeSec),
          duration_seconds: Math.floor(durSec),
          completed,
        };
        if (existing.length > 0) {
          await appClient.entities.WatchHistory.update(existing[0].id, payload);
        } else {
          await appClient.entities.WatchHistory.create(payload);
        }
      } catch {}
    },
    [currentVideo?.id, currentVideo?.title, currentVideo?.thumbnail, currentVideo?.youtube_url]
  );

  // Record view activity once per opened video
  useEffect(() => {
    if (!currentVideo?.id) return;
    markVideoWatched(getAccountEmail(userRef.current), currentVideo.id);

    appClient.entities.Video.update(currentVideo.id, {
      views_count: (currentVideo.views_count || 0) + 1,
    }).catch(() => {});

    // Read local resume progress
    resumeTargetRef.current = 0;
    try {
      const localRaw = localStorage.getItem(`dau_vprog_${currentVideo.id}`);
      if (localRaw) {
        const parsed = JSON.parse(localRaw);
        if (parsed && !parsed.completed && parsed.progress_seconds > 5) {
          resumeTargetRef.current = parsed.progress_seconds;
        }
      }
    } catch {}
  }, [currentVideo?.id]);

  // ─── Control Bar Auto-Hide After 2000ms (2 Seconds) ──────────────────────────
  const isPlaying = playbackState === PLAYBACK_STATES.PLAYING;

  const scheduleControlsHide = useCallback(() => {
    if (controlsTimerRef.current) {
      clearTimeout(controlsTimerRef.current);
      controlsTimerRef.current = null;
    }
    setShowControls(true);

    if (
      playbackState === PLAYBACK_STATES.PLAYING &&
      !isDraggingSeekRef.current &&
      !showSettingsMenu
    ) {
      controlsTimerRef.current = setTimeout(() => {
        if (!isDraggingSeekRef.current) {
          setShowControls(false);
          setShowSettingsMenu(false);
        }
      }, 2000);
    }
  }, [playbackState, showSettingsMenu]);

  useEffect(() => {
    scheduleControlsHide();
    return () => {
      if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    };
  }, [scheduleControlsHide]);

  // ─── Container Dimension & Landscape Orientation Recalculation ───────────────
  const recalculatePlayerLayout = useCallback(() => {
    if (typeof window === "undefined") return;
    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement.clientHeight || 720;
    setViewportSize({ width: vw, height: vh });
    setStageLayoutTick((n) => n + 1);

    // Sync YouTube IFrame dimensions if active so old measurements never persist
    if (ytPlayerRef.current && typeof ytPlayerRef.current.setSize === "function" && videoCanvasRef.current) {
      try {
        const rect = videoCanvasRef.current.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          ytPlayerRef.current.setSize(Math.round(rect.width), Math.round(rect.height));
        }
      } catch {}
    }
  }, []);

  useEffect(() => {
    const onResizeOrOrientation = () => {
      recalculatePlayerLayout();
    };
    window.addEventListener("resize", onResizeOrOrientation);
    window.addEventListener("orientationchange", onResizeOrOrientation);
    if (window.screen?.orientation) {
      try {
        window.screen.orientation.addEventListener("change", onResizeOrOrientation);
      } catch {}
    }

    let resizeObserver = null;
    if (typeof ResizeObserver !== "undefined" && videoCanvasRef.current) {
      resizeObserver = new ResizeObserver(() => {
        recalculatePlayerLayout();
      });
      resizeObserver.observe(videoCanvasRef.current);
    }

    return () => {
      window.removeEventListener("resize", onResizeOrOrientation);
      window.removeEventListener("orientationchange", onResizeOrOrientation);
      if (window.screen?.orientation) {
        try {
          window.screen.orientation.removeEventListener("change", onResizeOrOrientation);
        } catch {}
      }
      if (resizeObserver) {
        try {
          resizeObserver.disconnect();
        } catch {}
      }
    };
  }, [recalculatePlayerLayout]);

  // Safe Landscape Fallback: If fullscreen is active and the device/OS rejected orientation lock
  // (keeping physical viewport portrait: width < height), we rotate the fullscreen stage 90deg
  // with exact swapped dimensions (width = viewportHeight, height = viewportWidth) so the video
  // always displays horizontally in full Landscape without cropping or stretching!
  const isLandscapeFallbackRotated =
    isFullscreen && viewportSize.width < viewportSize.height;

  // ─── Progress Polling for YouTube Mode ───────────────────────────────────────
  const stopPolling = useCallback(() => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
  }, []);

  const startYouTubePolling = useCallback(
    (session) => {
      stopPolling();
      const id = setInterval(() => {
        if (!isSessionActive(session)) {
          clearInterval(id);
          return;
        }
        const p = ytPlayerRef.current;
        if (!p || typeof p.getCurrentTime !== "function") return;
        try {
          const tNow = p.getCurrentTime() || 0;
          const dNow = p.getDuration() || 0;
          const loaded =
            typeof p.getVideoLoadedFraction === "function"
              ? (p.getVideoLoadedFraction() || 0) * 100
              : 0;

          // Intercept right before YouTube's end-screen suggestion wall triggers
          if (dNow > 2 && tNow >= dNow - 0.45) {
            try {
              p.pauseVideo();
            } catch {}
            stopPolling();
            setCurrentTime(dNow);
            setDuration(dNow);
            setPlaybackState(PLAYBACK_STATES.ENDED);
            saveWatchProgress(dNow, dNow, true);
            return;
          }

          if (!isDraggingSeekRef.current) {
            setCurrentTime(tNow);
          }
          if (dNow > 0) setDuration(dNow);
          setBufferedPct(Math.min(100, Math.max(0, loaded)));
          if (tNow >= 0.3) setHasFirstFrame(true);
          saveWatchProgress(tNow, dNow, false);
        } catch {}
      }, 200);
      pollIntervalRef.current = id;
      registerSessionTimer(session, id, "interval");
    },
    [stopPolling, saveWatchProgress]
  );

  // Helper to boot YouTube IFrame when direct MP4 stream is unavailable
  const mountYouTubeEngine = useCallback(
    async (youtubeId, session, triggerServerFallback = null) => {
      if (!youtubeId || !isSessionActive(session)) return;
      setPlayerMode("youtube");
      setNativeSrc("");

      try {
        const YT = await loadYouTubeIframeAPI();
        if (!isSessionActive(session)) return;

        if (!YT || !YT.Player || !ytMountWrapperRef.current) {
          if (triggerServerFallback) await triggerServerFallback(youtubeId);
          else setPlaybackState(PLAYBACK_STATES.ERROR_SERVER);
          return;
        }

        ytMountWrapperRef.current.innerHTML = "";
        const mountDiv = document.createElement("div");
        mountDiv.style.width = "100%";
        mountDiv.style.height = "100%";
        ytMountWrapperRef.current.appendChild(mountDiv);

        const bootTimeout = setTimeout(() => {
          if (isSessionActive(session) && !ytPlayerRef.current) {
            if (triggerServerFallback) triggerServerFallback(youtubeId);
            else setPlaybackState(PLAYBACK_STATES.ERROR_SERVER);
          }
        }, 7500);
        registerSessionTimer(session, bootTimeout, "timeout");

        new YT.Player(mountDiv, {
          host: "https://www.youtube-nocookie.com",
          videoId: youtubeId,
          width: "100%",
          height: "100%",
          playerVars: {
            autoplay: 1,
            controls: 0,
            disablekb: 1,
            fs: 0,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            iv_load_policy: 3,
            cc_load_policy: 0,
            origin: window.location.origin,
            widget_referrer: window.location.origin,
          },
          events: {
            onReady: (e) => {
              if (!isSessionActive(session)) {
                try {
                  e.target.destroy();
                } catch {}
                return;
              }
              clearTimeout(bootTimeout);
              ytPlayerRef.current = e.target;

              try {
                const iframe = e.target.getIframe?.();
                if (iframe) {
                  iframe.style.width = "100%";
                  iframe.style.height = "100%";
                  iframe.style.border = "0";
                  iframe.style.pointerEvents = "none";
                  iframe.setAttribute("tabindex", "-1");
                  iframe.setAttribute(
                    "allow",
                    "autoplay; encrypted-media; picture-in-picture"
                  );
                }
              } catch {}

              const d = e.target.getDuration() || 0;
              if (d > 0) setDuration(d);

              try {
                if (muted) e.target.mute();
                else {
                  e.target.unMute();
                  e.target.setVolume(volume);
                }
                if (playbackSpeed !== 1 && e.target.setPlaybackRate) {
                  e.target.setPlaybackRate(playbackSpeed);
                }
              } catch {}

              if (
                resumeTargetRef.current > 5 &&
                d > 0 &&
                resumeTargetRef.current < d - 10
              ) {
                try {
                  e.target.seekTo(resumeTargetRef.current, true);
                  setCurrentTime(resumeTargetRef.current);
                } catch {}
              }

              setPlaybackState(PLAYBACK_STATES.READY);
              try {
                e.target.playVideo();
              } catch {}
              startYouTubePolling(session);
            },
            onStateChange: (e) => {
              if (!isSessionActive(session)) return;
              const YTState = window.YT?.PlayerState;
              if (!YTState) return;

              if (e.data === YTState.PLAYING) {
                setPlaybackState(PLAYBACK_STATES.PLAYING);
                const d = e.target.getDuration() || 0;
                if (d > 0) setDuration(d);

                try {
                  const levels =
                    typeof e.target.getAvailableQualityLevels === "function"
                      ? e.target.getAvailableQualityLevels() || []
                      : [];
                  if (Array.isArray(levels) && levels.length > 0) {
                    setAvailableQualities(
                      levels.includes("auto") ? levels : ["auto", ...levels]
                    );
                  }
                } catch {}

                startYouTubePolling(session);
              } else if (e.data === YTState.PAUSED) {
                setPlaybackState(PLAYBACK_STATES.PAUSED);
                stopPolling();
              } else if (e.data === YTState.BUFFERING) {
                setPlaybackState(PLAYBACK_STATES.BUFFERING);
              } else if (e.data === YTState.ENDED) {
                setPlaybackState(PLAYBACK_STATES.ENDED);
                stopPolling();
                const d = e.target.getDuration() || duration;
                setCurrentTime(d);
                saveWatchProgress(d, d, true);
              }
            },
            onError: () => {
              if (!isSessionActive(session)) return;
              clearTimeout(bootTimeout);
              if (triggerServerFallback) {
                triggerServerFallback(youtubeId);
              } else {
                setPlaybackState(PLAYBACK_STATES.ERROR_SERVER);
              }
            },
          },
        });
      } catch {
        if (isSessionActive(session)) {
          if (triggerServerFallback) await triggerServerFallback(youtubeId);
          else setPlaybackState(PLAYBACK_STATES.ERROR_SERVER);
        }
      }
    },
    [muted, volume, playbackSpeed, duration, startYouTubePolling, stopPolling, saveWatchProgress]
  );

  // ─── Exclusive Playback Session Lifecycle ────────────────────────────────────
  useEffect(() => {
    const session = beginExclusivePlaybackSession({
      playerType: "normal",
      videoId: currentVideo?.id || "",
      onTerminate: () => {
        stopPolling();
        destroyYouTubePlayerInstance(ytPlayerRef, ytMountWrapperRef.current);
        releaseNativeVideoElement(nativeVideoRef.current);
      },
    });
    sessionRef.current = session;

    // Reset state atomically for new video session
    setPlaybackState(PLAYBACK_STATES.LOADING);
    setHasFirstFrame(false);
    setCurrentTime(0);
    setDuration(0);
    setBufferedPct(0);
    setAvailableQualities(["auto"]);
    setSelectedQuality("auto");
    setShowSettingsMenu(false);
    setCanFallbackToYoutube(false);

    let fallbackTriggered = false;

    const triggerServerStreamFallback = async (ytId) => {
      if (fallbackTriggered || !isSessionActive(session)) return;
      fallbackTriggered = true;
      stopPolling();
      destroyYouTubePlayerInstance(ytPlayerRef, ytMountWrapperRef.current);

      setPlaybackState(PLAYBACK_STATES.LOADING);
      const streamUrl = await resolveServerStreamFallback(ytId, session);
      if (!isSessionActive(session)) return;

      if (streamUrl) {
        setNativeSrc(streamUrl);
        setPlayerMode("native");
      } else {
        const offlineNow =
          typeof navigator !== "undefined" && navigator.onLine === false;
        setPlaybackState(
          offlineNow
            ? PLAYBACK_STATES.ERROR_NETWORK
            : PLAYBACK_STATES.ERROR_SERVER
        );
      }
    };

    const bootPlaybackSession = async () => {
      const resolved = await resolveInitialVideoSource(currentVideo, session);
      if (!isSessionActive(session) || resolved.aborted) return;

      if (!resolved.ok) {
        setPlaybackState(resolved.errorState || PLAYBACK_STATES.ERROR_INVALID_URL);
        return;
      }

      if (resolved.mode === "native") {
        setCanFallbackToYoutube(Boolean(resolved.canFallbackToYoutube && resolved.youtubeId));
        setNativeSrc(resolved.src);
        setPlayerMode("native");
        return;
      }

      await mountYouTubeEngine(resolved.youtubeId, session, triggerServerStreamFallback);
    };

    bootPlaybackSession();

    const handleOffline = () => {
      if (!isSessionActive(session)) return;
      if (
        playbackState === PLAYBACK_STATES.LOADING ||
        playbackState === PLAYBACK_STATES.BUFFERING
      ) {
        setPlaybackState(PLAYBACK_STATES.ERROR_NETWORK);
      }
    };
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("offline", handleOffline);
      terminatePlaybackSession(session);
    };
  }, [currentVideo?.id, currentVideo?.youtube_url, reloadNonce]);

  // ─── True Landscape Fullscreen Lifecycle (Enter / Exit / Restore) ────────────
  const enterLandscapeFullscreen = useCallback(async () => {
    // Capture current playback time so transition never loses position
    if (playerMode === "youtube" && ytPlayerRef.current?.getCurrentTime) {
      try {
        const tNow = ytPlayerRef.current.getCurrentTime();
        if (tNow > 0) resumeTargetRef.current = tNow;
      } catch {}
    } else if (playerMode === "native" && nativeVideoRef.current) {
      if (nativeVideoRef.current.currentTime > 0) {
        resumeTargetRef.current = nativeVideoRef.current.currentTime;
      }
    }

    setIsFullscreen(true);
    const stageEl = fullscreenStageRef.current;

    // 1. Invoke Fullscreen API on the player stage element
    if (stageEl) {
      try {
        if (typeof stageEl.requestFullscreen === "function") {
          await stageEl.requestFullscreen({ navigationUI: "hide" });
        } else if (typeof stageEl.webkitRequestFullscreen === "function") {
          stageEl.webkitRequestFullscreen();
        } else if (typeof stageEl.msRequestFullscreen === "function") {
          stageEl.msRequestFullscreen();
        } else if (
          playerMode === "native" &&
          nativeVideoRef.current &&
          typeof nativeVideoRef.current.webkitEnterFullscreen === "function"
        ) {
          nativeVideoRef.current.webkitEnterFullscreen();
        }
      } catch {}
    }

    // 2. Request Landscape orientation via Screen Orientation API / Native Bridge
    await requestSystemLandscapeOrientation();

    // 3. Recalculate container and control bar dimensions
    setTimeout(() => {
      recalculatePlayerLayout();
    }, 60);
  }, [playerMode, recalculatePlayerLayout]);

  const exitLandscapeFullscreen = useCallback(async () => {
    // Capture current playback position before exiting fullscreen
    if (playerMode === "youtube" && ytPlayerRef.current?.getCurrentTime) {
      try {
        const tNow = ytPlayerRef.current.getCurrentTime();
        if (tNow > 0) resumeTargetRef.current = tNow;
      } catch {}
    } else if (playerMode === "native" && nativeVideoRef.current) {
      if (nativeVideoRef.current.currentTime > 0) {
        resumeTargetRef.current = nativeVideoRef.current.currentTime;
      }
    }

    setIsFullscreen(false);

    // 1. Exit browser Fullscreen API if active
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        if (typeof document.exitFullscreen === "function") {
          await document.exitFullscreen();
        } else if (typeof document.webkitExitFullscreen === "function") {
          document.webkitExitFullscreen();
        }
      }
    } catch {}

    // 2. Release Landscape orientation lock back to Portrait/default
    await releaseSystemLandscapeOrientation();

    // 3. Recalculate container and control bar dimensions
    setTimeout(() => {
      recalculatePlayerLayout();
    }, 60);
  }, [playerMode, recalculatePlayerLayout]);

  const toggleFullscreen = useCallback(async () => {
    scheduleControlsHide();
    setShowSettingsMenu(false);
    if (isFullscreen || document.fullscreenElement || document.webkitFullscreenElement) {
      await exitLandscapeFullscreen();
    } else {
      await enterLandscapeFullscreen();
    }
  }, [isFullscreen, enterLandscapeFullscreen, exitLandscapeFullscreen, scheduleControlsHide]);

  // Listen to browser fullscreenchange (e.g., user presses Esc or hardware back)
  useEffect(() => {
    const onFsChange = () => {
      const fsActive = Boolean(
        document.fullscreenElement || document.webkitFullscreenElement
      );
      if (!fsActive && isFullscreen) {
        setIsFullscreen(false);
        releaseSystemLandscapeOrientation();
      } else if (fsActive && !isFullscreen) {
        setIsFullscreen(true);
      }
      recalculatePlayerLayout();
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
    };
  }, [isFullscreen, recalculatePlayerLayout]);

  // Ensure fullscreen & landscape orientation are cleaned up if component unmounts
  useEffect(() => {
    return () => {
      releaseSystemLandscapeOrientation();
      try {
        if (document.fullscreenElement && typeof document.exitFullscreen === "function") {
          document.exitFullscreen().catch(() => {});
        }
      } catch {}
    };
  }, []);

  // ─── Synchronized Player Commands ────────────────────────────────────────────
  const handleClosePlayer = useCallback(async () => {
    if (isFullscreen || document.fullscreenElement || document.webkitFullscreenElement) {
      await exitLandscapeFullscreen();
    }
    if (sessionRef.current) {
      terminatePlaybackSession(sessionRef.current);
    }
    if (typeof onClose === "function") {
      onClose();
    }
  }, [isFullscreen, exitLandscapeFullscreen, onClose]);

  const togglePlay = useCallback(() => {
    if (!commandLockRef.current()) return;
    scheduleControlsHide();

    if (isErrorState(playbackState)) {
      setReloadNonce((n) => n + 1);
      return;
    }

    if (playerMode === "youtube") {
      const p = ytPlayerRef.current;
      if (!p) return;
      try {
        if (playbackState === PLAYBACK_STATES.PLAYING) {
          p.pauseVideo();
          setPlaybackState(PLAYBACK_STATES.PAUSED);
        } else {
          if (
            playbackState === PLAYBACK_STATES.ENDED ||
            (duration > 0 && currentTime >= duration - 0.6)
          ) {
            p.seekTo(0, true);
            setCurrentTime(0);
          }
          p.playVideo();
          setPlaybackState(PLAYBACK_STATES.PLAYING);
        }
      } catch {}
    } else if (nativeVideoRef.current) {
      const v = nativeVideoRef.current;
      if (!v.paused && !v.ended) {
        v.pause();
        setPlaybackState(PLAYBACK_STATES.PAUSED);
      } else {
        if (v.ended) v.currentTime = 0;
        v.play()
          .then(() => setPlaybackState(PLAYBACK_STATES.PLAYING))
          .catch(() => {});
      }
    }
  }, [playerMode, playbackState, duration, currentTime, scheduleControlsHide]);

  const seekToSeconds = useCallback(
    (targetSec) => {
      const maxDur = duration > 0 ? duration : 0;
      const clamped = Math.max(0, maxDur > 0 ? Math.min(maxDur, targetSec) : targetSec);
      setCurrentTime(clamped);
      resumeTargetRef.current = clamped;

      if (playerMode === "youtube" && ytPlayerRef.current?.seekTo) {
        try {
          ytPlayerRef.current.seekTo(clamped, true);
          if (playbackState === PLAYBACK_STATES.ENDED) {
            ytPlayerRef.current.playVideo();
            setPlaybackState(PLAYBACK_STATES.PLAYING);
          }
        } catch {}
      } else if (playerMode === "native" && nativeVideoRef.current) {
        try {
          nativeVideoRef.current.currentTime = clamped;
        } catch {}
      }
    },
    [duration, playerMode, playbackState]
  );

  const skipSeconds = useCallback(
    (deltaSec) => {
      if (!seekLockRef.current()) return;
      scheduleControlsHide();

      let baseTime = currentTime;
      if (playerMode === "youtube" && ytPlayerRef.current?.getCurrentTime) {
        try {
          baseTime = ytPlayerRef.current.getCurrentTime() || currentTime;
        } catch {}
      } else if (playerMode === "native" && nativeVideoRef.current) {
        baseTime = nativeVideoRef.current.currentTime || currentTime;
      }

      seekToSeconds(baseTime + deltaSec);
      setSeekRipple(deltaSec > 0 ? "forward" : "backward");
      setTimeout(() => setSeekRipple(null), 420);
    },
    [currentTime, playerMode, scheduleControlsHide, seekToSeconds]
  );

  const toggleMute = useCallback(() => {
    scheduleControlsHide();
    const nextMuted = !muted;
    setMuted(nextMuted);

    if (playerMode === "youtube" && ytPlayerRef.current) {
      try {
        if (nextMuted) ytPlayerRef.current.mute();
        else {
          ytPlayerRef.current.unMute();
          ytPlayerRef.current.setVolume(volume || 100);
        }
      } catch {}
    } else if (playerMode === "native" && nativeVideoRef.current) {
      nativeVideoRef.current.muted = nextMuted;
    }
  }, [muted, volume, playerMode, scheduleControlsHide]);

  const handleSpeedSelect = useCallback(
    (spd) => {
      scheduleControlsHide();
      setPlaybackSpeed(spd);

      if (playerMode === "youtube" && ytPlayerRef.current?.setPlaybackRate) {
        try {
          ytPlayerRef.current.setPlaybackRate(spd);
        } catch {}
      } else if (playerMode === "native" && nativeVideoRef.current) {
        nativeVideoRef.current.playbackRate = spd;
      }
    },
    [playerMode, scheduleControlsHide]
  );

  const handleQualitySelect = useCallback(
    (qLevel) => {
      scheduleControlsHide();
      setSelectedQuality(qLevel);

      if (playerMode === "youtube" && ytPlayerRef.current?.setPlaybackQuality) {
        try {
          ytPlayerRef.current.setPlaybackQuality(qLevel);
        } catch {}
      }
    },
    [playerMode, scheduleControlsHide]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e) => {
      if (["INPUT", "TEXTAREA"].includes(e.target?.tagName)) return;
      if (e.key === " " || e.key === "k") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        skipSeconds(isRtl ? -10 : 10);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        skipSeconds(isRtl ? 10 : -10);
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        toggleMute();
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === "Escape") {
        if (isFullscreen) {
          exitLandscapeFullscreen();
        } else {
          handleClosePlayer();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    togglePlay,
    skipSeconds,
    toggleMute,
    toggleFullscreen,
    isFullscreen,
    exitLandscapeFullscreen,
    handleClosePlayer,
    isRtl,
  ]);

  // ─── Interactive Progress Bar Pointer Handlers (Supports Both Normal & Rotated Landscape) ─
  const computeTimeFromPointer = useCallback(
    (clientX, clientY) => {
      if (!seekBarRef.current || !duration) return { pct: 0, time: 0 };
      const rect = seekBarRef.current.getBoundingClientRect();
      let rawRatio = 0;

      if (isLandscapeFallbackRotated) {
        // When rotated +90deg clockwise, the horizontal axis of the bar maps along screen Y
        const heightSpan = Math.max(1, rect.height);
        rawRatio = isRtl
          ? (rect.bottom - clientY) / heightSpan
          : (clientY - rect.top) / heightSpan;
      } else {
        const widthSpan = Math.max(1, rect.width);
        rawRatio = isRtl
          ? (rect.right - clientX) / widthSpan
          : (clientX - rect.left) / widthSpan;
      }

      const clamped = Math.max(0, Math.min(1, rawRatio));
      return { pct: clamped * 100, time: clamped * duration };
    },
    [duration, isRtl, isLandscapeFallbackRotated]
  );

  const handleSeekPointerDown = (e) => {
    e.stopPropagation();
    if (!duration) return;
    if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    setShowControls(true);
    setIsDraggingSeek(true);
    isDraggingSeekRef.current = true;
    const { time } = computeTimeFromPointer(e.clientX, e.clientY);
    setDragTime(time);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handleSeekPointerMove = (e) => {
    if (!duration) return;
    const { pct, time } = computeTimeFromPointer(e.clientX, e.clientY);
    setHoverPercent(pct);
    setHoverTime(time);
    if (isDraggingSeekRef.current) {
      setDragTime(time);
    }
  };

  const handleSeekPointerUp = (e) => {
    e.stopPropagation();
    if (!isDraggingSeekRef.current) return;
    const { time } = computeTimeFromPointer(e.clientX, e.clientY);
    setIsDraggingSeek(false);
    isDraggingSeekRef.current = false;
    seekToSeconds(time);
    scheduleControlsHide();
  };

  const handleRetryPlayback = (e) => {
    e?.stopPropagation();
    setPlaybackState(PLAYBACK_STATES.LOADING);
    setReloadNonce((n) => n + 1);
  };

  // Touching/clicking the video canvas toggles control bar visibility cleanly
  const handleCanvasTap = () => {
    if (showSettingsMenu) {
      setShowSettingsMenu(false);
      scheduleControlsHide();
      return;
    }
    if (!showControls) {
      scheduleControlsHide();
    } else if (isPlaying) {
      if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
      setShowControls(false);
    } else {
      scheduleControlsHide();
    }
  };

  const displayedTime = isDraggingSeek ? dragTime : currentTime;
  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (displayedTime / duration) * 100)) : 0;

  const currentYtId = extractVideoId(currentVideo?.youtube_url);
  const posterImage =
    currentVideo?.thumbnail ||
    (currentYtId ? `https://img.youtube.com/vi/${currentYtId}/hqdefault.jpg` : "");

  // Mask YouTube iframe during LOADING, initial startup (<0.3s), PAUSED, or ENDED
  // so YouTube's internal pause suggestions ("More videos"), title banner, and endscreen wall are NEVER visible.
  const shouldMaskYouTubeOverlay =
    playerMode === "youtube" &&
    (!hasFirstFrame ||
      currentTime < 0.3 ||
      playbackState === PLAYBACK_STATES.PAUSED ||
      playbackState === PLAYBACK_STATES.ENDED ||
      playbackState === PLAYBACK_STATES.LOADING);

  // Strictly ONE loading indicator condition
  const isSingleLoaderVisible =
    (playbackState === PLAYBACK_STATES.LOADING ||
      playbackState === PLAYBACK_STATES.BUFFERING) &&
    !isErrorState(playbackState);

  const errorDetails = isErrorState(playbackState)
    ? getErrorDescription(playbackState, t)
    : null;

  const formattedDate = currentVideo?.created_date
    ? new Date(currentVideo.created_date).toLocaleDateString(
        t.locale || "ar-SA",
        { year: "numeric", month: "short", day: "numeric" }
      )
    : null;

  // Stage container inline style for Fullscreen & Safe Landscape Rotation Fallback
  const fullscreenStageStyle = isFullscreen
    ? isLandscapeFallbackRotated
      ? {
          position: "fixed",
          top: "50%",
          left: "50%",
          width: `${viewportSize.height}px`,
          height: `${viewportSize.width}px`,
          transform: "translate(-50%, -50%) rotate(90deg)",
          transformOrigin: "center center",
          zIndex: 10000,
          backgroundColor: "#080D11",
        }
      : {
          position: "fixed",
          inset: 0,
          width: "100vw",
          height: "100dvh",
          zIndex: 10000,
          backgroundColor: "#080D11",
        }
    : undefined;

  const playerOverlay = (
    <div
      data-testid="normal-video-player-root"
      data-fullscreen={isFullscreen ? "true" : "false"}
      data-landscape-mode={
        isFullscreen
          ? isLandscapeFallbackRotated
            ? "rotated-landscape"
            : "native-landscape"
          : "inline"
      }
      data-layout-tick={stageLayoutTick}
      className="fixed inset-0 z-[9999] bg-[#080D11]/98 backdrop-blur-md flex flex-col overflow-y-auto"
      dir="rtl"
      style={{
        paddingTop: isFullscreen ? "0px" : "env(safe-area-inset-top, 0px)",
        paddingBottom: isFullscreen ? "0px" : "env(safe-area-inset-bottom, 0px)",
      }}
    >
      <div
        className={`w-full mx-auto flex-1 flex flex-col ${
          isFullscreen ? "max-w-none p-0 h-full justify-center" : "max-w-5xl px-0 sm:px-4 pt-3 pb-8"
        }`}
      >
        {/* Video Viewport Stage Container — Enters Real Fullscreen & True Horizontal Landscape */}
        <div
          ref={fullscreenStageRef}
          style={fullscreenStageStyle}
          onMouseMove={() => {
            if (!isLandscapeFallbackRotated) scheduleControlsHide();
          }}
          className={`relative bg-[#080D11] overflow-hidden select-none flex items-center justify-center ${
            isFullscreen
              ? "w-full h-full rounded-none border-0"
              : "w-full aspect-video sm:rounded-2xl border-y sm:border border-[#26343B] shadow-2xl"
          }`}
        >
          {/* Inner Video Canvas — Preserves Original Aspect Ratio without Stretching or Cropping */}
          <div
            ref={videoCanvasRef}
            className="relative w-full h-full flex items-center justify-center bg-[#080D11] overflow-hidden"
          >
            {/* YouTube IFrame Engine Mount (Fallback when direct MP4 stream is restricted) */}
            <div
              ref={ytMountWrapperRef}
              className={`w-full h-full flex items-center justify-center pointer-events-none ${
                playerMode === "youtube" ? "block" : "hidden"
              }`}
            />

            {/* Native HTML5 Video Engine (Zero YouTube elements, 100% custom control) */}
            {playerMode === "native" && nativeSrc && (
              <video
                ref={nativeVideoRef}
                src={nativeSrc}
                className="w-full h-full object-contain bg-[#080D11]"
                playsInline
                autoPlay
                muted={muted}
                controls={false}
                disablePictureInPicture
                controlsList="nodownload nofullscreen noremoteplayback"
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  const d = v.duration || 0;
                  if (d > 0) setDuration(d);
                  v.playbackRate = playbackSpeed;
                  if (
                    resumeTargetRef.current > 5 &&
                    d > 0 &&
                    resumeTargetRef.current < d - 5
                  ) {
                    v.currentTime = resumeTargetRef.current;
                    setCurrentTime(resumeTargetRef.current);
                  }
                  setPlaybackState(PLAYBACK_STATES.READY);
                }}
                onTimeUpdate={(e) => {
                  const v = e.currentTarget;
                  if (!isDraggingSeekRef.current) {
                    setCurrentTime(v.currentTime || 0);
                  }
                  if (v.duration > 0) {
                    setDuration(v.duration);
                    if (v.buffered && v.buffered.length > 0) {
                      const end = v.buffered.end(v.buffered.length - 1);
                      setBufferedPct(Math.min(100, (end / v.duration) * 100));
                    }
                  }
                  if (v.currentTime > 0.1) setHasFirstFrame(true);
                  saveWatchProgress(v.currentTime || 0, v.duration || 0, false);
                }}
                onPlaying={() => {
                  setPlaybackState(PLAYBACK_STATES.PLAYING);
                  setHasFirstFrame(true);
                }}
                onPause={() => {
                  if (nativeVideoRef.current && !nativeVideoRef.current.ended) {
                    setPlaybackState(PLAYBACK_STATES.PAUSED);
                  }
                }}
                onWaiting={() => setPlaybackState(PLAYBACK_STATES.BUFFERING)}
                onEnded={(e) => {
                  const d = e.currentTarget.duration || duration;
                  setPlaybackState(PLAYBACK_STATES.ENDED);
                  setCurrentTime(d);
                  saveWatchProgress(d, d, true);
                }}
                onError={() => {
                  if (canFallbackToYoutube && currentYtId && sessionRef.current) {
                    setCanFallbackToYoutube(false);
                    mountYouTubeEngine(currentYtId, sessionRef.current, null);
                    return;
                  }
                  const offlineNow =
                    typeof navigator !== "undefined" && navigator.onLine === false;
                  setPlaybackState(
                    offlineNow
                      ? PLAYBACK_STATES.ERROR_NETWORK
                      : PLAYBACK_STATES.ERROR_UNSUPPORTED
                  );
                }}
              />
            )}

            {/* Clean DAR AL TAWHID Frame Shield — Covers YouTube pause/start/end overlays completely */}
            {((!hasFirstFrame && !isErrorState(playbackState)) ||
              shouldMaskYouTubeOverlay) && (
              <div
                data-testid="clean-cinema-frame-shield"
                className="absolute inset-0 z-10 bg-[#080D11] flex items-center justify-center pointer-events-none"
              >
                {posterImage && (
                  <img
                    src={posterImage}
                    alt={currentVideo?.title || ""}
                    className="w-full h-full object-contain opacity-65"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#080D11] via-[#080D11]/35 to-[#080D11]/75" />
              </div>
            )}
          </div>

          {/* Screen Tap / Touch Area to Show/Hide Control Bar */}
          {!isErrorState(playbackState) && (
            <div
              onClick={handleCanvasTap}
              className="absolute inset-0 z-20 cursor-pointer"
            />
          )}

          {/* Strictly ONE Loading Spinner inside the entire player */}
          {isSingleLoaderVisible && (
            <div
              data-testid="single-video-loading-indicator"
              className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none"
            >
              <div className="w-14 h-14 rounded-full bg-[#11191F]/90 border border-[#26343B] flex items-center justify-center shadow-xl">
                <div className="w-8 h-8 rounded-full border-2 border-[#A5F3FC]/25 border-t-[#0891B2] animate-spin" />
              </div>
            </div>
          )}

          {/* Seek ±10s Visual Feedback Pill */}
          {seekRipple && (
            <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
              <div className="px-4 py-2 rounded-xl bg-[#11191F]/95 border border-[#26343B] text-[#A5F3FC] font-bold text-sm shadow-lg">
                {seekRipple === "forward" ? "+10s" : "-10s"}
              </div>
            </div>
          )}

          {/* Error State Overlay with Retry Action */}
          {errorDetails && (
            <div className="absolute inset-0 z-40 bg-[#080D11]/95 flex flex-col items-center justify-center p-6 text-center">
              <div className="w-14 h-14 rounded-2xl bg-[#11191F] border border-[#26343B] flex items-center justify-center mb-3">
                <AlertTriangle className="w-7 h-7 text-[#A5F3FC]" />
              </div>
              <h3 className="text-[#FFFFFF] font-bold text-base sm:text-lg mb-1">
                {errorDetails.title}
              </h3>
              <p className="text-[#AAB7BE] text-xs sm:text-sm max-w-md mb-5">
                {errorDetails.subtitle}
              </p>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleRetryPlayback}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#155E75] hover:bg-[#0891B2] text-[#FFFFFF] font-semibold text-sm transition-colors cursor-pointer shadow-lg"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>{t.retryBtn || "إعادة المحاولة"}</span>
                </button>
                <button
                  type="button"
                  onClick={handleClosePlayer}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#11191F] hover:bg-[#26343B] text-[#AAB7BE] hover:text-[#FFFFFF] border border-[#26343B] font-semibold text-sm transition-colors cursor-pointer"
                >
                  <span>{t.backBtn || "رجوع"}</span>
                </button>
              </div>
            </div>
          )}

          {/* ─── Structured Bottom Control Bar (Zero Duplicate Controls) ─────────── */}
          <div
            data-testid="normal-player-control-bar"
            onClick={(e) => e.stopPropagation()}
            className={`absolute bottom-0 inset-x-0 z-30 bg-gradient-to-t from-[#080D11] via-[#080D11]/95 to-transparent pt-8 pb-3 px-3 sm:px-6 transition-opacity duration-200 ${
              showControls || !isPlaying || isDraggingSeek || showSettingsMenu
                ? "opacity-100 pointer-events-auto"
                : "opacity-0 pointer-events-none"
            }`}
          >
            {/* 1. Top of Control Bar: Full-Width Interactive Video Progress Bar */}
            <div
              ref={seekBarRef}
              data-testid="control-bar-progress"
              onPointerDown={handleSeekPointerDown}
              onPointerMove={handleSeekPointerMove}
              onPointerUp={handleSeekPointerUp}
              onPointerCancel={handleSeekPointerUp}
              onMouseLeave={() => setHoverTime(null)}
              className="relative w-full h-5 flex items-center cursor-pointer group touch-none"
            >
              {hoverTime !== null && duration > 0 && (
                <div
                  className="absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded bg-[#11191F] border border-[#26343B] text-[11px] font-mono text-[#A5F3FC] pointer-events-none shadow-md"
                  style={{
                    [isRtl ? "right" : "left"]: `${hoverPercent}%`,
                  }}
                >
                  {formatTime(hoverTime)}
                </div>
              )}

              {/* Full-Width Track */}
              <div className="w-full h-1.5 group-hover:h-2 bg-[#26343B] rounded-full overflow-hidden relative transition-all">
                {/* Buffered Segment */}
                <div
                  className="absolute top-0 bottom-0 bg-[#AAB7BE]/30 transition-all"
                  style={{
                    [isRtl ? "right" : "left"]: 0,
                    width: `${bufferedPct}%`,
                  }}
                />
                {/* Played Segment */}
                <div
                  className="absolute top-0 bottom-0 bg-gradient-to-r from-[#155E75] via-[#0891B2] to-[#A5F3FC]"
                  style={{
                    [isRtl ? "right" : "left"]: 0,
                    width: `${progressPct}%`,
                  }}
                />
              </div>

              {/* Thumb Indicator */}
              <div
                className="absolute w-3.5 h-3.5 rounded-full bg-[#A5F3FC] border-2 border-[#080D11] shadow-md transition-transform group-hover:scale-125"
                style={{
                  [isRtl ? "right" : "left"]: `calc(${progressPct}% - 7px)`,
                }}
              />
            </div>

            {/* 2. Directly Below Progress Bar: Current Time and Total Duration */}
            <div
              data-testid="control-bar-time-row"
              className="w-full flex items-center justify-between text-[11px] sm:text-xs font-mono text-[#AAB7BE] px-0.5 mt-1 mb-2 select-none"
              dir="ltr"
            >
              <span className="text-[#FFFFFF] font-semibold">
                {formatTime(displayedTime)}
              </span>
              <span>{formatTime(duration)}</span>
            </div>

            {/* 3. Independent Balanced Control Buttons Row (Strictly 7 Ordered Items, Zero Duplicates) */}
            <div
              data-testid="control-bar-buttons-row"
              className="relative w-full grid grid-cols-7 items-center justify-items-center gap-1 sm:gap-2 pt-0.5"
            >
              {/* Item 1: Back Button (زر الرجوع) */}
              <div className="w-full flex items-center justify-start">
                <button
                  type="button"
                  data-testid="btn-player-back"
                  onClick={handleClosePlayer}
                  className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#11191F]/90 hover:bg-[#155E75] text-[#FFFFFF] border border-[#26343B] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  title={t.backBtn || "رجوع"}
                  aria-label={t.backBtn || "رجوع"}
                >
                  <ArrowRight className="w-5 h-5 text-[#A5F3FC]" />
                </button>
              </div>

              {/* Item 2: Forward 10 Seconds (تقديم 10 ثوانٍ) */}
              <button
                type="button"
                data-testid="btn-player-forward-10"
                onClick={() => skipSeconds(10)}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#11191F]/90 hover:bg-[#155E75] text-[#FFFFFF] border border-[#26343B] flex flex-col items-center justify-center transition-colors cursor-pointer shrink-0"
                title={t.forward10s || "تقديم 10 ثوانٍ"}
                aria-label={t.forward10s || "تقديم 10 ثوانٍ"}
              >
                <RotateCw className="w-4 h-4 text-[#A5F3FC]" />
                <span className="text-[9px] font-bold text-[#AAB7BE] leading-none mt-0.5" dir="ltr">
                  +10
                </span>
              </button>

              {/* Item 3: Play / Pause in the Center (تشغيل وإيقاف في المنتصف) */}
              <div className="col-span-1 flex items-center justify-center">
                <button
                  type="button"
                  data-testid="btn-player-play-pause"
                  onClick={togglePlay}
                  className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-[#155E75] hover:bg-[#0891B2] text-[#FFFFFF] border border-[#A5F3FC]/40 flex items-center justify-center transition-all cursor-pointer shadow-lg shrink-0"
                  title={isPlaying ? (t.pauseBtn || "إيقاف مؤقت") : (t.play || "تشغيل")}
                  aria-label={isPlaying ? (t.pauseBtn || "إيقاف مؤقت") : (t.play || "تشغيل")}
                >
                  {isPlaying ? (
                    <Pause className="w-5 h-5 fill-current text-[#FFFFFF]" />
                  ) : (
                    <Play className="w-5 h-5 fill-current text-[#FFFFFF]" />
                  )}
                </button>
              </div>

              {/* Item 4: Rewind 10 Seconds (تأخير 10 ثوانٍ) */}
              <button
                type="button"
                data-testid="btn-player-rewind-10"
                onClick={() => skipSeconds(-10)}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#11191F]/90 hover:bg-[#155E75] text-[#FFFFFF] border border-[#26343B] flex flex-col items-center justify-center transition-colors cursor-pointer shrink-0"
                title={t.rewind10s || "تأخير 10 ثوانٍ"}
                aria-label={t.rewind10s || "تأخير 10 ثوانٍ"}
              >
                <RotateCcw className="w-4 h-4 text-[#A5F3FC]" />
                <span className="text-[9px] font-bold text-[#AAB7BE] leading-none mt-0.5" dir="ltr">
                  -10
                </span>
              </button>

              {/* Item 5: Sound / Mute Control (الصوت) */}
              <button
                type="button"
                data-testid="btn-player-sound"
                onClick={toggleMute}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#11191F]/90 hover:bg-[#155E75] text-[#FFFFFF] border border-[#26343B] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title={muted ? (t.unmuteLabel || "إلغاء كتم الصوت") : (t.muteLabel || "كتم الصوت")}
                aria-label={muted ? (t.unmuteLabel || "إلغاء كتم الصوت") : (t.muteLabel || "كتم الصوت")}
              >
                {muted ? (
                  <VolumeX className="w-5 h-5 text-[#A5F3FC]" />
                ) : (
                  <Volume2 className="w-5 h-5 text-[#A5F3FC]" />
                )}
              </button>

              {/* Item 6: Speed & Quality Inside a Compact Settings Menu (السرعة والجودة داخل قائمة إعدادات صغيرة) */}
              <div className="relative flex items-center justify-center">
                <button
                  type="button"
                  data-testid="btn-player-settings"
                  onClick={() => setShowSettingsMenu((v) => !v)}
                  className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl border flex flex-col items-center justify-center transition-colors cursor-pointer shrink-0 ${
                    showSettingsMenu
                      ? "bg-[#155E75] border-[#A5F3FC]/40 text-[#FFFFFF]"
                      : "bg-[#11191F]/90 hover:bg-[#155E75] border-[#26343B] text-[#FFFFFF]"
                  }`}
                  title={t.playerSpeedQualityTip || "إعدادات السرعة والجودة"}
                  aria-label={t.playerSpeedQualityTip || "إعدادات السرعة والجودة"}
                >
                  <Settings className="w-4 h-4 text-[#A5F3FC]" />
                  <span className="text-[9px] font-bold text-[#AAB7BE] leading-none mt-0.5" dir="ltr">
                    {playbackSpeed}x
                  </span>
                </button>

                {showSettingsMenu && (
                  <div
                    data-testid="player-settings-menu"
                    className="absolute bottom-13 end-0 w-56 rounded-2xl bg-[#11191F] border border-[#26343B] shadow-2xl p-3 z-50 text-start"
                  >
                    {/* Speed Section */}
                    <div className="mb-2.5">
                      <div className="text-[11px] font-bold text-[#AAB7BE] mb-1.5 flex items-center justify-between">
                        <span>{t.playbackSpeed || "سرعة التشغيل"}</span>
                        <span className="text-[#A5F3FC] font-mono" dir="ltr">
                          {playbackSpeed}x
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {PLAYBACK_SPEEDS.map((spd) => (
                          <button
                            key={spd}
                            type="button"
                            onClick={() => handleSpeedSelect(spd)}
                            className={`py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                              playbackSpeed === spd
                                ? "bg-[#155E75] text-[#FFFFFF] border border-[#A5F3FC]/40"
                                : "bg-[#080D11] text-[#AAB7BE] hover:text-[#FFFFFF] border border-[#26343B]"
                            }`}
                          >
                            <span dir="ltr">{spd}x</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Quality Section */}
                    <div className="pt-2 border-t border-[#26343B]">
                      <div className="text-[11px] font-bold text-[#AAB7BE] mb-1.5 flex items-center justify-between">
                        <span>{t.playerVideoQuality || "جودة الفيديو"}</span>
                        <span className="text-[#A5F3FC] font-mono" dir="ltr">
                          {QUALITY_LABELS[selectedQuality] || selectedQuality}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {availableQualities.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => handleQualitySelect(q)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                              selectedQuality === q
                                ? "bg-[#155E75] text-[#FFFFFF] border border-[#A5F3FC]/40"
                                : "bg-[#080D11] text-[#AAB7BE] hover:text-[#FFFFFF] border border-[#26343B]"
                            }`}
                          >
                            <span dir="ltr">{QUALITY_LABELS[q] || q}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Item 7: Fullscreen Button at the Opposite End (زر ملء الشاشة في الطرف المقابل) */}
              <div className="w-full flex items-center justify-end">
                <button
                  type="button"
                  data-testid="btn-player-fullscreen"
                  onClick={toggleFullscreen}
                  className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#11191F]/90 hover:bg-[#155E75] text-[#FFFFFF] border border-[#26343B] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  title={
                    isFullscreen
                      ? t.exitFullscreenTip || "الخروج من ملء الشاشة"
                      : t.playerLandscapeFullscreen || "ملء الشاشة الأفقي"
                  }
                  aria-label={
                    isFullscreen
                      ? t.exitFullscreenTip || "الخروج من ملء الشاشة"
                      : t.playerLandscapeFullscreen || "ملء الشاشة الأفقي"
                  }
                >
                  {isFullscreen ? (
                    <Minimize className="w-5 h-5 text-[#A5F3FC]" />
                  ) : (
                    <Maximize className="w-5 h-5 text-[#A5F3FC]" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Below Player: Clean Database Content Information Card (Hidden in Fullscreen) */}
        {!isFullscreen && (
          <section className="mt-4 mx-4 sm:mx-0 rounded-2xl bg-[#11191F] border border-[#26343B] p-4 sm:p-5 shadow-lg">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <h2 className="text-base sm:text-lg font-bold text-[#FFFFFF] leading-snug">
                  {currentVideo?.title || t.playerUntitledVideo || "بدون عنوان"}
                </h2>

                <div className="flex flex-wrap items-center gap-2 mt-2.5 text-xs text-[#AAB7BE]">
                  {(duration > 0 || currentVideo?.duration) && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#080D11] border border-[#26343B] text-[#A5F3FC] font-medium">
                      <Clock className="w-3.5 h-3.5 text-[#0891B2]" />
                      <span dir="ltr">
                        {duration > 0
                          ? formatTime(duration)
                          : currentVideo.duration}
                      </span>
                    </span>
                  )}

                  {currentVideo?.category && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#080D11] border border-[#26343B]">
                      <Layers className="w-3.5 h-3.5 text-[#0891B2]" />
                      <span>{catLabel(currentVideo.category, t)}</span>
                    </span>
                  )}

                  {currentVideo?.channel_name && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#080D11] border border-[#26343B]">
                      <Tv className="w-3.5 h-3.5 text-[#0891B2]" />
                      <span>{currentVideo.channel_name}</span>
                    </span>
                  )}

                  {formattedDate && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#080D11] border border-[#26343B]">
                      <Calendar className="w-3.5 h-3.5 text-[#0891B2]" />
                      <span>{formattedDate}</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {typeof onToggleFav === "function" && currentVideo?.id && (
                  <button
                    type="button"
                    onClick={() => onToggleFav(currentVideo.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                      isFav
                        ? "bg-rose-500/15 border-rose-500/40 text-rose-400"
                        : "bg-[#080D11] hover:bg-[#155E75]/30 border-[#26343B] text-[#AAB7BE] hover:text-[#FFFFFF]"
                    }`}
                    title={isFav ? (t.removeFav || "إزالة من المفضلة") : (t.addFav || "إضافة إلى المفضلة")}
                  >
                    <Heart className={`w-3.5 h-3.5 ${isFav ? "fill-current text-rose-500" : ""}`} />
                  </button>
                )}

                {currentVideo?.description && (
                  <button
                    type="button"
                    onClick={() => setDetailsExpanded((v) => !v)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#080D11] hover:bg-[#155E75]/30 border border-[#26343B] text-xs font-semibold text-[#A5F3FC] transition-colors cursor-pointer shrink-0"
                  >
                    <span>
                      {detailsExpanded
                        ? t.playerHideDetails || "طي الوصف"
                        : t.playerShowDetails || "عرض الوصف"}
                    </span>
                    {detailsExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
            </div>

            {currentVideo?.description && (
              <div className="mt-3 pt-3 border-t border-[#26343B]">
                <p
                  className={`text-xs sm:text-sm text-[#AAB7BE] leading-relaxed whitespace-pre-line ${
                    detailsExpanded ? "" : "line-clamp-2"
                  }`}
                >
                  {currentVideo.description}
                </p>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );

  if (typeof document !== "undefined" && document.body) {
    return createPortal(playerOverlay, document.body);
  }
  return playerOverlay;
}