import React, { useEffect, useRef, useState, useMemo } from "react";
import PdfPageRenderer from "./PdfPageRenderer";
import PageAnnotationLayer from "./PageAnnotationLayer";
import { useT } from "@/lib/i18n";

const StreamPageSlot = React.memo(function StreamPageSlot({
  pageNumber,
  shouldRender,
  placeholderW,
  placeholderH,
  pageBg,
  pageFilter,
  pdfDoc,
  zoom,
  fitMode,
  theme,
  onAspectRatio,
  onLinkNavigate,
  bookId,
  isAnnotationActive,
  annotationTool,
  annotationColor,
  annotationStrokeWidth,
  annotationOpacity,
  annotationStylusOnly,
  annotationRevision,
  onAnnotationChange,
  pageNumberLabel,
  setSlotRef,
}) {
  return (
    <div
      data-page-num={pageNumber}
      ref={(el) => setSlotRef(pageNumber, el)}
      className="mx-auto flex flex-col items-center"
    >
      {shouldRender ? (
        <div className="relative inline-block shadow-lg rounded-lg overflow-hidden border border-black/5 dark:border-white/5">
          <PdfPageRenderer
            pdfDoc={pdfDoc}
            pageNumber={pageNumber}
            zoom={zoom}
            fitMode={fitMode}
            theme={theme}
            themeFilter={pageFilter}
            themeBg={pageBg}
            onAspectRatio={onAspectRatio}
            onLinkNavigate={onLinkNavigate}
            disableLinks={isAnnotationActive}
          >
            <PageAnnotationLayer
              bookId={bookId}
              pageNumber={pageNumber}
              active={isAnnotationActive}
              tool={annotationTool}
              color={annotationColor}
              size={annotationStrokeWidth}
              opacity={annotationOpacity}
              stylusOnly={annotationStylusOnly}
              theme={theme}
              revision={annotationRevision}
              onAnnotationChange={onAnnotationChange}
            />
          </PdfPageRenderer>
        </div>
      ) : (
        <div
          className="rounded-lg border border-current/10 flex items-center justify-center opacity-40"
          style={{
            width: placeholderW,
            height: placeholderH,
            backgroundColor: pageBg || "#ffffff",
          }}
        >
          <span className="text-xs font-medium tabular-nums">
            {(pageNumberLabel || "Page {page}").replace("{page}", String(pageNumber))}
          </span>
        </div>
      )}
      <div className="mt-1 text-[11px] opacity-50 font-medium tabular-nums">
        {pageNumber}
      </div>
    </div>
  );
});

/**
 * Virtualized Vertical PDF Stream
 * Renders all pages in a vertical column using IntersectionObserver so only visible
 * pages (+1 buffer above/below) render heavy canvases, and tracks currentPage on scroll.
 * Memoized so scrolling and manual annotations stay 60fps.
 */
function VerticalPageStream({
  pdfDoc,
  totalPages,
  currentPage,
  onVisiblePageChange,
  zoom = 1,
  fitMode = "width",
  theme = "light",
  themeCfg,
  isAnnotationActive = false,
  annotationTool,
  annotationColor,
  annotationStrokeWidth,
  annotationOpacity = 1,
  annotationStylusOnly = false,
  annotationRevision = 0,
  onAnnotationChange,
  onLinkNavigate,
  bookId,
  scrollTriggerPage,
}) {
  const t = useT();
  const containerRef = useRef(null);
  const pageRefs = useRef({});
  const onVisiblePageChangeRef = useRef(onVisiblePageChange);
  onVisiblePageChangeRef.current = onVisiblePageChange;
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;

  const [visibleSet, setVisibleSet] = useState(
    () => new Set([Math.max(1, currentPage - 1), currentPage, Math.min(totalPages || 1, currentPage + 1)])
  );
  const aspectRatiosRef = useRef(new Map());
  const isProgrammaticScroll = useRef(false);

  useEffect(() => {
    aspectRatiosRef.current.clear();
  }, [pdfDoc]);

  const handlePageAspectRatio = React.useCallback((pageNum, ratio) => {
    if (pageNum && Number.isFinite(ratio) && ratio > 0.2 && ratio < 4) {
      aspectRatiosRef.current.set(pageNum, ratio);
    }
  }, []);

  // Keep sliding window centered when currentPage jumps
  useEffect(() => {
    if (!totalPages) return;
    setVisibleSet((prev) => {
      const next = new Set();
      const lo = Math.max(1, currentPage - 2);
      const hi = Math.min(totalPages, currentPage + 2);
      for (let p = lo; p <= hi; p++) next.add(p);
      if (prev.size === next.size && [...next].every((p) => prev.has(p))) {
        return prev;
      }
      return next;
    });
  }, [currentPage, totalPages]);

  // Scroll to target page when triggered by toolbar/TOC/search/links/prev/next
  useEffect(() => {
    const targetPage =
      typeof scrollTriggerPage === "object"
        ? Number(scrollTriggerPage?.page || 0)
        : Number(scrollTriggerPage || 0);
    if (!targetPage || !pageRefs.current[targetPage]) return;
    const container = containerRef.current;
    const targetEl = pageRefs.current[targetPage];
    if (!targetEl || !container) return;

    const jumpDistance = Math.abs(targetPage - (currentPageRef.current || 1));
    const useInstant = jumpDistance > 3;

    const scrollToTarget = (behavior) => {
      const el = pageRefs.current[targetPage];
      if (!el || !containerRef.current) return;
      if (behavior === "auto") {
        const cRect = containerRef.current.getBoundingClientRect();
        const eRect = el.getBoundingClientRect();
        const nextTop = Math.max(0, containerRef.current.scrollTop + (eRect.top - cRect.top) - 8);
        containerRef.current.scrollTo({ top: nextTop, behavior: "auto" });
      } else {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };

    isProgrammaticScroll.current = true;
    setVisibleSet(() => {
      const next = new Set();
      const lo = Math.max(1, targetPage - 2);
      const hi = Math.min(totalPages || targetPage, targetPage + 2);
      for (let p = lo; p <= hi; p++) next.add(p);
      return next;
    });

    scrollToTarget(useInstant ? "auto" : "smooth");

    let settleTimer = null;
    let rafId = null;
    if (useInstant) {
      rafId = requestAnimationFrame(() => {
        scrollToTarget("auto");
      });
      settleTimer = setTimeout(() => {
        scrollToTarget("auto");
      }, 140);
    }

    const unlockTimer = setTimeout(() => {
      isProgrammaticScroll.current = false;
    }, useInstant ? 650 : 480);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (settleTimer) clearTimeout(settleTimer);
      clearTimeout(unlockTimer);
    };
  }, [scrollTriggerPage, totalPages]);

  // IntersectionObserver + passive rAF scroll tracking with true sliding-window eviction
  useEffect(() => {
    const root = containerRef.current;
    if (!root || !totalPages) return;

    const ratios = new Map();

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const p = Number(entry.target.getAttribute("data-page-num"));
          if (!p) return;
          ratios.set(p, entry.isIntersecting ? entry.intersectionRatio : 0);
        });

        let bestPage = null;
        let bestRatio = 0;
        const activePages = [];
        ratios.forEach((ratio, p) => {
          if (ratio > 0) activePages.push(p);
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestPage = p;
          }
        });

        if (activePages.length > 0) {
          const minActive = Math.min(...activePages);
          const maxActive = Math.max(...activePages);
          const lo = Math.max(1, minActive - 2);
          const hi = Math.min(totalPages, maxActive + 2);
          setVisibleSet((prev) => {
            const next = new Set();
            for (let p = lo; p <= hi; p++) next.add(p);
            if (prev.size === next.size && [...next].every((p) => prev.has(p))) {
              return prev;
            }
            return next;
          });
        }

        if (!isProgrammaticScroll.current && bestPage && bestRatio > 0.15) {
          onVisiblePageChangeRef.current?.(bestPage);
        }
      },
      {
        root,
        rootMargin: "450px 0px",
        threshold: [0.05, 0.2, 0.4, 0.6, 0.8],
      }
    );

    Object.values(pageRefs.current).forEach((el) => {
      if (el) observer.observe(el);
    });

    let scrollRafId = null;
    const handleScroll = () => {
      if (isProgrammaticScroll.current || !root || scrollRafId !== null) return;
      scrollRafId = requestAnimationFrame(() => {
        scrollRafId = null;
        if (isProgrammaticScroll.current || !root) return;
        const rootRect = root.getBoundingClientRect();
        const targetY = rootRect.top + rootRect.height * 0.38;
        let closestPage = null;
        let minDist = Infinity;

        ratios.forEach((ratio, p) => {
          if (ratio <= 0) return;
          const el = pageRefs.current[p];
          if (!el) return;
          const rect = el.getBoundingClientRect();
          if (rect.top <= targetY && rect.bottom >= targetY) {
            closestPage = p;
            minDist = 0;
            return;
          }
          const centerDist = Math.abs((rect.top + rect.bottom) / 2 - targetY);
          if (centerDist < minDist) {
            minDist = centerDist;
            closestPage = p;
          }
        });

        if (closestPage) {
          onVisiblePageChangeRef.current?.(closestPage);
        }
      });
    };

    root.addEventListener("scroll", handleScroll, { passive: true });

    return () => {
      observer.disconnect();
      root.removeEventListener("scroll", handleScroll);
      if (scrollRafId !== null) cancelAnimationFrame(scrollRafId);
    };
  }, [totalPages]);

  const pages = useMemo(
    () => Array.from({ length: totalPages || 0 }, (_, idx) => idx + 1),
    [totalPages]
  );

  const fallbackW =
    typeof window !== "undefined"
      ? window.innerWidth < 640
        ? Math.max(260, window.innerWidth - 12)
        : Math.min(Math.max(460, window.innerWidth - 48), 820)
      : 540;

  const setSlotRef = React.useCallback((pageNum, el) => {
    if (el) pageRefs.current[pageNum] = el;
    else delete pageRefs.current[pageNum];
  }, []);

  return (
    <div
      ref={containerRef}
      className="flex-1 w-full h-full overflow-y-auto overflow-x-auto px-2 sm:px-4 pt-3 sm:pt-4 pb-10 space-y-4 select-none overscroll-contain"
    >
      {pages.map((p) => {
        const shouldRender = visibleSet.has(p) || Math.abs(p - currentPage) <= 1;
        const knownRatio = aspectRatiosRef.current.get(p) || aspectRatiosRef.current.get(1) || 0.72;
        const placeholderW = Math.round(fallbackW * zoom);
        const placeholderH = Math.round((fallbackW / knownRatio) * zoom);

        return (
          <StreamPageSlot
            key={p}
            pageNumber={p}
            shouldRender={shouldRender}
            placeholderW={placeholderW}
            placeholderH={placeholderH}
            pageBg={themeCfg?.pageBg}
            pageFilter={themeCfg?.pageFilter}
            pdfDoc={pdfDoc}
            zoom={zoom}
            fitMode={fitMode}
            theme={theme}
            onAspectRatio={handlePageAspectRatio}
            onLinkNavigate={onLinkNavigate}
            bookId={bookId}
            isAnnotationActive={isAnnotationActive}
            annotationTool={annotationTool}
            annotationColor={annotationColor}
            annotationStrokeWidth={annotationStrokeWidth}
            annotationOpacity={annotationOpacity}
            annotationStylusOnly={annotationStylusOnly}
            annotationRevision={annotationRevision}
            onAnnotationChange={onAnnotationChange}
            pageNumberLabel={t.pageNumberLabel}
            setSlotRef={setSlotRef}
          />
        );
      })}
    </div>
  );
}

export default React.memo(VerticalPageStream);