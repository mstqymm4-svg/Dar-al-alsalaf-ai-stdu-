import { useRef, useState, useCallback, useEffect } from "react";
import { getCurrentT } from "@/lib/i18n";

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/**
 * Touch gestures for the video player:
 * - Double-tap left/right half: skip -/+10s (with visual gestureFeedback & ripple)
 * - Vertical swipe up/down: enter/exit fullscreen (or adjust brightness/volume if player is provided)
 * - Horizontal drag: scrub with a seek preview (committed on release if duration/getCurrentTime provided)
 */
export function usePlayerGestures({
  onSkipForward,
  onSkipBackward,
  onEnterFullscreen,
  onExitFullscreen,
  isFullscreen,
  player,
  duration,
  getCurrentTime,
  onVolumeSync,
  onSeekCommit,
} = {}) {
  const [gestureFeedback, setGestureFeedback] = useState(null); // { side: 'left'|'right', type: 'forward'|'backward', label: '+10s'|'-10s' }
  const [seekPreview, setSeekPreview] = useState(null);
  const [adjust, setAdjust] = useState(null);
  const [ripple, setRipple] = useState(null);
  const [brightness, setBrightness] = useState(1);

  const touch = useRef(null);
  const lastTap = useRef({ t: 0, side: "" });
  const clearTimer = useRef(null);
  const rippleTimer = useRef(null);
  const feedbackTimer = useRef(null);
  const brightRef = useRef(1);

  useEffect(() => {
    return () => {
      if (clearTimer.current) clearTimeout(clearTimer.current);
      if (rippleTimer.current) clearTimeout(rippleTimer.current);
      if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    };
  }, []);

  const clearFeedback = useCallback(() => {
    if (clearTimer.current) clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => {
      setSeekPreview(null);
      setAdjust(null);
    }, 600);
  }, []);

  const triggerSkipFeedback = useCallback((side, type, label) => {
    setGestureFeedback({ side, type, label });
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    feedbackTimer.current = setTimeout(() => {
      setGestureFeedback(null);
    }, 600);
  }, []);

  const onTouchStart = useCallback(
    (e) => {
      if (!e?.touches || e.touches.length !== 1) return;
      if (clearTimer.current) {
        clearTimeout(clearTimer.current);
        clearTimer.current = null;
      }
      let vol = 100;
      try {
        vol = player?.getVolume?.() ?? 100;
      } catch {}
      const curTime = typeof getCurrentTime === "function" ? getCurrentTime() || 0 : 0;
      touch.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        time: curTime,
        volume: vol,
        bright: brightRef.current,
        mode: null,
        target: null,
        w: e.currentTarget?.clientWidth || (typeof window !== "undefined" ? window.innerWidth : 360),
        h: e.currentTarget?.clientHeight || (typeof window !== "undefined" ? window.innerHeight : 640),
      };
    },
    [player, getCurrentTime]
  );

  const onTouchMove = useCallback(
    (e) => {
      const st = touch.current;
      if (!st || !e?.touches || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - st.x;
      const dy = e.touches[0].clientY - st.y;

      if (!st.mode) {
        if (Math.abs(dx) > 34 && Math.abs(dx) > Math.abs(dy)) {
          st.mode = "seek";
        } else if (Math.abs(dy) > 42 && Math.abs(dy) > Math.abs(dx)) {
          st.mode = "vertical";
          st.dy = dy;
        }
      }
      if (!st.mode) return;

      if (st.mode === "vertical") {
        st.dy = dy;
        if (player && onVolumeSync) {
          const isLeft = st.x < st.w / 2;
          if (isLeft) {
            const v = clamp(st.bright - dy / (st.h * 0.7), 0.25, 1);
            brightRef.current = v;
            setBrightness(v);
            setAdjust({ type: "brightness", value: Math.round(v * 100) });
          } else {
            const v = Math.round(clamp(st.volume - (dy / (st.h * 0.6)) * 100, 0, 100));
            try {
              player?.setVolume?.(v);
              if (v === 0) player?.mute?.();
              else player?.unMute?.();
            } catch {}
            onVolumeSync?.(v, v === 0);
            setAdjust({ type: "volume", value: v });
          }
        }
        return;
      }

      if (st.mode === "seek" && typeof getCurrentTime === "function" && duration > 0) {
        const ratio = clamp(dx / (st.w * 0.9), -1, 1);
        const span = duration || 0;
        st.target = clamp(st.time + ratio * span, 0, span || st.time);
        setSeekPreview({ time: st.target, delta: st.target - st.time });
        setAdjust(null);
      }
    },
    [player, duration, getCurrentTime, onVolumeSync]
  );

  const onTouchEnd = useCallback(() => {
    const st = touch.current;
    touch.current = null;
    if (!st) return;

    if (st.mode === "vertical") {
      if (typeof st.dy === "number") {
        if (st.dy < -55 && !isFullscreen && typeof onEnterFullscreen === "function") {
          onEnterFullscreen();
        } else if (st.dy > 55 && isFullscreen && typeof onExitFullscreen === "function") {
          onExitFullscreen();
        }
      }
      clearFeedback();
      return;
    }

    if (st.mode === "seek" && st.target != null) {
      try {
        player?.seekTo?.(st.target, true);
      } catch {}
      onSeekCommit?.(st.target);
      clearFeedback();
      return;
    }
    if (st.mode) {
      clearFeedback();
      return;
    }

    // Tap → double-tap skip
    const now = Date.now();
    const side = st.x < st.w / 2 ? "left" : "right";
    if (now - lastTap.current.t < 300 && lastTap.current.side === side) {
      lastTap.current = { t: 0, side: "" };
      if (side === "right") {
        if (typeof onSkipForward === "function") {
          onSkipForward();
          triggerSkipFeedback("right", "forward", getCurrentT().skipForward10Label);
        } else if (typeof getCurrentTime === "function") {
          const maxDur = duration > 0 ? duration : 1e9;
          const target = clamp(getCurrentTime() + 10, 0, maxDur);
          try { player?.seekTo?.(target, true); } catch {}
          onSeekCommit?.(target);
        }
      } else {
        if (typeof onSkipBackward === "function") {
          onSkipBackward();
          triggerSkipFeedback("left", "backward", getCurrentT().skipBackward10Label);
        } else if (typeof getCurrentTime === "function") {
          const maxDur = duration > 0 ? duration : 1e9;
          const target = clamp(getCurrentTime() - 10, 0, maxDur);
          try { player?.seekTo?.(target, true); } catch {}
          onSeekCommit?.(target);
        }
      }
      setRipple({ side, key: now });
      if (rippleTimer.current) clearTimeout(rippleTimer.current);
      rippleTimer.current = setTimeout(() => setRipple(null), 550);
    } else {
      lastTap.current = { t: now, side };
    }
  }, [
    player,
    duration,
    getCurrentTime,
    clearFeedback,
    onSeekCommit,
    onSkipForward,
    onSkipBackward,
    onEnterFullscreen,
    onExitFullscreen,
    isFullscreen,
    triggerSkipFeedback,
  ]);

  const touchHandlers = {
    onTouchStart,
    onTouchMove,
    onTouchEnd,
  };

  return {
    gestureFeedback,
    touchHandlers,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    seekPreview,
    adjust,
    ripple,
    brightness,
  };
}