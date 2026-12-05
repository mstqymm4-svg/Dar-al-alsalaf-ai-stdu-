import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  X, Play, Pause, Volume2, VolumeX, Maximize, Minimize,
  SkipBack, SkipForward, Repeat,
  Bookmark, Plus, Trash2, StickyNote, ChevronDown, ChevronUp,
  ListVideo, Check, Sparkles, Radio, Heart, Share2,
  FastForward, Rewind, Download, CheckCircle2, Loader2, RefreshCw, AlertCircle
} from "lucide-react";
import PlaylistPanel from "./video/PlaylistPanel";
import PlayerButton from "./video/PlayerButton";
import OfflineVideoNotice from "./video/OfflineVideoNotice";
import { getActiveUser } from "@/lib/activeUser";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { usePlayerGestures } from "@/hooks/usePlayerGestures";
import { toast } from "sonner";
import { extractVideoId, isDirectVideoUrl, loadYouTubeIframeAPI, resolveYoutubeDirectStreamUrl } from "@/lib/youtubeMeta";
import {
  isVideoDownloadedOffline,
  getOfflineVideoBlobUrl,
  downloadVideoForOffline,
  removeOfflineVideo,
} from "@/lib/offlineDB";
import { useT } from "@/lib/i18n";
import { catLabel } from "@/lib/i18n-terms";

function fmt(s) {
  if (!s || isNaN(s) || s < 0) return "0:00";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export default function VideoPlayer({
  video: initialVideo,
  allVideos = [],
  onClose,
  isFav: initialIsFav = false,
  onToggleFav,
}) {
  const t = useT();
  const [currentVideo, setCurrentVideo] = useState(initialVideo);
  const videoId = useMemo(
    () => extractVideoId(currentVideo?.youtube_url),
    [currentVideo?.youtube_url]
  );

  // Sync if prop changes from parent
  useEffect(() => {
    if (initialVideo && initialVideo.id !== currentVideo?.id) {
      setCurrentVideo(initialVideo);
    }
  }, [initialVideo?.id]);

  // Monotonic generation token to cancel obsolete async callbacks & prevent duplicate players
  const loadGenRef = useRef(0);

  // Playback engine references (strictly ONE active engine at any time)
  const ytContainerRef = useRef(null);
  const ytPlayerRef = useRef(null);
  const nativeVideoRef = useRef(null);
  const pollRef = useRef(null);
  const hideTimer = useRef(null);
  const seekBarRef = useRef(null);
  const wrapRef = useRef(null);

  // Offline & fallback stream state
  const [isOfflineSaved, setIsOfflineSaved] = useState(false);
  const [offlineBlobUrl, setOfflineBlobUrl] = useState(null);
  const [checkingOffline, setCheckingOffline] = useState(true);
  const [downloadingOffline, setDownloadingOffline] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [fallbackStreamUrl, setFallbackStreamUrl] = useState(null);
  const [playbackError, setPlaybackError] = useState(false);

  const isDirectFile = useMemo(
    () =>
      Boolean(offlineBlobUrl) ||
      Boolean(fallbackStreamUrl) ||
      isDirectVideoUrl(currentVideo?.youtube_url),
    [offlineBlobUrl, fallbackStreamUrl, currentVideo?.youtube_url]
  );

  const activeDirectSrc = useMemo(
    () => offlineBlobUrl || fallbackStreamUrl || currentVideo?.youtube_url || "",
    [offlineBlobUrl, fallbackStreamUrl, currentVideo?.youtube_url]
  );

  const isOnline = useOnlineStatus();
  const qc = useQueryClient();

  // Player state
  const [ready, setReady] = useState(false);
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [currentTime, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(100);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [showCtrl, setShowCtrl] = useState(true);
  const [showSpeed, setShowSpeed] = useState(false);
  const [showVol, setShowVol] = useState(false);
  const [hoverTime, setHoverTime] = useState(null);
  const [hoverPct, setHoverPct] = useState(0);
  const [isDraggingSeek, setIsDraggingSeek] = useState(false);
  const [dragSeekPct, setDragSeekPct] = useState(null);
  const [activeTab, setActiveTab] = useState(null); // "bookmarks" | "notes" | "playlist"
  const [noteText, setNoteText] = useState("");
  const [bmLabel, setBmLabel] = useState("");
  const [user, setUser] = useState(null);
  const [showDetails, setShowDetails] = useState(false);
  const [justAddedBm, setJustAddedBm] = useState(false);
  const [localFav, setLocalFav] = useState(initialIsFav);
  const [preloadNextDone, setPreloadNextDone] = useState(false);

  const loopRef = useRef(loop);
  useEffect(() => {
    loopRef.current = loop;
  }, [loop]);

  useEffect(() => {
    setLocalFav(initialIsFav);
  }, [initialIsFav, currentVideo?.id]);

  useEffect(() => {
    getActiveUser().then(setUser).catch(() => {});
  }, []);

  // Centralized teardown of all active playback engines
  const teardownActiveEngines = useCallback(() => {
    clearInterval(pollRef.current);
    pollRef.current = null;

    if (ytPlayerRef.current) {
      try {
        if (typeof ytPlayerRef.current.stopVideo === "function") {
          ytPlayerRef.current.stopVideo();
        }
      } catch {}
      try {
        if (typeof ytPlayerRef.current.destroy === "function") {
          ytPlayerRef.current.destroy();
        }
      } catch {}
      ytPlayerRef.current = null;
    }

    if (ytContainerRef.current) {
      ytContainerRef.current.innerHTML = "";
    }

    if (nativeVideoRef.current) {
      try {
        nativeVideoRef.current.pause();
        nativeVideoRef.current.removeAttribute("src");
        nativeVideoRef.current.load();
      } catch {}
    }
  }, []);

  // Unmount cleanup
  useEffect(() => {
    return () => {
      loadGenRef.current += 1;
      clearTimeout(hideTimer.current);
      teardownActiveEngines();
    };
  }, [teardownActiveEngines]);

  // Step 1: Check offline storage & reset state on video switch
  useEffect(() => {
    let active = true;
    let currentBlobUrl = null;

    // Increment generation token to invalidate any pending callbacks from previous video
    loadGenRef.current += 1;
    teardownActiveEngines();

    setCheckingOffline(true);
    setFallbackStreamUrl(null);
    setPlaybackError(false);
    setReady(false);
    setHasFirstFrame(false);
    setPlaying(false);
    setBuffering(true);
    setCurrent(0);
    setDuration(0);
    setPreloadNextDone(false);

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

  const handleDownloadOffline = async (e) => {
    if (e) e.stopPropagation();
    if (!currentVideo?.id || downloadingOffline) return;

    if (isOfflineSaved) {
      try {
        await removeOfflineVideo(currentVideo.id);
        setIsOfflineSaved(false);
        if (offlineBlobUrl) {
          URL.revokeObjectURL(offlineBlobUrl);
          setOfflineBlobUrl(null);
        }
        toast.success(t.removedOfflineVideo || t.offlineDeleted || "تم حذف الفيديو من التنزيلات بدون إنترنت");
      } catch {
        toast.error(t.offlineDeleteError || "تعذر حذف الفيديو");
      }
      return;
    }

    setDownloadingOffline(true);
    setDownloadProgress(5);
    const toastId = toast.loading(t.downloadingOffline || "جاري تنزيل الفيديو للمشاهدة بدون إنترنت...");

    try {
      await downloadVideoForOffline(currentVideo, (pct) => {
        setDownloadProgress(pct);
      });
      setIsOfflineSaved(true);
      toast.success(t.savedVideoOfflineSuccess || t.savedOfflineSuccess || "تم حفظ الفيديو للمشاهدة بدون إنترنت!", { id: toastId });
    } catch (err) {
      toast.error(err?.message || t.downloadVideoFailed || "تعذر تنزيل الفيديو حالياً", { id: toastId });
    } finally {
      setDownloadingOffline(false);
      setDownloadProgress(0);
    }
  };

  // Related playlist & Next/Prev videos
  const relatedVideos = useMemo(() => {
    const others = allVideos.filter((v) => v.id !== currentVideo?.id);
    const sameCat = others.filter((v) => v.category && v.category === currentVideo?.category);
    const diffCat = others.filter((v) => !v.category || v.category !== currentVideo?.category);
    return [...sameCat, ...diffCat];
  }, [allVideos, currentVideo?.id, currentVideo?.category]);

  const currentIdxInAll = useMemo(
    () => allVideos.findIndex((v) => v.id === currentVideo?.id),
    [allVideos, currentVideo?.id]
  );

  const prevVideo = useMemo(() => {
    if (currentIdxInAll > 0) return allVideos[currentIdxInAll - 1];
    return null;
  }, [allVideos, currentIdxInAll]);

  const nextVideo = useMemo(() => {
    if (currentIdxInAll >= 0 && currentIdxInAll < allVideos.length - 1) {
      return allVideos[currentIdxInAll + 1];
    }
    return relatedVideos[0] || null;
  }, [allVideos, currentIdxInAll, relatedVideos]);

  // Intelligent preloading of the next video's thumbnail & stream metadata once current video is playing
  useEffect(() => {
    if (!playing || preloadNextDone || !nextVideo) return;
    setPreloadNextDone(true);
    const nextYtId = extractVideoId(nextVideo.youtube_url);
    if (nextYtId) {
      const img = new Image();
      img.src = nextVideo.thumbnail || `https://img.youtube.com/vi/${nextYtId}/hqdefault.jpg`;
    }
  }, [playing, preloadNextDone, nextVideo]);

  // Queries for Bookmarks & Notes tied to currentVideo.id
  const { data: bookmarks = [] } = useQuery({
    queryKey: ["vbm", currentVideo?.id, user?.email],
    queryFn: () =>
      base44.entities.VideoBookmark.filter(
        { video_id: currentVideo.id, user_email: user.email },
        "timestamp"
      ),
    enabled: !!user && !!currentVideo?.id,
  });

  const { data: notes = [] } = useQuery({
    queryKey: ["vnotes", currentVideo?.id, user?.email],
    queryFn: () =>
      base44.entities.VideoNote.filter(
        { video_id: currentVideo.id, user_email: user.email },
        "timestamp"
      ),
    enabled: !!user && !!currentVideo?.id,
  });

  const addBm = useMutation({
    mutationFn: (d) => base44.entities.VideoBookmark.create(d),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["vbm", currentVideo?.id, user?.email] });
      setBmLabel("");
    },
  });

  const delBm = useMutation({
    mutationFn: (id) => base44.entities.VideoBookmark.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["vbm", currentVideo?.id, user?.email] }),
  });

  const addNote = useMutation({
    mutationFn: (d) => base44.entities.VideoNote.create(d),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["vnotes", currentVideo?.id, user?.email] });
      setNoteText("");
    },
  });

  const delNote = useMutation({
    mutationFn: (id) => base44.entities.VideoNote.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["vnotes", currentVideo?.id, user?.email] }),
  });

  // Save watch progress
  const saveProgress = useCallback(
    async (time, dur) => {
      if (!user || !dur || time < 5 || !currentVideo?.id) return;
      const completed = time / dur >= 0.9;
      try {
        const res = await base44.entities.WatchHistory.filter({
          video_id: currentVideo.id,
          user_email: user.email,
        });
        if (res.length > 0) {
          await base44.entities.WatchHistory.update(res[0].id, {
            last_position: Math.floor(time),
            completed,
          });
        } else {
          await base44.entities.WatchHistory.create({
            video_id: currentVideo.id,
            user_email: user.email,
            last_position: Math.floor(time),
            completed,
          });
        }
      } catch {}
    },
    [user, currentVideo?.id]
  );

  // Poll YouTube player position
  const startPoll = useCallback(
    (gen) => {
      clearInterval(pollRef.current);
      let ticks = 0;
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
          setCurrent(t);
          if (d > 0) setDuration(d);
          if (t > 0.05) {
            setHasFirstFrame(true);
            setBuffering(false);
          }
          ticks++;
          if (ticks % 60 === 0) saveProgress(t, d);
        } catch {}
      }, 250);
    },
    [saveProgress]
  );

  // Switch cleanly to server MP4 stream ONLY if a valid stream URL is actually available
  const activateServerStreamFallback = useCallback(
    async (gen, ytId) => {
      if (!ytId || gen !== loadGenRef.current) return;
      const streamUrl = await resolveYoutubeDirectStreamUrl(ytId);
      if (gen !== loadGenRef.current) return;
      if (streamUrl) {
        // Destroy YT.Player ONLY after confirming a valid direct stream URL exists
        teardownActiveEngines();
        setBuffering(true);
        setFallbackStreamUrl(streamUrl);
      } else if (!ytPlayerRef.current) {
        setBuffering(false);
        setPlaybackError(true);
      }
    },
    [teardownActiveEngines]
  );

  // Step 2: Initialize Playback Engine (Strictly ONE engine: Native <video> OR YT.Player)
  useEffect(() => {
    if (checkingOffline) return;

    // Increment generation token for this engine mount
    const gen = ++loadGenRef.current;

    if (isDirectFile) {
      // Tear down any YouTube player instance immediately
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {}
        ytPlayerRef.current = null;
      }
      if (ytContainerRef.current) {
        ytContainerRef.current.innerHTML = "";
      }
      return;
    }

    if (!videoId || (!isOnline && !isOfflineSaved)) return;

    let cancelled = false;
    let startupWatchdog = null;

    const mountYouTubeEngine = async () => {
      try {
        const YT = await loadYouTubeIframeAPI();
        if (cancelled || gen !== loadGenRef.current || !ytContainerRef.current) return;

        // Destroy any lingering instance before creating a new one
        if (ytPlayerRef.current) {
          try {
            ytPlayerRef.current.destroy();
          } catch {}
          ytPlayerRef.current = null;
        }
        ytContainerRef.current.innerHTML = "";

        const hostDiv = document.createElement("div");
        hostDiv.style.width = "100%";
        hostDiv.style.height = "100%";
        ytContainerRef.current.appendChild(hostDiv);

        // Watchdog: if YT.Player hasn't transitioned to PLAYING/PAUSED/CUED after 3.5s
        // (e.g., mobile WebView blocked unmuted autoplay), reveal the player frame and retry play
        startupWatchdog = setTimeout(() => {
          if (cancelled || gen !== loadGenRef.current) return;
          const p = ytPlayerRef.current;
          let st = -1;
          try {
            st = p && typeof p.getPlayerState === "function" ? p.getPlayerState() : -1;
          } catch {}
          if (st !== 1 && st !== 2) {
            setReady(true);
            setHasFirstFrame(true);
            setBuffering(false);
            try {
              p?.playVideo?.();
            } catch {}
          }
        }, 3500);

        ytPlayerRef.current = new YT.Player(hostDiv, {
          videoId,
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
            onReady: async (e) => {
              if (cancelled || gen !== loadGenRef.current) return;
              setReady(true);
              setHasFirstFrame(true);
              setBuffering(false);
              const d = e.target.getDuration?.() || 0;
              if (d > 0) setDuration(d);
              try {
                if (muted) {
                  e.target.mute?.();
                } else {
                  e.target.unMute?.();
                  e.target.setVolume?.(volume);
                }
              } catch {}

              // Restore watch history position if not completed
              if (user && currentVideo?.id) {
                try {
                  const h = await base44.entities.WatchHistory.filter({
                    video_id: currentVideo.id,
                    user_email: user.email,
                  });
                  if (cancelled || gen !== loadGenRef.current) return;
                  if (h.length > 0 && h[0].last_position > 5 && !h[0].completed) {
                    e.target.seekTo(h[0].last_position, true);
                  }
                } catch {}
              }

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
                setReady(true);
                setHasFirstFrame(true);
                setPlaying(true);
                setBuffering(false);
                setPlaybackError(false);
                const d = e.target.getDuration();
                if (d > 0) setDuration(d);
                startPoll(gen);
              } else if (e.data === S.PAUSED) {
                setHasFirstFrame(true);
                setPlaying(false);
                setBuffering(false);
                clearInterval(pollRef.current);
                saveProgress(e.target.getCurrentTime(), e.target.getDuration());
              } else if (e.data === S.BUFFERING) {
                setBuffering(true);
              } else if (e.data === S.CUED || e.data === -1) {
                clearTimeout(startupWatchdog);
                setReady(true);
                setHasFirstFrame(true);
                setBuffering(false);
                try {
                  e.target.playVideo?.();
                } catch {}
              } else if (e.data === S.ENDED) {
                setPlaying(false);
                setBuffering(false);
                clearInterval(pollRef.current);
                saveProgress(e.target.getDuration(), e.target.getDuration());
                if (loopRef.current) {
                  e.target.seekTo(0, true);
                  e.target.playVideo();
                }
              }
            },
            onError: () => {
              if (cancelled || gen !== loadGenRef.current) return;
              clearTimeout(startupWatchdog);
              activateServerStreamFallback(gen, videoId);
            },
          },
        });
      } catch {
        if (!cancelled && gen === loadGenRef.current) {
          activateServerStreamFallback(gen, videoId);
        }
      }
    };

    mountYouTubeEngine();

    return () => {
      cancelled = true;
      clearTimeout(startupWatchdog);
      clearInterval(pollRef.current);
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {}
        ytPlayerRef.current = null;
      }
    };
  }, [
    videoId,
    isOnline,
    isDirectFile,
    checkingOffline,
    isOfflineSaved,
    currentVideo?.id,
    activateServerStreamFallback,
    startPoll,
    saveProgress,
  ]);

  // Auto-hide controls after 3.5s while playing
  const bumpControls = useCallback(() => {
    setShowCtrl(true);
    clearTimeout(hideTimer.current);
    if (playing && !activeTab) {
      hideTimer.current = setTimeout(() => {
        setShowCtrl(false);
        setShowSpeed(false);
        setShowVol(false);
      }, 3500);
    }
  }, [playing, activeTab]);

  useEffect(() => {
    bumpControls();
    return () => clearTimeout(hideTimer.current);
  }, [playing, bumpControls]);

  // Fullscreen sync
  useEffect(() => {
    const fn = () => {
      const isFs = !!(
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.msFullscreenElement
      );
      setFullscreen(isFs);
    };
    document.addEventListener("fullscreenchange", fn);
    document.addEventListener("webkitfullscreenchange", fn);
    return () => {
      document.removeEventListener("fullscreenchange", fn);
      document.removeEventListener("webkitfullscreenchange", fn);
    };
  }, []);

  // Player controls
  const togglePlay = useCallback(() => {
    if (isDirectFile) {
      const v = nativeVideoRef.current;
      if (!v) return;
      if (v.paused) {
        v.play().catch(() => {});
      } else {
        v.pause();
      }
      bumpControls();
      return;
    }

    const p = ytPlayerRef.current;
    if (!p) return;
    try {
      const state = typeof p.getPlayerState === "function" ? p.getPlayerState() : -1;
      if (state === 1) {
        p.pauseVideo();
      } else {
        p.playVideo();
      }
    } catch {}
    bumpControls();
  }, [isDirectFile, bumpControls]);

  const seek = useCallback(
    (s) => {
      const t = Math.max(0, Math.min(s, duration || 0));
      if (isDirectFile) {
        if (nativeVideoRef.current) {
          nativeVideoRef.current.currentTime = t;
          setCurrent(t);
        }
        bumpControls();
        return;
      }
      if (!ytPlayerRef.current || typeof ytPlayerRef.current.seekTo !== "function") return;
      try {
        ytPlayerRef.current.seekTo(t, true);
        setCurrent(t);
      } catch {}
      bumpControls();
    },
    [duration, isDirectFile, bumpControls]
  );

  const skip = useCallback(
    (d) => {
      if (isDirectFile) {
        if (nativeVideoRef.current) {
          seek((nativeVideoRef.current.currentTime || 0) + d);
        }
        return;
      }
      const cur = ytPlayerRef.current?.getCurrentTime?.() ?? currentTime;
      seek(cur + d);
    },
    [isDirectFile, currentTime, seek]
  );

  const changeVol = useCallback(
    (val) => {
      const v = Math.max(0, Math.min(100, Number(val)));
      setVolume(v);
      if (isDirectFile) {
        if (nativeVideoRef.current) {
          nativeVideoRef.current.volume = v / 100;
          if (v === 0) {
            nativeVideoRef.current.muted = true;
            setMuted(true);
          } else if (muted) {
            nativeVideoRef.current.muted = false;
            setMuted(false);
          }
        }
        return;
      }
      try {
        ytPlayerRef.current?.setVolume?.(v);
        if (v === 0) {
          ytPlayerRef.current?.mute?.();
          setMuted(true);
        } else if (muted) {
          ytPlayerRef.current?.unMute?.();
          setMuted(false);
        }
      } catch {}
    },
    [isDirectFile, muted]
  );

  const toggleMute = useCallback(() => {
    if (isDirectFile) {
      if (!nativeVideoRef.current) return;
      const nextMuted = !muted;
      nativeVideoRef.current.muted = nextMuted;
      setMuted(nextMuted);
      if (!nextMuted && volume === 0) {
        setVolume(70);
        nativeVideoRef.current.volume = 0.7;
      }
      return;
    }
    if (!ytPlayerRef.current) return;
    try {
      if (muted) {
        ytPlayerRef.current.unMute();
        setMuted(false);
        if (volume === 0) {
          setVolume(70);
          ytPlayerRef.current.setVolume(70);
        }
      } else {
        ytPlayerRef.current.mute();
        setMuted(true);
      }
    } catch {}
  }, [isDirectFile, muted, volume]);

  const changeSpeed = useCallback(
    (r) => {
      setSpeed(r);
      setShowSpeed(false);
      if (isDirectFile) {
        if (nativeVideoRef.current) {
          nativeVideoRef.current.playbackRate = r;
        }
        return;
      }
      try {
        ytPlayerRef.current?.setPlaybackRate?.(r);
      } catch {}
    },
    [isDirectFile]
  );

  const toggleFs = useCallback(async () => {
    const el = wrapRef.current;
    const vidEl = nativeVideoRef.current;
    const isFs = !!(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.msFullscreenElement
    );

    try {
      if (!isFs) {
        if (el?.requestFullscreen) {
          await el.requestFullscreen();
        } else if (el?.webkitRequestFullscreen) {
          el.webkitRequestFullscreen();
        } else if (vidEl?.webkitEnterFullscreen) {
          vidEl.webkitEnterFullscreen();
        } else {
          setFullscreen((prev) => !prev);
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (document.webkitExitFullscreen) {
          document.webkitExitFullscreen();
        } else {
          setFullscreen(false);
        }
      }
    } catch {
      setFullscreen((prev) => !prev);
    }
  }, []);

  const switchToVideo = useCallback(
    (targetVid) => {
      if (!targetVid || targetVid.id === currentVideo?.id) return;
      saveProgress(currentTime, duration);
      setCurrentVideo(targetVid);
    },
    [currentVideo?.id, currentTime, duration, saveProgress]
  );

  const handleClosePlayer = useCallback(() => {
    saveProgress(currentTime, duration);
    loadGenRef.current += 1;
    teardownActiveEngines();
    onClose?.();
  }, [currentTime, duration, saveProgress, teardownActiveEngines, onClose]);

  const handleRetryPlayback = useCallback(() => {
    setPlaybackError(false);
    setFallbackStreamUrl(null);
    setHasFirstFrame(false);
    setBuffering(true);
    // Re-trigger engine mount by bumping offline check
    setCheckingOffline(true);
    setTimeout(() => setCheckingOffline(false), 30);
  }, []);

  // Touch gestures (double tap skip, swipe up for fullscreen)
  const { gestureFeedback, touchHandlers } = usePlayerGestures({
    onSkipForward: () => skip(10),
    onSkipBackward: () => skip(-10),
    onTogglePlay: togglePlay,
    onEnterFullscreen: () => {
      if (!fullscreen) toggleFs();
    },
    onExitFullscreen: () => {
      if (fullscreen) toggleFs();
    },
    isFullscreen: fullscreen,
  });

  // Keyboard shortcuts
  useEffect(() => {
    const fn = (e) => {
      if (["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
      if (e.code === "Space" || e.code === "KeyK") {
        e.preventDefault();
        togglePlay();
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        skip(10);
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        skip(-10);
      } else if (e.code === "ArrowUp") {
        e.preventDefault();
        changeVol(volume + 10);
      } else if (e.code === "ArrowDown") {
        e.preventDefault();
        changeVol(volume - 10);
      } else if (e.code === "KeyM") {
        toggleMute();
      } else if (e.code === "KeyF") {
        toggleFs();
      } else if (e.code === "Escape" && !fullscreen) {
        handleClosePlayer();
      }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [togglePlay, skip, changeVol, volume, toggleMute, toggleFs, fullscreen, handleClosePlayer]);

  // Seek bar pointer capture
  const computePctFromClientX = (clientX) => {
    if (!seekBarRef.current) return 0;
    const r = seekBarRef.current.getBoundingClientRect();
    if (!r.width) return 0;
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width));
  };

  const handleSeekPointerDown = (e) => {
    if (!duration) return;
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const p = computePctFromClientX(e.clientX);
    setIsDraggingSeek(true);
    setDragSeekPct(p * 100);
    setHoverPct(p * 100);
    setHoverTime(p * duration);
  };

  const handleSeekPointerMove = (e) => {
    if (!duration) return;
    const p = computePctFromClientX(e.clientX);
    setHoverPct(p * 100);
    setHoverTime(p * duration);
    if (isDraggingSeek) {
      setDragSeekPct(p * 100);
    }
  };

  const handleSeekPointerUp = (e) => {
    if (!duration) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    const p = computePctFromClientX(e.clientX);
    setIsDraggingSeek(false);
    setDragSeekPct(null);
    seek(p * duration);
  };

  const quickBookmark = () => {
    if (!user || !currentVideo?.id) return;
    addBm.mutate({
      video_id: currentVideo.id,
      user_email: user.email,
      timestamp: Math.floor(currentTime),
      label: `علامة عند ${fmt(currentTime)}`,
    });
    setJustAddedBm(true);
    setTimeout(() => setJustAddedBm(false), 1500);
  };

  const handleToggleFavClick = () => {
    setLocalFav((prev) => !prev);
    if (onToggleFav) onToggleFav(currentVideo);
  };

  const handleShare = async () => {
    const shareUrl = currentVideo?.youtube_url || window.location.href;
    const shareData = {
      title: currentVideo?.title || t.appName || "DAR AL TAWHID",
      text: currentVideo?.title || "",
      url: shareUrl,
    };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else {
        await navigator.clipboard.writeText(shareUrl);
        toast.success(t.linkCopied || "تم نسخ رابط الفيديو");
      }
    } catch {}
  };

  const pct =
    isDraggingSeek && dragSeekPct !== null
      ? dragSeekPct
      : duration > 0
      ? Math.min(100, (currentTime / duration) * 100)
      : 0;

  const isLive = currentVideo?.is_live || currentVideo?.video_type === "live";

  // STRICT SINGLE-SPINNER INVARIANT:
  // Show our unified loading circle ONLY while waiting for first frame (`!hasFirstFrame` or `checkingOffline`),
  // OR when playing a direct file (`isDirectFile`) that enters buffering.
  // When YouTube IFrame is visible (`!isDirectFile && hasFirstFrame`), YouTube renders its own native buffering spinner inside the iframe, so we NEVER stack a second React spinner over it.
  const showSingleLoadingSpinner =
    !playbackError &&
    (checkingOffline || !hasFirstFrame || (isDirectFile && buffering));

  const posterThumbnail =
    currentVideo?.thumbnail ||
    (videoId ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg` : "");

  return (
    <div
      className="fixed inset-0 z-50 bg-black/95 backdrop-blur-2xl flex flex-col items-center justify-start md:justify-center overflow-y-auto"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClosePlayer();
      }}
    >
      <div
        className={`w-full transition-all duration-300 ${
          fullscreen
            ? "max-w-none h-screen flex flex-col justify-center"
            : "max-w-5xl my-auto px-0 sm:px-4 py-0 sm:py-4"
        }`}
      >
        {/* Top Modal Header (Outside fullscreen) */}
        {!fullscreen && (
          <div className="flex items-center justify-between px-4 py-3 sm:px-2 sm:py-2.5 bg-zinc-950/80 sm:bg-transparent border-b border-white/10 sm:border-none">
            <div className="flex items-center gap-2.5 min-w-0">
              {isLive ? (
                <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold animate-pulse shrink-0">
                  <Radio className="w-3 h-3" />
                  {t.liveBadge || "مباشر"}
                </span>
              ) : (
                currentVideo?.category && (
                  <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-bold shrink-0">
                    {catLabel(currentVideo.category, t.langCode)}
                  </span>
                )
              )}
              <h2 className="text-white font-bold text-sm sm:text-base truncate font-arabic-heading">
                {currentVideo?.title}
              </h2>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {prevVideo && (
                <button
                  onClick={() => switchToVideo(prevVideo)}
                  className="hidden sm:flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white/80 hover:text-white text-xs font-bold transition-all"
                  title={`${t.prevVideo || "السابق"}: ${prevVideo.title}`}
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  <span>{t.prevVideo || "السابق"}</span>
                </button>
              )}
              {nextVideo && (
                <button
                  onClick={() => switchToVideo(nextVideo)}
                  className="hidden sm:flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white/80 hover:text-white text-xs font-bold transition-all"
                  title={`${t.nextVideo || "التالي"}: ${nextVideo.title}`}
                >
                  <span>{t.nextVideo || "التالي"}</span>
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                onClick={handleClosePlayer}
                aria-label={t.closePlayer || "إغلاق المشغل"}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-red-500/20 hover:text-red-400 border border-white/10 flex items-center justify-center text-white/80 transition-all"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}

        {/* Main Video Surface Wrapper */}
        <div
          ref={wrapRef}
          className={`relative bg-black overflow-hidden select-none group shadow-[0_25px_70px_rgba(0,0,0,0.85)] ${
            fullscreen
              ? "w-full h-screen rounded-none"
              : "w-full aspect-video sm:rounded-2xl sm:border sm:border-white/15"
          }`}
          onMouseMove={bumpControls}
          onTouchStart={(e) => {
            bumpControls();
            touchHandlers?.onTouchStart?.(e);
          }}
          onTouchMove={touchHandlers?.onTouchMove}
          onTouchEnd={touchHandlers?.onTouchEnd}
        >
          {/* Offline Notice when not connected and not downloaded */}
          {!isOnline && !isOfflineSaved ? (
            <OfflineVideoNotice
              title={currentVideo?.title}
              onRetry={() => window.location.reload()}
            />
          ) : (
            <>
              {/* Active Engine Surface: Strictly ONE of Native <video> OR YouTube Container */}
              {isDirectFile ? (
                <video
                  key={activeDirectSrc}
                  ref={nativeVideoRef}
                  src={activeDirectSrc}
                  poster={posterThumbnail}
                  className="w-full h-full object-contain pointer-events-none"
                  playsInline
                  autoPlay
                  loop={loop}
                  onLoadedMetadata={(e) => {
                    setReady(true);
                    setDuration(e.currentTarget.duration || 0);
                    e.currentTarget.volume = volume / 100;
                    e.currentTarget.muted = muted;
                  }}
                  onLoadedData={() => {
                    setReady(true);
                    setHasFirstFrame(true);
                    setBuffering(false);
                  }}
                  onPlay={() => {
                    setPlaying(true);
                    setHasFirstFrame(true);
                    setBuffering(false);
                    setPlaybackError(false);
                  }}
                  onPlaying={() => {
                    setPlaying(true);
                    setHasFirstFrame(true);
                    setBuffering(false);
                  }}
                  onPause={() => {
                    setPlaying(false);
                    setBuffering(false);
                    if (nativeVideoRef.current) {
                      saveProgress(
                        nativeVideoRef.current.currentTime,
                        nativeVideoRef.current.duration
                      );
                    }
                  }}
                  onWaiting={() => setBuffering(true)}
                  onTimeUpdate={(e) => {
                    const t = e.currentTarget.currentTime || 0;
                    setCurrent(t);
                    if (t > 0.05 && !hasFirstFrame) {
                      setHasFirstFrame(true);
                    }
                  }}
                  onEnded={(e) => {
                    setPlaying(false);
                    saveProgress(
                      e.currentTarget.duration,
                      e.currentTarget.duration
                    );
                  }}
                  onError={() => {
                    setBuffering(false);
                    setPlaybackError(true);
                  }}
                />
              ) : (
                <div
                  ref={ytContainerRef}
                  className="w-full h-full pointer-events-none"
                />
              )}

              {/* Opaque Poster Cover while waiting for first frame so YouTube's internal spinner is NEVER visible beneath our spinner */}
              {!hasFirstFrame && !playbackError && (
                <div className="absolute inset-0 z-10 bg-zinc-950 flex items-center justify-center pointer-events-none">
                  {posterThumbnail && (
                    <img
                      src={posterThumbnail}
                      alt={currentVideo?.title || ""}
                      className="w-full h-full object-cover opacity-55"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/60" />
                </div>
              )}

              {/* Click Shield over video surface */}
              <div
                className="absolute inset-0 z-[15] cursor-pointer"
                onClick={() => {
                  if (showSpeed || showVol) {
                    setShowSpeed(false);
                    setShowVol(false);
                    return;
                  }
                  togglePlay();
                }}
                onDoubleClick={toggleFs}
              />

              {/* Gesture Visual Feedback (Double-tap ±10s) */}
              {gestureFeedback && (
                <div
                  className={`absolute top-1/2 -translate-y-1/2 z-30 pointer-events-none flex flex-col items-center justify-center w-20 h-20 rounded-full bg-black/65 backdrop-blur-md border border-amber-400/40 text-amber-300 animate-ping-once ${
                    gestureFeedback.side === "right" ? "right-10" : "left-10"
                  }`}
                >
                  {gestureFeedback.type === "forward" ? (
                    <FastForward className="w-7 h-7" />
                  ) : (
                    <Rewind className="w-7 h-7" />
                  )}
                  <span className="text-xs font-bold mt-1">
                    {gestureFeedback.label}
                  </span>
                </div>
              )}

              {/* STRICT SINGLE LOADING INDICATOR */}
              {showSingleLoadingSpinner && (
                <div
                  className="absolute inset-0 z-20 flex flex-col items-center justify-center pointer-events-none"
                  data-testid="single-video-loading-indicator"
                >
                  <div className="w-13 h-13 p-3 rounded-full bg-black/60 backdrop-blur-md border border-amber-400/30 flex items-center justify-center shadow-xl">
                    <Loader2 className="w-7 h-7 text-amber-400 animate-spin" />
                  </div>
                </div>
              )}

              {/* Error Recovery Overlay */}
              {playbackError && (
                <div className="absolute inset-0 z-30 bg-black/85 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center">
                  <AlertCircle className="w-11 h-11 text-amber-400 mb-3" />
                  <p className="text-white font-bold text-sm sm:text-base mb-1">
                    {t.videoLoadError || "تعذر تحميل بث الفيديو في المشغل المدمج"}
                  </p>
                  <p className="text-white/60 text-xs mb-4 max-w-sm">
                    {t.videoLoadErrorSub || "يمكنك إعادة المحاولة أو فتح الفيديو مباشرة."}
                  </p>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={handleRetryPlayback}
                      className="flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs transition-all"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>{t.retryBtn || "إعادة المحاولة"}</span>
                    </button>
                    {nextVideo && (
                      <button
                        onClick={() => switchToVideo(nextVideo)}
                        className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs transition-all"
                      >
                        <span>{t.nextVideo || "الفيديو التالي"}</span>
                        <SkipBack className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Center Play Button when Paused */}
              {!playing && hasFirstFrame && !showSingleLoadingSpinner && !playbackError && (
                <div
                  className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none"
                >
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePlay();
                    }}
                    aria-label={t.playVideoLabel || "تشغيل الفيديو"}
                    className="pointer-events-auto w-16 h-16 sm:w-20 sm:h-20 rounded-full flex items-center justify-center transition-all duration-200 hover:scale-110 active:scale-95 shadow-[0_0_50px_rgba(212,175,55,0.45)] bg-gradient-to-br from-amber-400 to-amber-600 text-zinc-950"
                  >
                    <Play className="w-8 h-8 fill-zinc-950 ml-0.5" />
                  </button>
                </div>
              )}

              {/* Top Overlay Inside Fullscreen */}
              {fullscreen && (
                <div
                  className={`absolute top-0 inset-x-0 z-30 flex items-center justify-between px-5 py-4 bg-gradient-to-b from-black/85 via-black/40 to-transparent transition-opacity duration-300 ${
                    showCtrl || !playing ? "opacity-100" : "opacity-0 pointer-events-none"
                  }`}
                >
                  <h3 className="text-white font-bold text-base truncate max-w-xl">
                    {currentVideo?.title}
                  </h3>
                  <button
                    onClick={toggleFs}
                    className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
                  >
                    <Minimize className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Bottom Control Bar */}
              <div
                className={`absolute inset-x-0 bottom-0 z-30 transition-all duration-300 bg-gradient-to-t from-black/95 via-black/75 to-transparent pt-10 pb-3 px-3 sm:px-5 ${
                  showCtrl || !playing
                    ? "opacity-100 translate-y-0"
                    : "opacity-0 translate-y-2 pointer-events-none"
                }`}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Interactive Seek Bar */}
                {!isLive && (
                  <div
                    ref={seekBarRef}
                    dir="ltr"
                    onPointerDown={handleSeekPointerDown}
                    onPointerMove={handleSeekPointerMove}
                    onPointerUp={handleSeekPointerUp}
                    onPointerCancel={handleSeekPointerUp}
                    onMouseLeave={() => {
                      if (!isDraggingSeek) setHoverTime(null);
                    }}
                    className="relative h-6 flex items-center cursor-pointer group/seek mb-1.5 touch-none"
                  >
                    {hoverTime !== null && duration > 0 && (
                      <div
                        className="absolute -top-8 -translate-x-1/2 px-2 py-0.5 rounded-md text-[11px] font-mono font-bold text-amber-300 bg-zinc-900/95 border border-amber-400/30 pointer-events-none shadow-lg whitespace-nowrap"
                        style={{
                          left: `${Math.max(4, Math.min(96, hoverPct))}%`,
                        }}
                      >
                        {fmt(hoverTime)}
                      </div>
                    )}

                    {/* Track */}
                    <div className="w-full h-1.5 group-hover/seek:h-2.5 bg-white/20 rounded-full overflow-hidden transition-all relative">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300"
                        style={{ width: `${pct}%` }}
                      />
                      {bookmarks.map((b) =>
                        duration > 0 ? (
                          <div
                            key={b.id}
                            title={b.label}
                            style={{
                              left: `${Math.min(100, (b.timestamp / duration) * 100)}%`,
                            }}
                            className="absolute top-0 w-1 h-full bg-emerald-400"
                          />
                        ) : null
                      )}
                    </div>

                    {/* Thumb */}
                    <div
                      className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-amber-300 shadow-[0_0_10px_rgba(212,175,55,0.9)] ring-2 ring-black transition-transform group-hover/seek:scale-125 pointer-events-none"
                      style={{ left: `${pct}%` }}
                    />
                  </div>
                )}

                {/* Controls Row */}
                <div className="flex items-center justify-between gap-2" dir="ltr">
                  {/* Left Cluster: Play, Prev/Next, Skip ±10s, Volume, Time */}
                  <div className="flex items-center gap-1 sm:gap-1.5">
                    <PlayerButton
                      onClick={togglePlay}
                      title={playing ? `${t.pauseBtn || "إيقاف مؤقت"} (Space)` : `${t.playVideoLabel || "تشغيل"} (Space)`}
                      variant="gold"
                    >
                      {playing ? (
                        <Pause className="w-4 h-4 fill-current" />
                      ) : (
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      )}
                    </PlayerButton>

                    {prevVideo && (
                      <PlayerButton
                        onClick={() => switchToVideo(prevVideo)}
                        title={`${t.prevVideo || "السابق"}: ${prevVideo.title}`}
                        size="sm"
                      >
                        <SkipBack className="w-4 h-4" />
                      </PlayerButton>
                    )}

                    <PlayerButton
                      onClick={() => skip(-10)}
                      title={t.rewind10s || "رجوع 10 ثوانٍ"}
                      size="sm"
                    >
                      <Rewind className="w-4 h-4" />
                    </PlayerButton>

                    <PlayerButton
                      onClick={() => skip(10)}
                      title={t.forward10s || "تقديم 10 ثوانٍ"}
                      size="sm"
                    >
                      <FastForward className="w-4 h-4" />
                    </PlayerButton>

                    {nextVideo && (
                      <PlayerButton
                        onClick={() => switchToVideo(nextVideo)}
                        title={`${t.nextVideo || "التالي"}: ${nextVideo.title}`}
                        size="sm"
                      >
                        <SkipForward className="w-4 h-4" />
                      </PlayerButton>
                    )}

                    {/* Volume */}
                    <div className="relative flex items-center">
                      <PlayerButton
                        onClick={toggleMute}
                        onMouseEnter={() => setShowVol(true)}
                        title={muted ? `${t.unmuteLabel || "إلغاء الكتم"} (M)` : `${t.muteLabel || "كتم الصوت"} (M)`}
                        size="sm"
                      >
                        {muted || volume === 0 ? (
                          <VolumeX className="w-4 h-4 text-red-400" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                      </PlayerButton>

                      {showVol && (
                        <div
                          onMouseLeave={() => setShowVol(false)}
                          className="hidden sm:flex items-center px-2.5 py-1.5 rounded-xl bg-zinc-900/95 border border-white/15 ml-1"
                        >
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={muted ? 0 : volume}
                            onChange={(e) => changeVol(Number(e.target.value))}
                            className="w-20 h-1 accent-amber-400 cursor-pointer"
                          />
                        </div>
                      )}
                    </div>

                    {/* Time Display */}
                    {!isLive ? (
                      <div className="text-[11px] sm:text-xs font-mono text-white/80 px-1.5 select-none whitespace-nowrap">
                        <span className="text-amber-300 font-semibold">
                          {fmt(currentTime)}
                        </span>
                        <span className="mx-1 text-white/35">/</span>
                        <span>{fmt(duration)}</span>
                      </div>
                    ) : (
                      <span className="text-[11px] font-bold text-red-400 px-2 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping" />
                        {t.liveStreamBadge || "بث مباشر"}
                      </span>
                    )}
                  </div>

                  {/* Right Cluster: Speed, Loop, Bookmark, Download, Playlist, Fullscreen */}
                  <div className="flex items-center gap-1 sm:gap-1.5">
                    {user && !isLive && (
                      <PlayerButton
                        onClick={quickBookmark}
                        active={justAddedBm}
                        title={t.quickBookmarkTip || "حفظ علامة زمنية سريعة"}
                        size="sm"
                      >
                        {justAddedBm ? (
                          <Check className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <Bookmark className="w-4 h-4" />
                        )}
                      </PlayerButton>
                    )}

                    {/* Loop */}
                    <PlayerButton
                      onClick={() => setLoop((l) => !l)}
                      active={loop}
                      title={t.loopVideoTip || "تكرار الفيديو"}
                      size="sm"
                    >
                      <Repeat className="w-4 h-4" />
                    </PlayerButton>

                    {/* Playback Speed */}
                    <div className="relative">
                      <PlayerButton
                        onClick={() => setShowSpeed((s) => !s)}
                        active={speed !== 1}
                        title={t.playbackSpeed || "سرعة التشغيل"}
                        size="sm"
                      >
                        <span className="text-[11px] font-mono font-bold px-1">
                          {speed}x
                        </span>
                      </PlayerButton>
                      {showSpeed && (
                        <div className="absolute bottom-11 right-0 z-40 bg-zinc-900/95 backdrop-blur-xl border border-amber-400/25 rounded-xl p-1.5 shadow-2xl min-w-[84px]">
                          {SPEEDS.map((r) => (
                            <button
                              key={r}
                              onClick={() => changeSpeed(r)}
                              className={`w-full text-center px-2.5 py-1.5 rounded-lg text-xs font-mono transition-colors ${
                                speed === r
                                  ? "bg-amber-400/20 text-amber-300 font-bold"
                                  : "text-white/75 hover:bg-white/10"
                              }`}
                            >
                              {r}x
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Fullscreen */}
                    <PlayerButton
                      onClick={toggleFs}
                      title={fullscreen ? `${t.exitFullscreenTip || "إنهاء ملء الشاشة"} (F)` : `${t.fullscreenTip || "ملء الشاشة"} (F)`}
                      size="sm"
                    >
                      {fullscreen ? (
                        <Minimize className="w-4 h-4" />
                      ) : (
                        <Maximize className="w-4 h-4" />
                      )}
                    </PlayerButton>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Below-Player Action Bar & Panels (Hidden in Fullscreen) */}
        {!fullscreen && (
          <div className="px-3 sm:px-0 mt-3 space-y-3">
            {/* Action Pills Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-900/80 border border-white/10 rounded-2xl p-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {/* Like / Favorite */}
                <button
                  onClick={handleToggleFavClick}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all border ${
                    localFav
                      ? "bg-rose-500/20 border-rose-500/40 text-rose-300"
                      : "bg-white/5 border-white/10 text-white/75 hover:bg-white/10"
                  }`}
                >
                  <Heart
                    className={`w-3.5 h-3.5 ${
                      localFav ? "fill-rose-400 text-rose-400" : ""
                    }`}
                  />
                  <span>{localFav ? (t.inFavoritesBtn || "في المفضلة") : (t.likeBtn || "أعجبني")}</span>
                </button>

                {/* Offline Download */}
                <button
                  onClick={handleDownloadOffline}
                  disabled={downloadingOffline}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all border ${
                    isOfflineSaved
                      ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                      : "bg-white/5 border-white/10 text-white/75 hover:bg-white/10"
                  }`}
                >
                  {downloadingOffline ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                      <span>{downloadProgress}%</span>
                    </>
                  ) : isOfflineSaved ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{t.offlineSavedShort || "محفوظ بدون نت"}</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      <span>{t.downloadOfflineBtn || "تنزيل بدون نت"}</span>
                    </>
                  )}
                </button>

                {/* Share */}
                <button
                  onClick={handleShare}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-white/5 hover:bg-white/10 border border-white/10 text-white/75 transition-all"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{t.shareBtn || "مشاركة"}</span>
                </button>
              </div>

              {/* Tabs: Bookmarks, Notes, Related Playlist */}
              <div className="flex flex-wrap items-center gap-1.5">
                {user && (
                  <>
                    <button
                      onClick={() =>
                        setActiveTab(activeTab === "bookmarks" ? null : "bookmarks")
                      }
                      className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all border ${
                        activeTab === "bookmarks"
                          ? "bg-amber-500/20 border-amber-400/40 text-amber-300"
                          : "bg-white/5 border-white/10 text-white/70 hover:bg-white/10"
                      }`}
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                      <span>{t.bookmarksTab || "العلامات"} ({bookmarks.length})</span>
                    </button>

                    <button
                      onClick={() =>
                        setActiveTab(activeTab === "notes" ? null : "notes")
                      }
                      className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all border ${
                        activeTab === "notes"
                          ? "bg-amber-500/20 border-amber-400/40 text-amber-300"
                          : "bg-white/5 border-white/10 text-white/70 hover:bg-white/10"
                      }`}
                    >
                      <StickyNote className="w-3.5 h-3.5" />
                      <span>{t.notesTab || "الملاحظات"} ({notes.length})</span>
                    </button>
                  </>
                )}

                {relatedVideos.length > 0 && (
                  <button
                    onClick={() =>
                      setActiveTab(activeTab === "playlist" ? null : "playlist")
                    }
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all border ${
                      activeTab === "playlist"
                        ? "bg-amber-500/20 border-amber-400/40 text-amber-300"
                        : "bg-white/5 border-white/10 text-white/70 hover:bg-white/10"
                    }`}
                  >
                    <ListVideo className="w-3.5 h-3.5" />
                    <span>{t.suggestedVideosTab || "مقاطع مقترحة"} ({relatedVideos.length})</span>
                  </button>
                )}
              </div>
            </div>

            {/* Expandable Description */}
            {currentVideo?.description && (
              <div className="bg-zinc-900/60 border border-white/10 rounded-2xl p-3">
                <button
                  onClick={() => setShowDetails((s) => !s)}
                  className="w-full flex items-center justify-between text-xs font-bold text-white/70 hover:text-white"
                >
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    {t.videoDetailsTitle || "تفاصيل ووصف المقطع"}
                  </span>
                  {showDetails ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>
                {showDetails && (
                  <p className="mt-2.5 text-xs text-white/70 leading-relaxed whitespace-pre-line border-t border-white/10 pt-2.5">
                    {currentVideo.description}
                  </p>
                )}
              </div>
            )}

            {/* Active Tab Drawer */}
            {activeTab === "bookmarks" && user && (
              <div className="bg-zinc-900/90 border border-white/10 rounded-2xl p-4 space-y-3">
                <div className="flex gap-2">
                  <input
                    value={bmLabel}
                    onChange={(e) => setBmLabel(e.target.value)}
                    placeholder={`${t.bookmarkPlaceholder || "اسم العلامة عند"} ${fmt(currentTime)}...`}
                    className="flex-1 bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400/50"
                  />
                  <button
                    onClick={() =>
                      addBm.mutate({
                        video_id: currentVideo.id,
                        user_email: user.email,
                        timestamp: Math.floor(currentTime),
                        label: bmLabel.trim() || `${t.bookmarkPlaceholder || "علامة عند"} ${fmt(currentTime)}`,
                      })
                    }
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t.addBtn || "إضافة"}
                  </button>
                </div>
                {bookmarks.length === 0 ? (
                  <p className="text-center text-white/40 text-xs py-3">
                    {t.noVideoBookmarksYet || "لا توجد علامات محفوظة لهذا الفيديو بعد"}
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto">
                    {bookmarks.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between p-2 rounded-xl bg-white/5 hover:bg-white/10 transition-colors"
                      >
                        <button
                          onClick={() => seek(b.timestamp)}
                          className="flex items-center gap-2 text-xs text-white font-medium"
                        >
                          <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-[11px]">
                            {fmt(b.timestamp)}
                          </span>
                          <span>{b.label}</span>
                        </button>
                        <button
                          onClick={() => delBm.mutate(b.id)}
                          className="text-white/40 hover:text-red-400 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === "notes" && user && (
              <div className="bg-zinc-900/90 border border-white/10 rounded-2xl p-4 space-y-3">
                <div className="flex gap-2">
                  <input
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder={`${t.notePlaceholder || "اكتب فائدة أو ملاحظة عند"} ${fmt(currentTime)}...`}
                    className="flex-1 bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400/50"
                  />
                  <button
                    onClick={() => {
                      if (!noteText.trim()) return;
                      addNote.mutate({
                        video_id: currentVideo.id,
                        user_email: user.email,
                        timestamp: Math.floor(currentTime),
                        content: noteText.trim(),
                      });
                    }}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t.save || "حفظ"}
                  </button>
                </div>
                {notes.length === 0 ? (
                  <p className="text-center text-white/40 text-xs py-3">
                    {t.noVideoNotesYet || "لا توجد ملاحظات مسجلة لهذا الفيديو بعد"}
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {notes.map((n) => (
                      <div
                        key={n.id}
                        className="flex items-start justify-between gap-2 p-2.5 rounded-xl bg-white/5"
                      >
                        <div className="space-y-1">
                          <button
                            onClick={() => seek(n.timestamp)}
                            className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-[10px]"
                          >
                            {fmt(n.timestamp)}
                          </button>
                          <p className="text-xs text-white/85 leading-relaxed">
                            {n.content}
                          </p>
                        </div>
                        <button
                          onClick={() => delNote.mutate(n.id)}
                          className="text-white/40 hover:text-red-400 p-1 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === "playlist" && relatedVideos.length > 0 && (
              <PlaylistPanel
                videos={relatedVideos}
                currentVideoId={currentVideo?.id}
                onSelect={switchToVideo}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}