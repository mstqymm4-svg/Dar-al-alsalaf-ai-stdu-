import { useRef, useState, useCallback } from "react";

const PULL_THRESHOLD = 70;
const MAX_PULL = 96;

/**
 * High-performance pull-to-refresh wrapper.
 * Updates DOM transform directly via refs during touchmove so the page
 * never re-renders on every touch pixel, and clears transform completely
 * when idle so position:fixed children (modals/players) remain anchored.
 */
export default function PullToRefresh({ onRefresh, children }) {
  const [refreshing, setRefreshing] = useState(false);
  const startYRef = useRef(0);
  const pullingRef = useRef(false);
  const distanceRef = useRef(0);
  const contentRef = useRef(null);
  const indicatorRef = useRef(null);

  const applyPullStyles = (dist, animate = false) => {
    const contentEl = contentRef.current;
    const indEl = indicatorRef.current;
    if (contentEl) {
      contentEl.style.transition = animate ? "transform 0.2s ease-out" : "none";
      contentEl.style.transform = dist > 0 ? `translate3d(0, ${dist}px, 0)` : "";
    }
    if (indEl) {
      indEl.style.transition = animate ? "height 0.2s ease-out, opacity 0.2s ease-out" : "none";
      indEl.style.height = `${dist}px`;
      indEl.style.opacity = dist > 6 ? "1" : "0";
    }
  };

  const onTouchStart = useCallback(
    (e) => {
      if (window.scrollY > 2 || refreshing || e.touches.length !== 1) return;
      startYRef.current = e.touches[0].clientY;
      pullingRef.current = true;
      distanceRef.current = 0;
    },
    [refreshing]
  );

  const onTouchMove = useCallback(
    (e) => {
      if (!pullingRef.current || refreshing || e.touches.length !== 1) return;
      if (window.scrollY > 2) {
        pullingRef.current = false;
        if (distanceRef.current > 0) {
          distanceRef.current = 0;
          applyPullStyles(0, true);
        }
        return;
      }
      const diff = e.touches[0].clientY - startYRef.current;
      if (diff <= 28) {
        if (distanceRef.current > 0) {
          distanceRef.current = 0;
          applyPullStyles(0, false);
        }
        return;
      }
      const resisted = Math.min((diff - 28) * 0.4, MAX_PULL);
      distanceRef.current = resisted;
      applyPullStyles(resisted, false);
    },
    [refreshing]
  );

  const onTouchEnd = useCallback(async () => {
    if (!pullingRef.current) return;
    pullingRef.current = false;
    const finalDist = distanceRef.current;
    distanceRef.current = 0;
    applyPullStyles(0, true);

    if (finalDist >= PULL_THRESHOLD) {
      setRefreshing(true);
      try {
        await onRefresh?.();
      } catch {
        // ignore refresh errors
      } finally {
        setRefreshing(false);
      }
    }
  }, [onRefresh]);

  return (
    <div onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}>
      <div
        ref={indicatorRef}
        className="flex items-center justify-center overflow-hidden pointer-events-none"
        style={{ height: refreshing ? PULL_THRESHOLD : 0, opacity: refreshing ? 1 : 0 }}
      >
        <div
          className={`w-6 h-6 border-2 border-primary/30 border-t-primary rounded-full ${
            refreshing ? "animate-spin" : ""
          }`}
        />
      </div>
      <div ref={contentRef}>{children}</div>
    </div>
  );
}