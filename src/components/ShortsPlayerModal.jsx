import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { base44 } from "@/api/base44Client";
import { getAccountEmail, markVideoWatched } from "@/lib/activeUser";
import { saveLastActiveShortId } from "@/lib/videoDiscovery";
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
  ChevronUp,
  ChevronDown,
  AlertTriangle,
  RefreshCw,
  Clock,
  Layers,
  Tv,
  Heart,
} from "lucide-react";

function formatShortTime(sec) {
  if (!sec || isNaN(sec) || sec < 0) return "0:00";
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

export default function ShortsPlayerModal({
  initialVideo,
  shortsList = [],
  channels = [],
  onClose,
  favSet,
  onToggleFav,
  onSelectChannel,
}) {
  const t = useT();
  const isRtl = t.dir === "rtl";

  // Build deduplicated ordered list of valid shorts
  const orderedList = useMemo(() => {
    const list =
      Array.isArray(shortsList) && shortsList.length > 0
        ? shortsList
        : initialVideo
        ? [initialVideo]
        : [];
    const seen = new Set();
    return list.filter((v) => {
      if (!v) return false;
      const key = v.id || v.youtube_url;
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [shortsList, initialVideo]);

  const initialIdx = useMemo(() => {
    if (!initialVideo) return 0;
    const found = orderedList.findIndex(
      (v) =>
        (v.id && v.id === initialVideo.id) ||
        (v.youtube_url && v.youtube_url === initialVideo.youtube_url)
    );
    return found >= 0 ? found : 0;
  }, [orderedList, initialVideo]);

  const [currentIndex, setCurrentIndex] = useState(initialIdx);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [slideDirection, setSlideDirection] = useState(null); // "up" | "down" | null

  // Isolated Vertical Shorts Playback State Machine
  const [playbackState, setPlaybackState] = useState(PLAYBACK_STATES.LOADING);
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const [playerMode, setPlayerMode] = useState("native"); // "native" | "youtube"
  const [nativeSrc, setNativeSrc] = useState("");
  const [canFallbackToYoutube, setCanFallbackToYoutube] = useState(false);
  const [muted, setMuted] = useState(false);

  // Progress & dragging
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isDraggingProgress, setIsDraggingProgress] = useState(false);
  const [dragProgressPct, setDragProgressPct] = useState(0);

  // UI state
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [playPauseFeedback, setPlayPauseFeedback] = useState(null); // "play" | "pause" | null

  // Refs (decoupled from playback effect dependencies to prevent re-mounts)
  const sessionRef = useRef(null);
  const ytContainerRef = useRef(null);
  const ytPlayerRef = useRef(null);
  const nativeVideoRef = useRef(null);
  const progressBarRef = useRef(null);
  const pollIntervalRef = useRef(null);
  const isDraggingProgressRef = useRef(false);
  const commandLockRef = useRef(createCommandLock(140));
  const swipeLockRef = useRef(false);
  const touchGestureRef = useRef({
    active: false,
    startY: 0,
    startX: 0,
    startTime: 0,
    deltaY: 0,
  });

  const currentVideo = orderedList[currentIndex] || initialVideo;

  useEffect(() => {
    isDraggingProgressRef.current = isDraggingProgress;
  }, [isDraggingProgress]);

  // Lock background scroll & ensure vertical orientation is never locked to landscape
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    try {
      if (window.screen?.orientation?.unlock) {
        window.screen.orientation.unlock();
      }
    } catch {}
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Remember active short in sessionStorage & record activity
  useEffect(() => {
    if (!currentVideo?.id) return;
    setDescriptionExpanded(false);
    saveLastActiveShortId(currentVideo.id);
    markVideoWatched(getAccountEmail(), currentVideo.id);

    base44.entities.Video.update(currentVideo.id, {
      views_count: (currentVideo.views_count || 0) + 1,
    }).catch(() => {});
  }, [currentVideo?.id]);

  // Bounded Preloading: Preload strictly ONLY the immediate next short's poster
  useEffect(() => {
    const nextVideo =
      currentIndex + 1 < orderedList.length
        ? orderedList[currentIndex + 1]
        : null;
    if (nextVideo) {
      preloadSingleNextVideoPoster(nextVideo);
    }
  }, [currentIndex, orderedList]);

  // ─── Progress Polling (Intercepts end of short before YouTube endscreen) ─────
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

          // Loop cleanly right before YouTube's end-screen suggestion tray can trigger
          if (dNow > 1.5 && tNow >= dNow - 0.35) {
            try {
              p.seekTo(0, true);
              p.playVideo();
              setCurrentTime(0);
            } catch {}
            return;
          }

          if (!isDraggingProgressRef.current) {
            setCurrentTime(tNow);
          }
          if (dNow > 0) setDuration(dNow);
          if (tNow >= 0.25) setHasFirstFrame(true);
        } catch {}
      }, 160);
      pollIntervalRef.current = id;
      registerSessionTimer(session, id, "interval");
    },
    [stopPolling]
  );

  const mountYouTubeShortEngine = useCallback(
    async (youtubeId, session, triggerServerFallback = null) => {
      if (!youtubeId || !isSessionActive(session)) return;
      setPlayerMode("youtube");
      setNativeSrc("");

      try {
        const YT = await loadYouTubeIframeAPI();
        if (!isSessionActive(session)) return;

        if (!YT || !YT.Player || !ytContainerRef.current) {
          if (triggerServerFallback) await triggerServerFallback(youtubeId);
          else setPlaybackState(PLAYBACK_STATES.ERROR_SERVER);
          return;
        }

        ytContainerRef.current.innerHTML = "";
        const mountDiv = document.createElement("div");
        mountDiv.style.width = "100%";
        mountDiv.style.height = "100%";
        ytContainerRef.current.appendChild(mountDiv);

        const bootTimeout = setTimeout(() => {
          if (isSessionActive(session) && !ytPlayerRef.current) {
            if (triggerServerFallback) triggerServerFallback(youtubeId);
            else setPlaybackState(PLAYBACK_STATES.ERROR_SERVER);
          }
        }, 7000);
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
            loop: 1,
            playlist: youtubeId,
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
                  e.target.setVolume(100);
                }
              } catch {}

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
                startYouTubePolling(session);
              } else if (e.data === YTState.PAUSED) {
                setPlaybackState(PLAYBACK_STATES.PAUSED);
                stopPolling();
              } else if (e.data === YTState.BUFFERING) {
                setPlaybackState(PLAYBACK_STATES.BUFFERING);
              } else if (e.data === YTState.ENDED) {
                try {
                  e.target.seekTo(0, true);
                  e.target.playVideo();
                } catch {}
              }
            },
            onError: () => {
              if (!isSessionActive(session)) return;
              clearTimeout(bootTimeout);
              if (triggerServerFallback) triggerServerFallback(youtubeId);
              else setPlaybackState(PLAYBACK_STATES.ERROR_SERVER);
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
    [muted, startYouTubePolling, stopPolling]
  );

  // ─── Active Short Lifecycle (Strict 7-Step Transition Protocol) ──────────────
  useEffect(() => {
    const session = beginExclusivePlaybackSession({
      playerType: "shorts",
      videoId: currentVideo?.id || "",
      onTerminate: () => {
        stopPolling();
        destroyYouTubePlayerInstance(ytPlayerRef, ytContainerRef.current);
        releaseNativeVideoElement(nativeVideoRef.current);
      },
    });
    sessionRef.current = session;

    setPlaybackState(PLAYBACK_STATES.LOADING);
    setHasFirstFrame(false);
    setCurrentTime(0);
    setDuration(0);
    setCanFallbackToYoutube(false);

    let fallbackTriggered = false;

    const triggerServerStreamFallback = async (ytId) => {
      if (fallbackTriggered || !isSessionActive(session)) return;
      fallbackTriggered = true;
      stopPolling();
      destroyYouTubePlayerInstance(ytPlayerRef, ytContainerRef.current);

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

    const bootShortSession = async () => {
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

      await mountYouTubeShortEngine(resolved.youtubeId, session, triggerServerStreamFallback);
    };

    bootShortSession();

    return () => {
      terminatePlaybackSession(session);
    };
  }, [currentIndex, currentVideo?.id, currentVideo?.youtube_url, reloadNonce]);

  // ─── Synchronized Player Commands ────────────────────────────────────────────
  const handleCloseShorts = useCallback(() => {
    if (sessionRef.current) {
      terminatePlaybackSession(sessionRef.current);
    }
    if (typeof onClose === "function") {
      onClose();
    }
  }, [onClose]);

  const navigateShort = useCallback(
    (delta) => {
      if (swipeLockRef.current) return;
      const nextIdx = currentIndex + delta;
      if (nextIdx < 0 || nextIdx >= orderedList.length) return;

      swipeLockRef.current = true;
      setSlideDirection(delta > 0 ? "up" : "down");
      setCurrentIndex(nextIdx);

      setTimeout(() => {
        setSlideDirection(null);
        swipeLockRef.current = false;
      }, 240);
    },
    [currentIndex, orderedList.length]
  );

  const togglePlay = useCallback(() => {
    if (!commandLockRef.current()) return;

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
          setPlayPauseFeedback("pause");
        } else {
          p.playVideo();
          setPlaybackState(PLAYBACK_STATES.PLAYING);
          setPlayPauseFeedback("play");
        }
      } catch {}
    } else if (nativeVideoRef.current) {
      const v = nativeVideoRef.current;
      if (!v.paused && !v.ended) {
        v.pause();
        setPlaybackState(PLAYBACK_STATES.PAUSED);
        setPlayPauseFeedback("pause");
      } else {
        v.play()
          .then(() => {
            setPlaybackState(PLAYBACK_STATES.PLAYING);
            setPlayPauseFeedback("play");
          })
          .catch(() => {});
      }
    }

    setTimeout(() => setPlayPauseFeedback(null), 420);
  }, [playerMode, playbackState]);

  const toggleMute = useCallback(
    (e) => {
      e?.stopPropagation();
      const nextMuted = !muted;
      setMuted(nextMuted);

      if (playerMode === "youtube" && ytPlayerRef.current) {
        try {
          if (nextMuted) ytPlayerRef.current.mute();
          else {
            ytPlayerRef.current.unMute();
            ytPlayerRef.current.setVolume(100);
          }
        } catch {}
      } else if (playerMode === "native" && nativeVideoRef.current) {
        nativeVideoRef.current.muted = nextMuted;
      }
    },
    [muted, playerMode]
  );

  const seekToRatio = useCallback(
    (ratio) => {
      if (!duration || duration <= 0) return;
      const clampedRatio = Math.max(0, Math.min(1, ratio));
      const targetTime = clampedRatio * duration;
      setCurrentTime(targetTime);

      if (playerMode === "youtube" && ytPlayerRef.current?.seekTo) {
        try {
          ytPlayerRef.current.seekTo(targetTime, true);
        } catch {}
      } else if (playerMode === "native" && nativeVideoRef.current) {
        try {
          nativeVideoRef.current.currentTime = targetTime;
        } catch {}
      }
    },
    [duration, playerMode]
  );

  // ─── Vertical Swipe Navigation ───────────────────────────────────────────────
  const handleTouchStart = (e) => {
    if (
      e.target?.closest("button") ||
      e.target?.closest('[data-no-swipe="true"]')
    ) {
      touchGestureRef.current.active = false;
      return;
    }
    const touch = e.touches?.[0];
    if (!touch) return;
    touchGestureRef.current = {
      active: true,
      startY: touch.clientY,
      startX: touch.clientX,
      startTime: Date.now(),
      deltaY: 0,
    };
  };

  const handleTouchMove = (e) => {
    if (!touchGestureRef.current.active) return;
    const touch = e.touches?.[0];
    if (!touch) return;
    touchGestureRef.current.deltaY =
      touchGestureRef.current.startY - touch.clientY;
  };

  const handleTouchEnd = (e) => {
    if (!touchGestureRef.current.active) return;
    touchGestureRef.current.active = false;

    const touch = e.changedTouches?.[0];
    if (!touch) return;

    const deltaY = touchGestureRef.current.startY - touch.clientY;
    const deltaX = Math.abs(touchGestureRef.current.startX - touch.clientX);
    const elapsed = Math.max(1, Date.now() - touchGestureRef.current.startTime);
    const velocityY = Math.abs(deltaY) / elapsed;

    if (Math.abs(deltaY) > deltaX * 1.2 && (Math.abs(deltaY) > 58 || velocityY > 0.45)) {
      if (deltaY > 0) {
        navigateShort(1);
      } else {
        navigateShort(-1);
      }
    }
  };

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e) => {
      if (["INPUT", "TEXTAREA"].includes(e.target?.tagName)) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        navigateShort(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        navigateShort(-1);
      } else if (e.key === " ") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        toggleMute();
      } else if (e.key === "Escape") {
        handleCloseShorts();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigateShort, togglePlay, toggleMute, handleCloseShorts]);

  // ─── Thin Interactive Progress Indicator Handlers ───────────────────────────
  const computeProgressRatio = (clientX) => {
    if (!progressBarRef.current) return 0;
    const rect = progressBarRef.current.getBoundingClientRect();
    const raw = isRtl
      ? (rect.right - clientX) / rect.width
      : (clientX - rect.left) / rect.width;
    return Math.max(0, Math.min(1, raw));
  };

  const handleProgressPointerDown = (e) => {
    e.stopPropagation();
    if (!duration) return;
    setIsDraggingProgress(true);
    isDraggingProgressRef.current = true;
    const ratio = computeProgressRatio(e.clientX);
    setDragProgressPct(ratio * 100);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handleProgressPointerMove = (e) => {
    if (!isDraggingProgressRef.current) return;
    const ratio = computeProgressRatio(e.clientX);
    setDragProgressPct(ratio * 100);
  };

  const handleProgressPointerUp = (e) => {
    e.stopPropagation();
    if (!isDraggingProgressRef.current) return;
    const ratio = computeProgressRatio(e.clientX);
    setIsDraggingProgress(false);
    isDraggingProgressRef.current = false;
    seekToRatio(ratio);
  };

  const handleRetryShort = (e) => {
    e?.stopPropagation();
    setPlaybackState(PLAYBACK_STATES.LOADING);
    setReloadNonce((n) => n + 1);
  };

  const isPlaying = playbackState === PLAYBACK_STATES.PLAYING;
  const isSingleLoaderVisible =
    (playbackState === PLAYBACK_STATES.LOADING ||
      playbackState === PLAYBACK_STATES.BUFFERING) &&
    !isErrorState(playbackState);

  const errorDetails = isErrorState(playbackState)
    ? getErrorDescription(playbackState, t)
    : null;

  const progressPct = isDraggingProgress
    ? dragProgressPct
    : duration > 0
    ? Math.min(100, Math.max(0, (currentTime / duration) * 100))
    : 0;

  const currentYtId = extractVideoId(currentVideo?.youtube_url);
  const posterImage =
    currentVideo?.thumbnail ||
    (currentYtId ? `https://img.youtube.com/vi/${currentYtId}/hqdefault.jpg` : "");

  // Mask YouTube iframe during LOADING, initial startup (<0.25s), PAUSED, or ENDED
  // so YouTube's internal pause suggestions and bottom bar are NEVER visible.
  const shouldMaskYouTubeOverlay =
    playerMode === "youtube" &&
    (!hasFirstFrame ||
      currentTime < 0.25 ||
      playbackState === PLAYBACK_STATES.PAUSED ||
      playbackState === PLAYBACK_STATES.ENDED ||
      playbackState === PLAYBACK_STATES.LOADING);

  const channelObj = useMemo(() => {
    if (!currentVideo) return null;
    return (
      channels.find(
        (c) =>
          (currentVideo.channel_id && c.id === currentVideo.channel_id) ||
          (currentVideo.channel_name && c.name === currentVideo.channel_name)
      ) || null
    );
  }, [channels, currentVideo]);

  const channelTitle = channelObj?.name || currentVideo?.channel_name || "";

  const shortsModalTree = (
    <div
      data-testid="shorts-player-modal-root"
      className="fixed inset-0 z-[9999] bg-[#080D11] flex items-center justify-center select-none overflow-hidden"
      dir="rtl"
      style={{
        paddingTop: "env(safe-area-inset-top, 0px)",
        paddingBottom: "env(safe-area-inset-bottom, 0px)",
      }}
    >
      {/* Desktop Prev/Next Navigation Controls Outside Frame */}
      {orderedList.length > 1 && (
        <div className="hidden md:flex flex-col gap-3 fixed end-8 top-1/2 -translate-y-1/2 z-40">
          <button
            type="button"
            onClick={() => navigateShort(-1)}
            disabled={currentIndex === 0}
            className="w-11 h-11 rounded-2xl bg-[#11191F] hover:bg-[#155E75] disabled:opacity-30 text-[#FFFFFF] border border-[#26343B] flex items-center justify-center transition-colors cursor-pointer shadow-lg"
            title={t.prevShortTip || "المقطع السابق"}
          >
            <ChevronUp className="w-5 h-5 text-[#A5F3FC]" />
          </button>
          <button
            type="button"
            onClick={() => navigateShort(1)}
            disabled={currentIndex >= orderedList.length - 1}
            className="w-11 h-11 rounded-2xl bg-[#11191F] hover:bg-[#155E75] disabled:opacity-30 text-[#FFFFFF] border border-[#26343B] flex items-center justify-center transition-colors cursor-pointer shadow-lg"
            title={t.nextShortTip || "المقطع التالي"}
          >
            <ChevronDown className="w-5 h-5 text-[#A5F3FC]" />
          </button>
        </div>
      )}

      {/* 9:16 Vertical Viewport Container */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className={`relative w-full h-full sm:h-[92vh] sm:max-w-[430px] sm:aspect-[9/16] bg-[#080D11] sm:rounded-3xl sm:border sm:border-[#26343B] overflow-hidden shadow-2xl flex flex-col justify-between transition-transform duration-200 ${
          slideDirection === "up"
            ? "-translate-y-1.5"
            : slideDirection === "down"
            ? "translate-y-1.5"
            : "translate-y-0"
        }`}
      >
        {/* Video Media Layer — Respects Original Video Dimensions over #080D11 */}
        <div className="absolute inset-0 bg-[#080D11] flex items-center justify-center overflow-hidden">
          <div
            ref={ytContainerRef}
            className={`w-full h-full flex items-center justify-center pointer-events-none ${
              playerMode === "youtube" ? "block" : "hidden"
            }`}
          />

          {playerMode === "native" && nativeSrc && (
            <video
              ref={nativeVideoRef}
              src={nativeSrc}
              className="w-full h-full object-contain bg-[#080D11]"
              playsInline
              autoPlay
              loop
              muted={muted}
              controls={false}
              disablePictureInPicture
              controlsList="nodownload nofullscreen noremoteplayback"
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration || 0;
                if (d > 0) setDuration(d);
                setPlaybackState(PLAYBACK_STATES.READY);
              }}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                if (!isDraggingProgressRef.current) {
                  setCurrentTime(v.currentTime || 0);
                }
                if (v.duration > 0) setDuration(v.duration);
                if (v.currentTime > 0.1) setHasFirstFrame(true);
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
              onError={() => {
                if (canFallbackToYoutube && currentYtId && sessionRef.current) {
                  setCanFallbackToYoutube(false);
                  mountYouTubeShortEngine(currentYtId, sessionRef.current, null);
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

          {/* Clean DAR AL TAWHID Shield — Covers YouTube pause/start/end overlays completely */}
          {((!hasFirstFrame && !isErrorState(playbackState)) ||
            shouldMaskYouTubeOverlay) && (
            <div
              data-testid="shorts-clean-frame-shield"
              className="absolute inset-0 z-10 bg-[#080D11] flex items-center justify-center pointer-events-none"
            >
              {posterImage && (
                <img
                  src={posterImage}
                  alt={currentVideo?.title || ""}
                  className="w-full h-full object-contain opacity-65"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#080D11] via-[#080D11]/30 to-[#080D11]/80" />
            </div>
          )}
        </div>

        {/* Center Tap Area for Play / Pause */}
        {!isErrorState(playbackState) && (
          <div
            onClick={togglePlay}
            className="absolute inset-0 z-20 cursor-pointer"
          />
        )}

        {/* Strictly ONE Loading Spinner inside the Shorts Player */}
        {isSingleLoaderVisible && (
          <div
            data-testid="single-shorts-loading-indicator"
            className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none"
          >
            <div className="w-14 h-14 rounded-full bg-[#11191F]/90 border border-[#26343B] flex items-center justify-center shadow-xl">
              <div className="w-8 h-8 rounded-full border-2 border-[#A5F3FC]/25 border-t-[#0891B2] animate-spin" />
            </div>
          </div>
        )}

        {/* Play / Pause Tap Feedback Indicator */}
        {(playPauseFeedback || (!isPlaying && !isSingleLoaderVisible && !errorDetails)) && (
          <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
            <div className="w-16 h-16 rounded-full bg-[#11191F]/85 border border-[#26343B] flex items-center justify-center shadow-2xl">
              {isPlaying ? (
                <Pause className="w-7 h-7 text-[#A5F3FC] fill-current" />
              ) : (
                <Play className="w-7 h-7 text-[#A5F3FC] fill-current translate-x-0.5" />
              )}
            </div>
          </div>
        )}

        {/* Error State Overlay with Retry Button */}
        {errorDetails && (
          <div className="absolute inset-0 z-40 bg-[#080D11]/95 flex flex-col items-center justify-center p-6 text-center">
            <div className="w-14 h-14 rounded-2xl bg-[#11191F] border border-[#26343B] flex items-center justify-center mb-3">
              <AlertTriangle className="w-7 h-7 text-[#A5F3FC]" />
            </div>
            <h3 className="text-[#FFFFFF] font-bold text-base mb-1">
              {errorDetails.title}
            </h3>
            <p className="text-[#AAB7BE] text-xs max-w-xs mb-5">
              {errorDetails.subtitle}
            </p>
            <button
              type="button"
              onClick={handleRetryShort}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#155E75] hover:bg-[#0891B2] text-[#FFFFFF] font-semibold text-xs transition-colors cursor-pointer shadow-lg"
            >
              <RefreshCw className="w-4 h-4" />
              <span>{t.retryBtn || "إعادة المحاولة"}</span>
            </button>
          </div>
        )}

        {/* Top Essential Control Bar: Back/Close, Play/Pause, Sound (Mute/Unmute) — Zero Duplicates */}
        <div
          data-no-swipe="true"
          className="relative z-30 p-3.5 bg-gradient-to-b from-[#080D11]/90 via-[#080D11]/45 to-transparent flex items-center justify-between gap-2"
        >
          {/* Back / Close Button */}
          <button
            type="button"
            onClick={handleCloseShorts}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#11191F]/90 hover:bg-[#155E75] text-[#FFFFFF] border border-[#26343B] text-xs font-semibold transition-colors cursor-pointer shadow-md"
            aria-label={t.playerBackAndClose || "رجوع وإغلاق"}
          >
            <ArrowRight className="w-4 h-4 text-[#A5F3FC]" />
            <span>{t.backBtn || "رجوع"}</span>
          </button>

          {/* Essential Playback Controls: Favorite + Play/Pause + Mute/Unmute */}
          <div className="flex items-center gap-2">
            {typeof onToggleFav === "function" && currentVideo?.id && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFav(currentVideo);
                }}
                className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer shadow-md ${
                  favSet instanceof Set && favSet.has(currentVideo.id)
                    ? "bg-rose-500/20 border-rose-500/50 text-rose-400"
                    : "bg-[#11191F]/90 hover:bg-[#155E75] text-[#FFFFFF] border-[#26343B]"
                }`}
                title={
                  favSet instanceof Set && favSet.has(currentVideo.id)
                    ? t.removeFav || "إزالة من المفضلة"
                    : t.addFav || "إضافة إلى المفضلة"
                }
              >
                <Heart
                  className={`w-4 h-4 ${
                    favSet instanceof Set && favSet.has(currentVideo.id)
                      ? "fill-current text-rose-500"
                      : "text-[#A5F3FC]"
                  }`}
                />
              </button>
            )}

            {/* Play / Pause Button */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                togglePlay();
              }}
              className="w-9 h-9 rounded-xl bg-[#11191F]/90 hover:bg-[#155E75] text-[#FFFFFF] border border-[#26343B] flex items-center justify-center transition-colors cursor-pointer shadow-md"
              title={isPlaying ? (t.pauseBtn || "إيقاف مؤقت") : (t.play || "تشغيل")}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 text-[#A5F3FC] fill-current" />
              ) : (
                <Play className="w-4 h-4 text-[#A5F3FC] fill-current" />
              )}
            </button>

            {/* Sound (Mute / Unmute) Button */}
            <button
              type="button"
              onClick={toggleMute}
              className="w-9 h-9 rounded-xl bg-[#11191F]/90 hover:bg-[#155E75] text-[#FFFFFF] border border-[#26343B] flex items-center justify-center transition-colors cursor-pointer shadow-md"
              title={muted ? (t.unmute || "تشغيل الصوت") : (t.mute || "كتم الصوت")}
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-[#A5F3FC]" />
              ) : (
                <Volume2 className="w-4 h-4 text-[#A5F3FC]" />
              )}
            </button>
          </div>
        </div>

        {/* Bottom Overlay: Concise Title, Concise Metadata, and Thin Interactive Progress Indicator */}
        <div
          key={currentVideo?.id || currentIndex}
          data-no-swipe="true"
          className="relative z-30 bg-gradient-to-t from-[#080D11] via-[#080D11]/90 to-transparent pt-10 pb-3 px-4 flex flex-col gap-2.5"
        >
          {/* Concise Metadata Badges */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#AAB7BE]">
              {channelTitle && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (typeof onSelectChannel === "function" && currentVideo?.channel_id) {
                      onSelectChannel(currentVideo.channel_id);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#11191F]/90 hover:bg-[#155E75]/60 border border-[#26343B] text-[#FFFFFF] font-medium cursor-pointer"
                >
                  <Tv className="w-3 h-3 text-[#0891B2]" />
                  <span className="truncate max-w-[140px]">{channelTitle}</span>
                </button>
              )}

              {currentVideo?.category && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#11191F]/90 border border-[#26343B]">
                  <Layers className="w-3 h-3 text-[#0891B2]" />
                  <span>{catLabel(currentVideo.category, t)}</span>
                </span>
              )}

              {duration > 0 && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#11191F]/90 border border-[#26343B] text-[#A5F3FC] font-mono"
                  dir="ltr"
                >
                  <Clock className="w-3 h-3 text-[#0891B2]" />
                  <span>
                    {formatShortTime(currentTime)} / {formatShortTime(duration)}
                  </span>
                </span>
              )}
            </div>

            {orderedList.length > 1 && (
              <span
                className="px-2 py-0.5 rounded-lg bg-[#11191F]/90 border border-[#26343B] text-[10px] font-mono text-[#AAB7BE]"
                dir="ltr"
              >
                {currentIndex + 1} / {orderedList.length}
              </span>
            )}
          </div>

          {/* Concise Video Title & Optional Description */}
          <div>
            <h2 className="text-sm sm:text-base font-bold text-[#FFFFFF] leading-snug line-clamp-2">
              {currentVideo?.title || t.playerShortVideoFallback || "مقطع قصير"}
            </h2>

            {currentVideo?.description && (
              <div className="mt-1">
                <p
                  className={`text-xs text-[#AAB7BE] leading-relaxed ${
                    descriptionExpanded ? "max-h-28 overflow-y-auto" : "line-clamp-1"
                  }`}
                >
                  {currentVideo.description}
                </p>
                {currentVideo.description.length > 65 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDescriptionExpanded((v) => !v);
                    }}
                    className="mt-0.5 text-[11px] font-semibold text-[#A5F3FC] hover:underline cursor-pointer"
                  >
                    {descriptionExpanded
                      ? t.profileShowLessActivities || "عرض أقل"
                      : t.moreOptionsBtn || "المزيد"}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Thin Interactive Progress Indicator */}
          <div
            ref={progressBarRef}
            onPointerDown={handleProgressPointerDown}
            onPointerMove={handleProgressPointerMove}
            onPointerUp={handleProgressPointerUp}
            onPointerCancel={handleProgressPointerUp}
            className="w-full h-4 flex items-center cursor-pointer group touch-none"
          >
            <div className="w-full h-1 group-hover:h-1.5 bg-[#26343B] rounded-full overflow-hidden relative transition-all">
              <div
                className="absolute top-0 bottom-0 bg-gradient-to-r from-[#155E75] via-[#0891B2] to-[#A5F3FC] transition-all duration-75"
                style={{
                  [isRtl ? "right" : "left"]: 0,
                  width: `${progressPct}%`,
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined" && document.body) {
    return createPortal(shortsModalTree, document.body);
  }
  return shortsModalTree;
}
