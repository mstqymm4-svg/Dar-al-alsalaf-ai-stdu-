import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  X, ChevronUp, ChevronDown, Heart, Tv,
  Play, Pause, Volume2, VolumeX,
  FastForward, Rewind, Download, CheckCircle2, Loader2,
  MessageSquare,
  Plus, Trash2, RefreshCw, AlertCircle
} from "lucide-react";
import { toast } from "sonner";
import {
  extractVideoId,
  isDirectVideoUrl,
  loadYouTubeIframeAPI,
  resolveYoutubeDirectStreamUrl,
} from "@/lib/youtubeMeta";
import {
  isVideoDownloadedOffline,
  getOfflineVideoBlobUrl,
  downloadVideoForOffline,
  removeOfflineVideo,
} from "@/lib/offlineDB";
import {
  saveLastActiveShortId,
  getFollowedChannels,
  toggleFollowedChannel,
} from "@/lib/videoDiscovery";
import { getActiveUser } from "@/lib/activeUser";
import { useT } from "@/lib/i18n";
import { catLabel } from "@/lib/i18n-terms";

function fmt(s) {
  if (!s || isNaN(s) || s < 0) return "0:00";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
}

const SPEEDS = [1, 1.25, 1.5, 2];

export default function ShortsPlayerModal({
  initialVideo,
  shortsList = [],
  channels = [],
  favSet = new Set(),
  onToggleFav,
  onSelectChannel,
  onClose,
}) {
  const startIndex = useMemo(() => {
    const idx = shortsList.findIndex((v) => v.id === initialVideo?.id);
    return idx >= 0 ? idx : 0;
  }, [shortsList, initialVideo?.id]);

  const t = useT();
  const [currentIndex, setCurrentIndex] = useState(startIndex);
  const [user, setUser] = useState(null);
  const qc = useQueryClient();

  // Playback state for the active Short
  const [isPlaying, setIsPlaying] = useState(true);
  const [userPaused, setUserPaused] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(100);
  const [speed, setSpeed] = useState(1);
  const [loopShort, setLoopShort] = useState(true);
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isBuffering, setIsBuffering] = useState(true);
  const [isSlideReady, setIsSlideReady] = useState(false);
  const [playbackError, setPlaybackError] = useState(false);
  const [showCenterFeedback, setShowCenterFeedback] = useState(null);
  const [doubleTapRipple, setDoubleTapRipple] = useState(null);
  const [heartBurst, setHeartBurst] = useState(false);
  const [expandedDesc, setExpandedDesc] = useState(false);
  const [isDraggingProgress, setIsDraggingProgress] = useState(false);
  const [dragPct, setDragPct] = useState(null);

  // Interactive drawers & menus tied to currentVideo.id
  const [showNotesDrawer, setShowNotesDrawer] = useState(false);
  const [noteInput, setNoteInput] = useState("");
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [followedSet, setFollowedSet] = useState(() => getFollowedChannels("guest"));

  // Offline & stream fallback state for active Short
  const [isOfflineSaved, setIsOfflineSaved] = useState(false);
  const [offlineBlobUrl, setOfflineBlobUrl] = useState(null);
  const [checkingOffline, setCheckingOffline] = useState(true);
  const [downloadingOffline, setDownloadingOffline] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [serverFallbackStreamUrl, setServerFallbackStreamUrl] = useState(null);

  // Monotonic generation token to guarantee single active player & cancel stale loads
  const loadGenRef = useRef(0);

  // Player DOM & engine references (Strictly ONE active playback instance at any moment)
  const viewportRef = useRef(null);
  const deckRef = useRef(null);
  const ytHostRef = useRef(null);
  const ytPlayerRef = useRef(null);
  const ytLoadedVideoIdRef = useRef(null);
  const nativeVideoRef = useRef(null);
  const progressRef = useRef(null);
  const pollRef = useRef(null);
  const feedbackTimerRef = useRef(null);
  const tapTimerRef = useRef(null);
  const lastTapRef = useRef({ time: 0, x: 0, y: 0 });
  const swipeTransitionTimerRef = useRef(null);
  const isAnimatingSwipeRef = useRef(false);

  // High-FPS touch drag state
  const dragStateRef = useRef({
    active: false,
    startY: 0,
    startX: 0,
    startTime: 0,
    deltaY: 0,
    lockedAxis: null, // 'y' | 'x' | null
  });

  useEffect(() => {
    getActiveUser()
      .then((u) => {
        setUser(u);
        setFollowedSet(getFollowedChannels(u?.email || "guest"));
      })
      .catch(() => {});
  }, []);

  // Keep currentIndex in bounds if shortsList changes
  useEffect(() => {
    if (currentIndex >= shortsList.length && shortsList.length > 0) {
      setCurrentIndex(shortsList.length - 1);
    }
  }, [shortsList.length, currentIndex]);

  const currentVideo = shortsList[currentIndex] || initialVideo;
  const prevVideo = currentIndex > 0 ? shortsList[currentIndex - 1] : null;
  const nextVideo =
    currentIndex < shortsList.length - 1 ? shortsList[currentIndex + 1] : null;

  const activeVidId = useMemo(
    () => extractVideoId(currentVideo?.youtube_url),
    [currentVideo?.youtube_url]
  );

  const isDirectFile = useMemo(
    () =>
      Boolean(offlineBlobUrl) ||
      Boolean(serverFallbackStreamUrl) ||
      isDirectVideoUrl(currentVideo?.youtube_url),
    [offlineBlobUrl, serverFallbackStreamUrl, currentVideo?.youtube_url]
  );

  const activeDirectSrc = useMemo(
    () =>
      offlineBlobUrl ||
      serverFallbackStreamUrl ||
      currentVideo?.youtube_url ||
      "",
    [offlineBlobUrl, serverFallbackStreamUrl, currentVideo?.youtube_url]
  );

  // Persist active Short ID in sessionStorage so returning restores exact position
  useEffect(() => {
    if (currentVideo?.id) {
      saveLastActiveShortId(currentVideo.id);
    }
  }, [currentVideo?.id]);

  // Helper to resolve channel object for any video
  const resolveChannelForVideo = useCallback(
    (vid) => {
      if (!vid) return null;
      return (
        channels.find(
          (c) =>
            (vid.channel_id && c.id === vid.channel_id) ||
            (vid.channel_name && c.name === vid.channel_name)
        ) || null
      );
    },
    [channels]
  );

  const currentChannel = useMemo(
    () => resolveChannelForVideo(currentVideo),
    [resolveChannelForVideo, currentVideo]
  );

  const currentChannelKey = useMemo(
    () =>
      currentChannel?.id ||
      currentVideo?.channel_id ||
      currentChannel?.name ||
      currentVideo?.channel_name ||
      "",
    [currentChannel, currentVideo]
  );

  const isChannelFollowed = useMemo(
    () => Boolean(currentChannelKey && followedSet.has(currentChannelKey)),
    [currentChannelKey, followedSet]
  );

  // Bookmarks (Save) & Notes (Comments) queries strictly keyed by currentVideo.id
  const { data: videoBookmarks = [] } = useQuery({
    queryKey: ["vbm", currentVideo?.id, user?.email || "guest"],
    queryFn: () =>
      base44.entities.VideoBookmark.filter(
        { video_id: currentVideo.id, user_email: user?.email || "guest" },
        "timestamp"
      ),
    enabled: !!currentVideo?.id,
  });

  const { data: videoNotes = [] } = useQuery({
    queryKey: ["vnotes", currentVideo?.id],
    queryFn: () =>
      base44.entities.VideoNote.filter(
        { video_id: currentVideo.id },
        "-created_date"
      ),
    enabled: !!currentVideo?.id,
  });

  const isVideoBookmarked = videoBookmarks.length > 0;

  // Centralized teardown of active playback engines
  const teardownActiveEngines = useCallback((destroyYt = true) => {
    clearInterval(pollRef.current);
    pollRef.current = null;

    if (nativeVideoRef.current) {
      try {
        nativeVideoRef.current.pause();
        nativeVideoRef.current.removeAttribute("src");
        nativeVideoRef.current.load();
      } catch {}
    }

    if (ytPlayerRef.current) {
      try {
        if (typeof ytPlayerRef.current.stopVideo === "function") {
          ytPlayerRef.current.stopVideo();
        }
      } catch {}
      if (destroyYt) {
        try {
          if (typeof ytPlayerRef.current.destroy === "function") {
            ytPlayerRef.current.destroy();
          }
        } catch {}
        ytPlayerRef.current = null;
        ytLoadedVideoIdRef.current = null;
        if (ytHostRef.current) {
          ytHostRef.current.innerHTML = "";
        }
      }
    }
  }, []);

  // Cleanup on modal unmount
  useEffect(() => {
    return () => {
      loadGenRef.current += 1;
      clearTimeout(feedbackTimerRef.current);
      clearTimeout(tapTimerRef.current);
      clearTimeout(swipeTransitionTimerRef.current);
      teardownActiveEngines(true);
    };
  }, [teardownActiveEngines]);

  // Step 1: On slide switch (`currentVideo?.id`), reset slide state & check offline storage
  useEffect(() => {
    let active = true;
    let currentBlobUrl = null;

    // Invalidate all previous async operations immediately
    loadGenRef.current += 1;
    // Pause/stop previous playback immediately before loading next Short
    teardownActiveEngines(false);

    setCheckingOffline(true);
    setServerFallbackStreamUrl(null);
    setPlaybackError(false);
    setIsSlideReady(false);
    setIsBuffering(true);
    setIsPlaying(true);
    setUserPaused(false);
    setCurrentTime(0);
    setDuration(0);
    setExpandedDesc(false);
    setShowNotesDrawer(false);
    setShowMoreMenu(false);

    const checkOffline = async () => {
      if (!currentVideo?.id) {
        if (active) setCheckingOffline(false);
        return;
      }
      try {
        const saved = await isVideoDownloadedOffline(currentVideo.id);
        if (!active) return;
        setIsOfflineSaved(saved);
        if (saved) {
          const bRes = await getOfflineVideoBlobUrl(currentVideo.id);
          const bUrl = typeof bRes === "string" ? bRes : bRes?.blobUrl || null;
          if (!active) {
            if (bUrl) URL.revokeObjectURL(bUrl);
            return;
          }
          currentBlobUrl = bUrl;
          setOfflineBlobUrl(bUrl);
        } else {
          setOfflineBlobUrl(null);
        }
      } catch {
        if (active) setOfflineBlobUrl(null);
      } finally {
        if (active) setCheckingOffline(false);
      }
    };

    checkOffline();

    return () => {
      active = false;
      if (currentBlobUrl) {
        URL.revokeObjectURL(currentBlobUrl);
      }
    };
  }, [currentVideo?.id, teardownActiveEngines]);

  // Intelligent preload of ONLY the next Short (`nextVideo`) once current Short is ready
  useEffect(() => {
    if (!isSlideReady || !nextVideo) return;
    const nextYtId = extractVideoId(nextVideo.youtube_url);
    if (nextYtId) {
      const img = new Image();
      img.src =
        nextVideo.thumbnail ||
        `https://img.youtube.com/vi/${nextYtId}/hqdefault.jpg`;
    }
  }, [isSlideReady, nextVideo]);

  const triggerCenterFeedback = useCallback((type) => {
    setShowCenterFeedback(type);
    clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => {
      setShowCenterFeedback(null);
    }, 600);
  }, []);

  // Poll YouTube player progress
  const startPoll = useCallback((gen) => {
    clearInterval(pollRef.current);
    pollRef.current = setInterval(() => {
      if (gen !== loadGenRef.current) {
        clearInterval(pollRef.current);
        return;
      }
      const p = ytPlayerRef.current;
      if (!p || typeof p.getCurrentTime !== "function") return;
      try {
        const t = p.getCurrentTime() || 0;
        const d = p.getDuration() || 0;
        if (!isDraggingProgress) {
          setCurrentTime(t);
        }
        if (d > 0) setDuration(d);
        if (t > 0.05) {
          setIsSlideReady(true);
          setIsBuffering(false);
        }
      } catch {}
    }, 150);
  }, [isDraggingProgress]);

  // Deterministic fallback to server MP4 stream ONLY if a valid stream URL is actually available
  const activateServerStreamFallback = useCallback(
    async (gen, ytId) => {
      if (!ytId || gen !== loadGenRef.current) return;
      const resolvedUrl = await resolveYoutubeDirectStreamUrl(ytId);
      if (gen !== loadGenRef.current) return;
      if (resolvedUrl) {
        // Destroy YT.Player ONLY after confirming a valid direct stream URL exists
        teardownActiveEngines(true);
        setIsBuffering(true);
        setServerFallbackStreamUrl(resolvedUrl);
      } else if (!ytPlayerRef.current) {
        setIsBuffering(false);
        setPlaybackError(true);
      }
    },
    [teardownActiveEngines]
  );

  // Step 2: Mount/control the active playback engine (Strictly ONE engine at a time)
  useEffect(() => {
    if (checkingOffline) return;

    const gen = ++loadGenRef.current;

    if (isDirectFile) {
      // Using native <video>; ensure YT.Player is completely destroyed
      teardownActiveEngines(true);
      return;
    }

    if (!activeVidId) {
      setIsBuffering(false);
      setPlaybackError(true);
      return;
    }

    let cancelled = false;
    let startupWatchdog = null;

    const applyPlayerSettings = (player) => {
      try {
        if (isMuted) {
          player.mute?.();
        } else {
          player.unMute?.();
          player.setVolume?.(volume);
        }
        player.setPlaybackRate?.(speed);
      } catch {}
    };

    const mountOrReuseYouTubePlayer = async () => {
      try {
        const YT = await loadYouTubeIframeAPI();
        if (cancelled || gen !== loadGenRef.current || !ytHostRef.current) return;

        // Watchdog: if YT.Player hasn't transitioned to PLAYING within 3s (e.g. mobile WebView blocked unmuted autoplay),
        // reveal the player surface and retry playback (with mute fallback if needed) instead of destroying the working player!
        startupWatchdog = setTimeout(() => {
          if (cancelled || gen !== loadGenRef.current) return;
          const p = ytPlayerRef.current;
          let st = -1;
          try {
            st = p && typeof p.getPlayerState === "function" ? p.getPlayerState() : -1;
          } catch {}
          if (st !== 1 && st !== 2) {
            setIsSlideReady(true);
            setIsBuffering(false);
            try {
              p?.playVideo?.();
            } catch {}
          }
        }, 3000);

        const existingPlayer = ytPlayerRef.current;
        if (
          existingPlayer &&
          typeof existingPlayer.loadVideoById === "function" &&
          ytHostRef.current.querySelector("iframe")
        ) {
          try {
            if (ytLoadedVideoIdRef.current !== activeVidId) {
              ytLoadedVideoIdRef.current = activeVidId;
              existingPlayer.loadVideoById({
                videoId: activeVidId,
                startSeconds: 0,
              });
            } else {
              existingPlayer.seekTo?.(0, true);
              existingPlayer.playVideo?.();
            }
            applyPlayerSettings(existingPlayer);
            setIsSlideReady(true);
            setIsBuffering(false);
            startPoll(gen);
            return;
          } catch {
            teardownActiveEngines(true);
          }
        }

        // Clean container before creating single YT.Player instance
        teardownActiveEngines(true);
        const mountDiv = document.createElement("div");
        mountDiv.style.width = "100%";
        mountDiv.style.height = "100%";
        ytHostRef.current.appendChild(mountDiv);
        ytLoadedVideoIdRef.current = activeVidId;

        ytPlayerRef.current = new YT.Player(mountDiv, {
          videoId: activeVidId,
          width: "100%",
          height: "100%",
          host: "https://www.youtube.com",
          playerVars: {
            autoplay: 1,
            controls: 0,
            modestbranding: 1,
            rel: 0,
            showinfo: 0,
            iv_load_policy: 3,
            playsinline: 1,
            disablekb: 1,
            fs: 0,
            hl: "ar",
            enablejsapi: 1,
          },
          events: {
            onReady: (e) => {
              if (cancelled || gen !== loadGenRef.current) return;
              const d = e.target.getDuration?.() || 0;
              if (d > 0) setDuration(d);
              setIsSlideReady(true);
              setIsBuffering(false);
              applyPlayerSettings(e.target);
              try {
                e.target.playVideo();
              } catch {}
              startPoll(gen);
            },
            onStateChange: (e) => {
              if (cancelled || gen !== loadGenRef.current) return;
              const S = window.YT?.PlayerState;
              if (!S) return;

              if (e.data === S.PLAYING) {
                clearTimeout(startupWatchdog);
                setIsPlaying(true);
                setUserPaused(false);
                setIsBuffering(false);
                setIsSlideReady(true);
                setPlaybackError(false);
                const d = e.target.getDuration?.() || 0;
                if (d > 0) setDuration(d);
                startPoll(gen);
              } else if (e.data === S.PAUSED) {
                setIsPlaying(false);
                setIsBuffering(false);
                setIsSlideReady(true);
              } else if (e.data === S.BUFFERING) {
                setIsBuffering(true);
              } else if (e.data === S.CUED || e.data === -1) {
                clearTimeout(startupWatchdog);
                setIsSlideReady(true);
                setIsBuffering(false);
                try {
                  e.target.playVideo();
                } catch {}
              } else if (e.data === S.ENDED) {
                if (loopShort) {
                  try {
                    e.target.seekTo(0, true);
                    e.target.playVideo();
                  } catch {}
                } else if (autoAdvance && currentIndex < shortsList.length - 1) {
                  animateToSlide("next");
                } else {
                  try {
                    e.target.seekTo(0, true);
                    e.target.playVideo();
                  } catch {}
                }
              }
            },
            onError: () => {
              if (cancelled || gen !== loadGenRef.current) return;
              clearTimeout(startupWatchdog);
              activateServerStreamFallback(gen, activeVidId);
            },
          },
        });
      } catch {
        if (!cancelled && gen === loadGenRef.current) {
          activateServerStreamFallback(gen, activeVidId);
        }
      }
    };

    mountOrReuseYouTubePlayer();

    return () => {
      cancelled = true;
      clearTimeout(startupWatchdog);
      clearInterval(pollRef.current);
    };
  }, [
    activeVidId,
    isDirectFile,
    checkingOffline,
    currentVideo?.id,
    activateServerStreamFallback,
    startPoll,
    teardownActiveEngines,
  ]);

  // Apply deck Y translation directly to DOM for 60fps swipe responsiveness
  const setDeckTransform = useCallback((offsetPx, animate = false) => {
    const el = deckRef.current;
    if (!el) return;
    if (animate) {
      el.style.transition = "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)";
    } else {
      el.style.transition = "none";
    }
    el.style.transform = `translate3d(0, ${offsetPx}px, 0)`;
  }, []);

  // Animate vertical slide transition (next / prev)
  const animateToSlide = useCallback(
    (direction) => {
      if (isAnimatingSwipeRef.current) return;
      const canNext = currentIndex < shortsList.length - 1;
      const canPrev = currentIndex > 0;

      if (direction === "next" && !canNext) {
        setDeckTransform(0, true);
        return;
      }
      if (direction === "prev" && !canPrev) {
        setDeckTransform(0, true);
        return;
      }

      const vh = viewportRef.current?.clientHeight || window.innerHeight || 700;
      const targetOffset = direction === "next" ? -vh : vh;

      isAnimatingSwipeRef.current = true;
      // Immediately pause current video before starting transition
      try {
        if (isDirectFile && nativeVideoRef.current) {
          nativeVideoRef.current.pause();
        } else if (ytPlayerRef.current?.pauseVideo) {
          ytPlayerRef.current.pauseVideo();
        }
      } catch {}

      setDeckTransform(targetOffset, true);

      clearTimeout(swipeTransitionTimerRef.current);
      swipeTransitionTimerRef.current = setTimeout(() => {
        setDeckTransform(0, false);
        setCurrentIndex((prev) =>
          direction === "next"
            ? Math.min(shortsList.length - 1, prev + 1)
            : Math.max(0, prev - 1)
        );
        isAnimatingSwipeRef.current = false;
      }, 270);
    },
    [currentIndex, shortsList.length, isDirectFile, setDeckTransform]
  );

  const goNext = useCallback(() => {
    if (currentIndex < shortsList.length - 1) {
      animateToSlide("next");
    }
  }, [currentIndex, shortsList.length, animateToSlide]);

  const goPrev = useCallback(() => {
    if (currentIndex > 0) {
      animateToSlide("prev");
    }
  }, [currentIndex, animateToSlide]);

  // Toggle Play / Pause for active Short
  const togglePlay = useCallback(() => {
    if (isDirectFile) {
      const v = nativeVideoRef.current;
      if (!v) return;
      if (v.paused) {
        setUserPaused(false);
        v.play().catch(() => {});
        setIsPlaying(true);
        triggerCenterFeedback("play");
      } else {
        setUserPaused(true);
        v.pause();
        setIsPlaying(false);
        triggerCenterFeedback("pause");
      }
      return;
    }

    const p = ytPlayerRef.current;
    if (!p) return;
    try {
      const state = typeof p.getPlayerState === "function" ? p.getPlayerState() : -1;
      if (state === 1) {
        setUserPaused(true);
        p.pauseVideo();
        setIsPlaying(false);
        triggerCenterFeedback("pause");
      } else {
        setUserPaused(false);
        p.playVideo();
        setIsPlaying(true);
        triggerCenterFeedback("play");
      }
    } catch {}
  }, [isDirectFile, triggerCenterFeedback]);

  // Toggle Mute / Unmute
  const toggleMute = useCallback(
    (e) => {
      if (e) e.stopPropagation();
      if (isDirectFile) {
        const v = nativeVideoRef.current;
        if (!v) return;
        const next = !isMuted;
        v.muted = next;
        setIsMuted(next);
        triggerCenterFeedback(next ? "mute" : "unmute");
        return;
      }
      const p = ytPlayerRef.current;
      if (!p) return;
      try {
        if (isMuted) {
          p.unMute?.();
          p.setVolume?.(volume || 100);
          setIsMuted(false);
          triggerCenterFeedback("unmute");
        } else {
          p.mute?.();
          setIsMuted(true);
          triggerCenterFeedback("mute");
        }
      } catch {}
    },
    [isDirectFile, isMuted, volume, triggerCenterFeedback]
  );

  // Seek within active Short
  const seekTo = useCallback(
    (sec) => {
      const target = Math.max(0, Math.min(sec, duration || 60));
      setCurrentTime(target);
      if (isDirectFile) {
        if (nativeVideoRef.current) {
          nativeVideoRef.current.currentTime = target;
        }
        return;
      }
      try {
        ytPlayerRef.current?.seekTo?.(target, true);
      } catch {}
    },
    [duration, isDirectFile]
  );

  const skipBy = useCallback(
    (delta) => {
      const cur = isDirectFile
        ? nativeVideoRef.current?.currentTime ?? currentTime
        : ytPlayerRef.current?.getCurrentTime?.() ?? currentTime;
      seekTo(cur + delta);
      triggerCenterFeedback(delta > 0 ? "forward" : "rewind");
    },
    [isDirectFile, currentTime, seekTo, triggerCenterFeedback]
  );

  const cycleSpeed = useCallback(
    (e) => {
      if (e) e.stopPropagation();
      const idx = SPEEDS.indexOf(speed);
      const next = SPEEDS[(idx + 1) % SPEEDS.length];
      setSpeed(next);
      if (isDirectFile) {
        if (nativeVideoRef.current) {
          nativeVideoRef.current.playbackRate = next;
        }
      } else {
        try {
          ytPlayerRef.current?.setPlaybackRate?.(next);
        } catch {}
      }
      toast.success(`${t.playbackSpeed || "سرعة التشغيل"}: ${next}x`);
    },
    [speed, isDirectFile, t]
  );

  // ───────────────────────────────────────────────────────────────────────────
  // Explicit Active-Video-Bound Button Actions (Every action binds to targetVideo.id)
  // ───────────────────────────────────────────────────────────────────────────

  // 1. Like / Favorite (Heart)
  const handleToggleFav = useCallback(
    (e, targetVideo = currentVideo) => {
      if (e) e.stopPropagation();
      if (!targetVideo?.id) return;
      if (onToggleFav) {
        onToggleFav(targetVideo);
      }
    },
    [currentVideo, onToggleFav]
  );

  // 2. Save / Bookmark (Bookmark)
  const toggleBookmarkMutation = useMutation({
    mutationFn: async (targetVideo) => {
      if (!targetVideo?.id) return;
      const email = user?.email || "guest";
      const existing = await base44.entities.VideoBookmark.filter({
        video_id: targetVideo.id,
        user_email: email,
      });
      if (existing.length > 0) {
        await Promise.all(
          existing.map((b) => base44.entities.VideoBookmark.delete(b.id))
        );
        return { saved: false, videoId: targetVideo.id };
      } else {
        await base44.entities.VideoBookmark.create({
          video_id: targetVideo.id,
          user_email: email,
          timestamp: Math.floor(currentTime || 0),
          label: targetVideo.title || `مقطع محفوظ (${fmt(currentTime)})`,
        });
        return { saved: true, videoId: targetVideo.id };
      }
    },
    onSuccess: (res) => {
      if (!res) return;
      qc.invalidateQueries({
        queryKey: ["vbm", res.videoId, user?.email || "guest"],
      });
      toast.success(
        res.saved
          ? (t.savedToBookmarks || "تم حفظ المقطع في المحفوظات")
          : (t.removedFromBookmarks || "تمت إزالة المقطع من المحفوظات")
      );
    },
  });

  const handleToggleBookmark = useCallback(
    (e, targetVideo = currentVideo) => {
      if (e) e.stopPropagation();
      if (!targetVideo?.id) return;
      toggleBookmarkMutation.mutate(targetVideo);
    },
    [currentVideo, toggleBookmarkMutation]
  );

  // 3. Comments / Notes Drawer (MessageSquare)
  const addNoteMutation = useMutation({
    mutationFn: async ({ targetVideo, text }) => {
      if (!targetVideo?.id || !text.trim()) return;
      return base44.entities.VideoNote.create({
        video_id: targetVideo.id,
        user_email: user?.email || "guest",
        user_name: user?.full_name || "مشاهد",
        timestamp: Math.floor(currentTime || 0),
        content: text.trim(),
      });
    },
    onSuccess: (_, vars) => {
      setNoteInput("");
      qc.invalidateQueries({ queryKey: ["vnotes", vars.targetVideo?.id] });
      toast.success(t.commentAdded || "تمت إضافة تعليقك على هذا المقطع");
    },
  });

  const deleteNoteMutation = useMutation({
    mutationFn: async ({ noteId }) => base44.entities.VideoNote.delete(noteId),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ["vnotes", vars.videoId] });
      toast.success(t.commentDeleted || "تم حذف التعليق");
    },
  });

  // 4. Follow Channel
  const handleToggleFollowChannel = useCallback(
    (e, targetVideo = currentVideo) => {
      if (e) e.stopPropagation();
      const ch = resolveChannelForVideo(targetVideo);
      const chKey =
        ch?.id ||
        targetVideo?.channel_id ||
        ch?.name ||
        targetVideo?.channel_name ||
        "";
      if (!chKey) {
        toast.info(t.channelNotSpecified || "القناة غير محددة لهذا المقطع");
        return;
      }
      const { followed, set } = toggleFollowedChannel(
        user?.email || "guest",
        chKey
      );
      setFollowedSet(new Set(set));
      const displayName = ch?.name || targetVideo?.channel_name || "";
      toast.success(
        followed
          ? `${t.followedChannelMsg || "تمت متابعة"} ${displayName}`.trim()
          : `${t.unfollowedChannelMsg || "تم إلغاء متابعة"} ${displayName}`.trim()
      );
    },
    [currentVideo, resolveChannelForVideo, user?.email, t]
  );

  // 5. Offline Download
  const handleDownloadOffline = useCallback(
    async (e, targetVideo = currentVideo) => {
      if (e) e.stopPropagation();
      if (!targetVideo?.id || downloadingOffline) return;

      if (isOfflineSaved) {
        try {
          await removeOfflineVideo(targetVideo.id);
          setIsOfflineSaved(false);
          if (offlineBlobUrl) {
            URL.revokeObjectURL(offlineBlobUrl);
            setOfflineBlobUrl(null);
          }
          toast.success(t.offlineDeleted || "تم حذف المقطع من التنزيلات بدون إنترنت");
        } catch {
          toast.error(t.offlineDeleteError || "تعذر حذف المقطع");
        }
        return;
      }

      setDownloadingOffline(true);
      setDownloadProgress(5);
      const toastId = toast.loading(
        t.downloadingOffline || "جاري تنزيل المقطع للمشاهدة بدون إنترنت..."
      );

      try {
        await downloadVideoForOffline(targetVideo, (pct) => {
          setDownloadProgress(pct);
        });
        if (targetVideo.id === currentVideo?.id) {
          setIsOfflineSaved(true);
        }
        toast.success(t.savedOfflineSuccess || "تم حفظ المقطع للمشاهدة بدون إنترنت!", { id: toastId });
      } catch (err) {
        toast.error(err?.message || t.downloadVideoFailed || "تعذر تنزيل المقطع حالياً", {
          id: toastId,
        });
      } finally {
        setDownloadingOffline(false);
        setDownloadProgress(0);
      }
    },
    [currentVideo, downloadingOffline, isOfflineSaved, offlineBlobUrl, t]
  );

  // 6. Share
  const handleShare = useCallback(
    async (e, targetVideo = currentVideo) => {
      if (e) e.stopPropagation();
      if (!targetVideo) return;
      const shareData = {
        title: targetVideo.title || "مقطع قصير - دار التوحيد",
        text: targetVideo.title || "",
        url: targetVideo.youtube_url || window.location.href,
      };
      try {
        if (navigator.share) {
          await navigator.share(shareData);
        } else {
          await navigator.clipboard.writeText(
            targetVideo.youtube_url || window.location.href
          );
          toast.success("تم نسخ رابط المقطع!");
        }
      } catch {}
    },
    [currentVideo]
  );

  // 7. Close Modal cleanly
  const handleCloseModal = useCallback(() => {
    loadGenRef.current += 1;
    teardownActiveEngines(true);
    onClose?.();
  }, [teardownActiveEngines, onClose]);

  const handleRetryShort = useCallback(
    (e) => {
      if (e) e.stopPropagation();
      setPlaybackError(false);
      setServerFallbackStreamUrl(null);
      setIsSlideReady(false);
      setIsBuffering(true);
      setCheckingOffline(true);
      setTimeout(() => setCheckingOffline(false), 30);
    },
    []
  );

  // Keyboard navigation
  useEffect(() => {
    const handleKey = (e) => {
      if (["INPUT", "TEXTAREA"].includes(e.target?.tagName)) return;
      if (e.key === "ArrowDown" || e.key === "PageDown") {
        e.preventDefault();
        goNext();
      } else if (e.key === "ArrowUp" || e.key === "PageUp") {
        e.preventDefault();
        goPrev();
      } else if (e.key === " " || e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        skipBy(5);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        skipBy(-5);
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        toggleMute();
      } else if (e.key === "l" || e.key === "L") {
        e.preventDefault();
        handleToggleFav(null, currentVideo);
      } else if (e.key === "Escape") {
        if (showNotesDrawer) {
          setShowNotesDrawer(false);
        } else {
          handleCloseModal();
        }
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [
    goNext,
    goPrev,
    togglePlay,
    skipBy,
    toggleMute,
    handleToggleFav,
    currentVideo,
    showNotesDrawer,
    handleCloseModal,
  ]);

  // Desktop mouse wheel navigation
  const wheelCooldownRef = useRef(0);
  const handleWheel = useCallback(
    (e) => {
      if (showNotesDrawer) return;
      const now = Date.now();
      if (now - wheelCooldownRef.current < 420) return;
      if (Math.abs(e.deltaY) < 28) return;
      wheelCooldownRef.current = now;
      if (e.deltaY > 0) goNext();
      else goPrev();
    },
    [goNext, goPrev, showNotesDrawer]
  );

  // Touch swipe handlers on viewport (moves entire deckRef including controls)
  const handleTouchStart = (e) => {
    if (isAnimatingSwipeRef.current || showNotesDrawer) return;
    const t = e.touches[0];
    if (!t) return;
    dragStateRef.current = {
      active: true,
      startY: t.clientY,
      startX: t.clientX,
      startTime: performance.now(),
      deltaY: 0,
      lockedAxis: null,
    };
    setDeckTransform(0, false);
  };

  const handleTouchMove = (e) => {
    const st = dragStateRef.current;
    if (!st.active || isAnimatingSwipeRef.current || showNotesDrawer) return;
    const t = e.touches[0];
    if (!t) return;

    const dy = t.clientY - st.startY;
    const dx = t.clientX - st.startX;

    if (!st.lockedAxis) {
      if (Math.abs(dy) < 7 && Math.abs(dx) < 7) return;
      st.lockedAxis = Math.abs(dy) >= Math.abs(dx) ? "y" : "x";
    }

    if (st.lockedAxis !== "y") return;

    const atTop = currentIndex === 0 && dy > 0;
    const atBottom = currentIndex === shortsList.length - 1 && dy < 0;
    const dampedDy = atTop || atBottom ? dy * 0.26 : dy;

    st.deltaY = dampedDy;
    setDeckTransform(dampedDy, false);
  };

  const handleTouchEnd = () => {
    const st = dragStateRef.current;
    if (!st.active) return;
    st.active = false;

    if (st.lockedAxis !== "y") {
      setDeckTransform(0, true);
      return;
    }

    const elapsed = Math.max(1, performance.now() - st.startTime);
    const velocityY = st.deltaY / elapsed; // px/ms
    const vh = viewportRef.current?.clientHeight || window.innerHeight || 700;
    const distanceThreshold = Math.min(95, vh * 0.14);

    const shouldGoNext =
      (st.deltaY < -distanceThreshold || velocityY < -0.38) &&
      currentIndex < shortsList.length - 1;
    const shouldGoPrev =
      (st.deltaY > distanceThreshold || velocityY > 0.38) && currentIndex > 0;

    if (shouldGoNext) {
      animateToSlide("next");
    } else if (shouldGoPrev) {
      animateToSlide("prev");
    } else {
      setDeckTransform(0, true);
    }
  };

  // Single tap (play/pause) vs Double tap (skip ±5s or center heart like)
  const handleSurfaceClick = (e) => {
    if (showNotesDrawer || showMoreMenu) {
      setShowMoreMenu(false);
      return;
    }
    if (Math.abs(dragStateRef.current.deltaY) > 10) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const ratioX = x / rect.width;

    const now = Date.now();
    const timeDiff = now - lastTapRef.current.time;

    if (timeDiff < 260) {
      clearTimeout(tapTimerRef.current);
      lastTapRef.current = { time: 0, x: 0, y: 0 };

      if (ratioX > 0.65) {
        skipBy(-5);
        setDoubleTapRipple({ side: "right", x, y });
        setTimeout(() => setDoubleTapRipple(null), 550);
      } else if (ratioX < 0.35) {
        skipBy(5);
        setDoubleTapRipple({ side: "left", x, y });
        setTimeout(() => setDoubleTapRipple(null), 550);
      } else {
        if (!favSet.has(currentVideo?.id)) {
          handleToggleFav(null, currentVideo);
        }
        setHeartBurst(true);
        setTimeout(() => setHeartBurst(false), 750);
      }
    } else {
      lastTapRef.current = { time: now, x, y };
      clearTimeout(tapTimerRef.current);
      tapTimerRef.current = setTimeout(() => {
        if (expandedDesc) {
          setExpandedDesc(false);
        } else {
          togglePlay();
        }
      }, 220);
    }
  };

  // Progress bar pointer scrubbing
  const computePctFromClientX = (clientX) => {
    if (!progressRef.current) return 0;
    const rect = progressRef.current.getBoundingClientRect();
    if (!rect.width) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const handleProgressPointerDown = (e) => {
    if (!duration) return;
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const p = computePctFromClientX(e.clientX);
    setIsDraggingProgress(true);
    setDragPct(p * 100);
    setCurrentTime(p * duration);
  };

  const handleProgressPointerMove = (e) => {
    if (!isDraggingProgress || !duration) return;
    e.stopPropagation();
    const p = computePctFromClientX(e.clientX);
    setDragPct(p * 100);
    setCurrentTime(p * duration);
  };

  const handleProgressPointerUp = (e) => {
    if (!isDraggingProgress || !duration) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    const p = computePctFromClientX(e.clientX);
    setIsDraggingProgress(false);
    setDragPct(null);
    seekTo(p * duration);
  };

  const isFav = currentVideo ? favSet.has(currentVideo.id) : false;
  const progressPct =
    isDraggingProgress && dragPct !== null
      ? dragPct
      : duration > 0
      ? Math.min(100, (currentTime / duration) * 100)
      : 0;

  const getPoster = (vid) => {
    if (!vid) return "";
    if (vid.thumbnail) return vid.thumbnail;
    const id = extractVideoId(vid.youtube_url);
    return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : "";
  };

  // STRICT SINGLE-SPINNER INVARIANT:
  // Show our single loading circle ONLY while waiting for first frame (`!isSlideReady` or `checkingOffline`),
  // OR when playing a direct file (`isDirectFile`) that enters buffering.
  // While `!isSlideReady`, the opaque poster image (`z-[3]`) completely covers the YouTube iframe so YouTube's internal spinner is NEVER visible at the same time as our spinner.
  const showSingleLoadingSpinner =
    !playbackError &&
    !userPaused &&
    (checkingOffline || !isSlideReady || (isDirectFile && isBuffering));

  // Helper to render the bottom info preview on adjacent (prev/next) slides during swipe drag
  const renderAdjacentSlidePreview = (slideVideo) => {
    if (!slideVideo) return null;
    const ch = resolveChannelForVideo(slideVideo);
    return (
      <div className="relative w-full h-full bg-zinc-950 overflow-hidden select-none">
        <img
          src={getPoster(slideVideo)}
          alt={slideVideo.title || ""}
          className="w-full h-full object-cover opacity-85"
          draggable={false}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-black/50" />
        <div className="absolute bottom-5 right-4 left-16 z-10 text-right pointer-events-none">
          {(ch || slideVideo.channel_name) && (
            <div className="inline-flex items-center gap-2 mb-2 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/15">
              <div className="w-5 h-5 rounded-full overflow-hidden bg-amber-500/20 flex items-center justify-center">
                {ch?.channel_logo ? (
                  <img
                    src={ch.channel_logo}
                    alt=""
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Tv className="w-3 h-3 text-amber-400" />
                )}
              </div>
              <span className="text-white text-xs font-bold">
                {ch?.name || slideVideo.channel_name}
              </span>
            </div>
          )}
          <h3 className="text-white font-bold text-sm leading-snug line-clamp-2 font-arabic-heading">
            {slideVideo.title}
          </h3>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/95 backdrop-blur-2xl flex items-center justify-center select-none overflow-hidden"
      dir="rtl"
      onWheel={handleWheel}
    >
      {/* Ambient Background Glow from Active Short Thumbnail */}
      {currentVideo && (
        <div
          className="absolute inset-0 opacity-20 blur-3xl scale-125 pointer-events-none transition-all duration-500"
          style={{
            backgroundImage: `url(${getPoster(currentVideo)})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
          }}
        />
      )}

      {/* Desktop Left/Right Side Navigation Arrows */}
      <div className="hidden md:flex flex-col gap-3 fixed left-8 top-1/2 -translate-y-1/2 z-50">
        <button
          onClick={goPrev}
          disabled={currentIndex === 0}
          className="w-12 h-12 rounded-2xl bg-white/10 hover:bg-amber-500/25 border border-white/15 hover:border-amber-400/50 text-white disabled:opacity-25 disabled:pointer-events-none flex items-center justify-center transition-all shadow-xl backdrop-blur-md hover:scale-105 active:scale-95"
          title="المقطع السابق (سهم لأعلى)"
        >
          <ChevronUp className="w-6 h-6" />
        </button>
        <button
          onClick={goNext}
          disabled={currentIndex >= shortsList.length - 1}
          className="w-12 h-12 rounded-2xl bg-white/10 hover:bg-amber-500/25 border border-white/15 hover:border-amber-400/50 text-white disabled:opacity-25 disabled:pointer-events-none flex items-center justify-center transition-all shadow-xl backdrop-blur-md hover:scale-105 active:scale-95"
          title="المقطع التالي (سهم لأسفل)"
        >
          <ChevronDown className="w-6 h-6" />
        </button>
      </div>

      {/* Main Vertical 9:16 Viewport Container */}
      <div
        ref={viewportRef}
        className="relative w-full h-full sm:h-[92vh] sm:max-h-[860px] sm:w-auto sm:aspect-[9/16] sm:rounded-3xl overflow-hidden bg-zinc-950 border-0 sm:border sm:border-white/15 shadow-[0_25px_90px_rgba(0,0,0,0.95)] flex flex-col touch-none"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        {/* Top Modal Bar (Close Button) */}
        <div
          className="absolute top-0 inset-x-0 z-40 flex items-center justify-between px-3.5 pt-3.5 pb-6 bg-gradient-to-b from-black/80 via-black/35 to-transparent pointer-events-none"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-2 pointer-events-auto">
            <button
              onClick={handleCloseModal}
              aria-label="إغلاق الريلز"
              className="w-10 h-10 rounded-full bg-black/55 hover:bg-black/80 backdrop-blur-md border border-white/15 flex items-center justify-center text-white transition-all active:scale-90 shadow-lg"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* ═════════════════════════════════════════════════════════════════════
            3-SLIDE VERTICAL VIRTUAL DECK (Prev, Active, Next)
            Crucial Architecture: Both the video AND its synchronized controls
            live INSIDE the active slide card so they move together in 1:1
            lockstep during vertical swipes and are strictly bound to currentVideo.id!
           ═════════════════════════════════════════════════════════════════════ */}
        <div
          ref={deckRef}
          className="relative w-full h-full will-change-transform"
          style={{ transform: "translate3d(0, 0px, 0)" }}
        >
          {/* PREVIOUS SLIDE PREVIEW (Top: -100%) */}
          {prevVideo && (
            <div
              key={`prev-${prevVideo.id}`}
              className="absolute inset-0 w-full h-full pointer-events-none"
              style={{ transform: "translate3d(0, -100%, 0)" }}
            >
              {renderAdjacentSlidePreview(prevVideo)}
            </div>
          )}

          {/* CURRENT ACTIVE SLIDE (Center: 0%) — Video + Synchronized Controls Card */}
          <div
            key={`active-slide-${currentVideo?.id || currentIndex}`}
            data-active-video-id={currentVideo?.id || ""}
            className="relative w-full h-full bg-black overflow-hidden"
            onClick={handleSurfaceClick}
          >
            {/* 1. Single Active Playback Surface */}
            {isDirectFile ? (
              <video
                key={activeDirectSrc}
                ref={nativeVideoRef}
                src={activeDirectSrc}
                poster={getPoster(currentVideo)}
                className="w-full h-full object-cover pointer-events-none"
                playsInline
                autoPlay
                muted={isMuted}
                loop={loopShort}
                onLoadedMetadata={(e) => {
                  setDuration(e.currentTarget.duration || 0);
                  e.currentTarget.playbackRate = speed;
                }}
                onLoadedData={() => {
                  setIsSlideReady(true);
                  setIsBuffering(false);
                }}
                onPlay={() => {
                  setIsPlaying(true);
                  setUserPaused(false);
                  setIsBuffering(false);
                  setIsSlideReady(true);
                  setPlaybackError(false);
                }}
                onPlaying={() => {
                  setIsPlaying(true);
                  setIsBuffering(false);
                  setIsSlideReady(true);
                }}
                onPause={() => {
                  setIsPlaying(false);
                  setIsBuffering(false);
                }}
                onWaiting={() => setIsBuffering(true)}
                onTimeUpdate={(e) => {
                  const t = e.currentTarget.currentTime || 0;
                  if (!isDraggingProgress) {
                    setCurrentTime(t);
                  }
                  if (t > 0.05 && !isSlideReady) {
                    setIsSlideReady(true);
                  }
                }}
                onEnded={() => {
                  if (!loopShort && autoAdvance && currentIndex < shortsList.length - 1) {
                    animateToSlide("next");
                  }
                }}
                onError={() => {
                  setIsBuffering(false);
                  setPlaybackError(true);
                }}
              />
            ) : (
              <div
                ref={ytHostRef}
                className="w-full h-full pointer-events-none scale-[1.03] origin-center"
              />
            )}

            {/* 2. Opaque Thumbnail Cover while waiting for first frame so YouTube's internal spinner is NEVER visible beneath our single loading spinner */}
            {!isSlideReady && !playbackError && (
              <div className="absolute inset-0 z-[3] bg-zinc-950 pointer-events-none">
                <img
                  src={getPoster(currentVideo)}
                  alt={currentVideo?.title || ""}
                  className="w-full h-full object-cover opacity-80"
                  draggable={false}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/55" />
              </div>
            )}

            {/* 3. STRICT SINGLE LOADING INDICATOR */}
            {showSingleLoadingSpinner && (
              <div
                className="absolute inset-0 z-[4] flex items-center justify-center pointer-events-none"
                data-testid="single-shorts-loading-indicator"
              >
                <div className="w-13 h-13 p-3 rounded-full bg-black/60 backdrop-blur-md border border-amber-400/35 flex items-center justify-center shadow-xl">
                  <Loader2 className="w-7 h-7 text-amber-400 animate-spin" />
                </div>
              </div>
            )}

            {/* 4. Error Recovery Overlay */}
            {playbackError && (
              <div
                className="absolute inset-0 z-[15] bg-black/85 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center"
                onClick={(e) => e.stopPropagation()}
              >
                <AlertCircle className="w-11 h-11 text-amber-400 mb-3" />
                <p className="text-white font-bold text-sm mb-1">
                  تعذر تشغيل هذا المقطع حالياً
                </p>
                <p className="text-white/60 text-xs mb-4">
                  يمكنك إعادة المحاولة أو الانتقال للمقطع التالي.
                </p>
                <div className="flex items-center gap-2.5">
                  <button
                    onClick={handleRetryShort}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs transition-all"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>إعادة المحاولة</span>
                  </button>
                  {currentIndex < shortsList.length - 1 && (
                    <button
                      onClick={goNext}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs transition-all"
                    >
                      <span>المقطع التالي</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* 5. Persistent Pause Indicator when user paused */}
            {userPaused && !isPlaying && !playbackError && (
              <div className="absolute inset-0 z-[5] flex items-center justify-center pointer-events-none">
                <div className="w-18 h-18 p-4 rounded-full bg-black/55 backdrop-blur-md border border-white/25 flex items-center justify-center shadow-2xl">
                  <Play className="w-9 h-9 text-white fill-white ml-1" />
                </div>
              </div>
            )}

            {/* 6. Transient Center Action Feedback */}
            {showCenterFeedback && (
              <div className="absolute inset-0 z-[6] flex items-center justify-center pointer-events-none">
                <div className="w-18 h-18 p-4 rounded-full bg-black/65 backdrop-blur-md border border-amber-400/40 flex flex-col items-center justify-center text-white shadow-2xl animate-ping-once">
                  {showCenterFeedback === "play" && (
                    <Play className="w-8 h-8 text-amber-400 fill-amber-400 ml-0.5" />
                  )}
                  {showCenterFeedback === "pause" && (
                    <Pause className="w-8 h-8 text-amber-400 fill-amber-400" />
                  )}
                  {showCenterFeedback === "mute" && (
                    <VolumeX className="w-8 h-8 text-rose-400" />
                  )}
                  {showCenterFeedback === "unmute" && (
                    <Volume2 className="w-8 h-8 text-emerald-400" />
                  )}
                  {showCenterFeedback === "forward" && (
                    <>
                      <FastForward className="w-7 h-7 text-amber-400" />
                      <span className="text-[10px] font-bold text-amber-300 mt-0.5">
                        +5s
                      </span>
                    </>
                  )}
                  {showCenterFeedback === "rewind" && (
                    <>
                      <Rewind className="w-7 h-7 text-amber-400" />
                      <span className="text-[10px] font-bold text-amber-300 mt-0.5">
                        -5s
                      </span>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* 7. Double-Tap Skip Ripple */}
            {doubleTapRipple && (
              <div
                className={`absolute inset-y-0 z-[6] w-2/5 pointer-events-none flex flex-col items-center justify-center bg-white/10 backdrop-blur-[2px] ${
                  doubleTapRipple.side === "right"
                    ? "right-0 rounded-l-full"
                    : "left-0 rounded-r-full"
                }`}
              >
                <div className="w-12 h-12 rounded-full bg-amber-500/30 border border-amber-400/50 flex flex-col items-center justify-center text-amber-300">
                  {doubleTapRipple.side === "left" ? (
                    <>
                      <FastForward className="w-5 h-5" />
                      <span className="text-[10px] font-bold">+5s</span>
                    </>
                  ) : (
                    <>
                      <Rewind className="w-5 h-5" />
                      <span className="text-[10px] font-bold">-5s</span>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* 8. Double-Tap Center Heart Burst */}
            {heartBurst && (
              <div className="absolute inset-0 z-[7] flex items-center justify-center pointer-events-none">
                <Heart className="w-24 h-24 text-rose-500 fill-rose-500 drop-shadow-[0_0_30px_rgba(244,63,94,0.8)] animate-bounce" />
              </div>
            )}

            {/* Bottom Gradient for Readability */}
            <div className="absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-black/95 via-black/60 to-transparent pointer-events-none z-[8]" />

            {/* ═══════════════════════════════════════════════════════════════
                SYNCHRONIZED SIDE ACTION RAIL (Lives INSIDE the active slide!
                Moves with the video and binds explicitly to currentVideo.id)
               ═══════════════════════════════════════════════════════════════ */}
            <div
              key={`controls-${currentVideo?.id}`}
              data-controls-for-video-id={currentVideo?.id}
              className="absolute left-3 bottom-16 z-20 flex flex-col items-center gap-3"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Play / Pause */}
              <button
                onClick={togglePlay}
                data-video-id={currentVideo?.id}
                aria-label={isPlaying ? (t.pauseBtn || "إيقاف مؤقت") : (t.play || "تشغيل")}
                className="flex flex-col items-center gap-0.5 group"
              >
                <div className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-white hover:bg-white/20 flex items-center justify-center transition-all active:scale-90 shadow-lg">
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </div>
                <span className="text-[10px] font-bold text-white/85 drop-shadow">
                  {isPlaying ? (t.pauseShort || "إيقاف") : (t.play || "تشغيل")}
                </span>
              </button>

              {/* Mute / Unmute */}
              <button
                onClick={toggleMute}
                data-video-id={currentVideo?.id}
                aria-label={isMuted ? "Unmute" : "Mute"}
                className="flex flex-col items-center gap-0.5 group"
              >
                <div
                  className={`w-10 h-10 rounded-full backdrop-blur-md border flex items-center justify-center transition-all active:scale-90 shadow-lg ${
                    isMuted
                      ? "bg-rose-500/25 border-rose-500/50 text-rose-300"
                      : "bg-black/55 border-white/15 text-white hover:bg-white/20"
                  }`}
                >
                  {isMuted ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </div>
                <span className="text-[10px] font-bold text-white/85 drop-shadow">
                  {isMuted ? (t.mutedShort || "مكتوم") : (t.soundShort || "الصوت")}
                </span>
              </button>

              {/* Comments / Notes Drawer (MessageSquare) */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowNotesDrawer((prev) => !prev);
                }}
                data-video-id={currentVideo?.id}
                aria-label={t.commentsAndNotesTitle || "التعليقات والفوائد"}
                className="flex flex-col items-center gap-0.5 group"
              >
                <div
                  className={`relative w-10 h-10 rounded-full backdrop-blur-md border flex items-center justify-center transition-all active:scale-90 shadow-lg ${
                    showNotesDrawer || videoNotes.length > 0
                      ? "bg-amber-500/25 border-amber-400/50 text-amber-300"
                      : "bg-black/55 border-white/15 text-white hover:bg-white/20"
                  }`}
                >
                  <MessageSquare className="w-4 h-4" />
                  {videoNotes.length > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-zinc-950 font-mono font-extrabold text-[9px] flex items-center justify-center">
                      {videoNotes.length}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-bold text-white/85 drop-shadow">
                  {t.commentsAndNotesTitle || "تعليقات"}
                </span>
              </button>

              {/* Offline Download */}
              <button
                onClick={(e) => handleDownloadOffline(e, currentVideo)}
                disabled={downloadingOffline}
                data-video-id={currentVideo?.id}
                aria-label={t.downloadOfflineBtn || "تنزيل بدون إنترنت"}
                className="flex flex-col items-center gap-0.5 group"
              >
                <div
                  className={`w-10 h-10 rounded-full backdrop-blur-md border flex items-center justify-center transition-all active:scale-90 shadow-lg ${
                    isOfflineSaved
                      ? "bg-emerald-500/25 border-emerald-400/50 text-emerald-300"
                      : downloadingOffline
                      ? "bg-amber-500/25 border-amber-400/50 text-amber-300"
                      : "bg-black/55 border-white/15 text-white hover:bg-white/20"
                  }`}
                >
                  {downloadingOffline ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isOfflineSaved ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                </div>
                <span className="text-[10px] font-bold text-white/85 drop-shadow">
                  {downloadingOffline
                    ? `${downloadProgress}%`
                    : isOfflineSaved
                    ? (t.offlineSavedShort || "بدون نت")
                    : (t.downloadOfflineBtn || "تنزيل")}
                </span>
              </button>
            </div>

            {/* ═══════════════════════════════════════════════════════════════
                SYNCHRONIZED BOTTOM VIDEO INFO & PROGRESS BAR
                (Lives INSIDE the active slide card & moves with the video)
               ═══════════════════════════════════════════════════════════════ */}
            <div
              key={`info-${currentVideo?.id}`}
              className="absolute bottom-7 right-4 left-16 z-20 text-right pointer-events-none"
            >
              {/* Channel Pill */}
              {(currentChannel || currentVideo?.channel_name) && (
                <div className="inline-flex items-center gap-1.5 mb-2.5 pointer-events-auto">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (currentChannel && onSelectChannel) {
                        handleCloseModal();
                        onSelectChannel(currentChannel.id);
                      }
                    }}
                    className="inline-flex items-center gap-2 pl-2.5 pr-1.5 py-1 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-md border border-white/15 transition-all group"
                  >
                    <div className="w-6 h-6 rounded-full overflow-hidden border border-amber-400/50 bg-zinc-800 shrink-0 flex items-center justify-center">
                      {currentChannel?.channel_logo ? (
                        <img
                          src={currentChannel.channel_logo}
                          alt={currentChannel.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Tv className="w-3.5 h-3.5 text-amber-400" />
                      )}
                    </div>
                    <span className="text-white text-xs font-bold group-hover:text-amber-300 transition-colors truncate max-w-[140px]">
                      {currentChannel?.name || currentVideo?.channel_name}
                    </span>
                  </button>
                </div>
              )}

              {/* Video Title */}
              <h3 className="text-white font-bold text-sm sm:text-base leading-snug line-clamp-2 drop-shadow-md font-arabic-heading mb-1">
                {currentVideo?.title}
              </h3>

              {/* Expandable Description */}
              {currentVideo?.description && (
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedDesc((prev) => !prev);
                  }}
                  className="pointer-events-auto cursor-pointer mt-1"
                >
                  <p
                    className={`text-white/75 text-xs leading-relaxed transition-all ${
                      expandedDesc
                        ? "line-clamp-6 bg-black/75 backdrop-blur-md p-2.5 rounded-xl border border-white/10"
                        : "line-clamp-1"
                    }`}
                  >
                    {currentVideo.description}
                  </p>
                </div>
              )}

              {/* Category & Time Pill */}
              <div className="flex items-center gap-2 mt-2 flex-wrap">
                {currentVideo?.category && (
                  <span className="inline-block px-2.5 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/35 text-amber-300 text-[10px] font-bold">
                    {catLabel(currentVideo.category, t.langCode)}
                  </span>
                )}
                {duration > 0 && (
                  <span className="inline-block px-2 py-0.5 rounded-md bg-black/55 border border-white/10 text-white/75 text-[10px] font-mono">
                    {fmt(currentTime)} / {fmt(duration)}
                  </span>
                )}
              </div>
            </div>

            {/* Interactive Bottom Progress Scrubber Bar */}
            <div
              ref={progressRef}
              dir="ltr"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={handleProgressPointerDown}
              onPointerMove={handleProgressPointerMove}
              onPointerUp={handleProgressPointerUp}
              onPointerCancel={handleProgressPointerUp}
              className="absolute bottom-0 inset-x-0 h-5 flex items-end pb-1 px-2 z-30 cursor-pointer group/prog touch-none"
            >
              <div className="w-full h-1 group-hover/prog:h-2 bg-white/25 rounded-full overflow-hidden transition-all relative">
                <div
                  className="h-full bg-gradient-to-r from-amber-500 via-amber-400 to-amber-300 rounded-full"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* ═══════════════════════════════════════════════════════════════
                INLINE COMMENTS / NOTES DRAWER FOR CURRENT ACTIVE SHORT
               ═══════════════════════════════════════════════════════════════ */}
            {showNotesDrawer && (
              <div
                className="absolute inset-x-0 bottom-0 z-40 h-[62%] bg-zinc-950/95 backdrop-blur-2xl border-t border-amber-400/30 rounded-t-3xl flex flex-col p-4 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between pb-3 border-b border-white/10">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-amber-400" />
                    <h4 className="text-white font-bold text-xs sm:text-sm">
                      {t.commentsAndNotesTitle || "التعليقات والفوائد"} ({videoNotes.length})
                    </h4>
                  </div>
                  <button
                    onClick={() => setShowNotesDrawer(false)}
                    className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/75"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Notes List */}
                <div className="flex-1 overflow-y-auto py-3 space-y-2">
                  {videoNotes.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center text-white/45 text-xs py-6">
                      <MessageSquare className="w-8 h-8 mb-2 opacity-30" />
                      <p>{t.noResults || "لا توجد تعليقات أو فوائد مسجلة على هذا المقطع بعد."}</p>
                    </div>
                  ) : (
                    videoNotes.map((n) => (
                      <div
                        key={n.id}
                        className="flex items-start justify-between gap-2 p-2.5 rounded-2xl bg-white/5 border border-white/10"
                      >
                        <div className="space-y-1 text-right">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-bold text-amber-300">
                              {n.user_name || "مشاهد"}
                            </span>
                            {typeof n.timestamp === "number" && (
                              <button
                                onClick={() => seekTo(n.timestamp)}
                                className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-[10px]"
                              >
                                {fmt(n.timestamp)}
                              </button>
                            )}
                          </div>
                          <p className="text-xs text-white/85 leading-relaxed">
                            {n.content}
                          </p>
                        </div>
                        <button
                          onClick={() =>
                            deleteNoteMutation.mutate({
                              noteId: n.id,
                              videoId: currentVideo?.id,
                            })
                          }
                          className="text-white/35 hover:text-rose-400 p-1 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                {/* Add Comment / Note Input */}
                <div className="pt-2 border-t border-white/10 flex items-center gap-2">
                  <input
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && noteInput.trim()) {
                        addNoteMutation.mutate({
                          targetVideo: currentVideo,
                          text: noteInput,
                        });
                      }
                    }}
                    placeholder={t.addCommentPlaceholder || "أضف تعليقاً أو فائدة على هذا المقطع..."}
                    className="flex-1 bg-black/60 border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400/60"
                  />
                  <button
                    onClick={() => {
                      if (!noteInput.trim()) return;
                      addNoteMutation.mutate({
                        targetVideo: currentVideo,
                        text: noteInput,
                      });
                    }}
                    disabled={!noteInput.trim() || addNoteMutation.isPending}
                    className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 font-bold text-xs flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.sendMessage || "إرسال"}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* NEXT SLIDE PREVIEW (Bottom: +100%) */}
          {nextVideo && (
            <div
              key={`next-${nextVideo.id}`}
              className="absolute inset-0 w-full h-full pointer-events-none"
              style={{ transform: "translate3d(0, 100%, 0)" }}
            >
              {renderAdjacentSlidePreview(nextVideo)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
