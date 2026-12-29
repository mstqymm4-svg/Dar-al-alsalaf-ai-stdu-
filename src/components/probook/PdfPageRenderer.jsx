import React, { useRef, useState, useEffect, useSyncExternalStore } from "react";
import { Loader2 } from "lucide-react";
import { useT } from "@/lib/i18n";

// Shared debounced viewport-size store so mounted PDF pages never attach duplicate resize listeners
let _vpSnap = {
  w: typeof window !== "undefined" ? window.innerWidth : 800,
  h: typeof window !== "undefined" ? window.innerHeight : 900,
};
const _vpSubs = new Set();
let _vpListenerAttached = false;
function _subscribeViewport(cb) {
  if (!_vpListenerAttached && typeof window !== "undefined") {
    _vpListenerAttached = true;
    let resizeTimer = null;
    window.addEventListener("resize", () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const nw = window.innerWidth;
        const nh = window.innerHeight;
        if (nw !== _vpSnap.w || nh !== _vpSnap.h) {
          _vpSnap = { w: nw, h: nh };
          _vpSubs.forEach((fn) => fn());
        }
      }, 150);
    }, { passive: true });
  }
  _vpSubs.add(cb);
  return () => _vpSubs.delete(cb);
}
function _getViewportSnap() {
  return _vpSnap;
}

// Universal CSS filter (supported identically on iOS Safari, Android WebView, Chrome, Firefox, Edge):
// - invert(1) hue-rotate(180deg) preserves colored verses/headings (blue stays blue, red stays red, green stays green)
// - contrast(0.90) brightness(0.95) maps harsh pure black/white into comfortable midnight slate (#12151C) & warm cream text
const getCanvasFilter = (th) => {
  if (th === "amoled") return "invert(1) hue-rotate(180deg) contrast(0.96) brightness(0.92)";
  if (th === "dark") return "invert(1) hue-rotate(180deg) contrast(0.90) brightness(0.95)";
  if (th === "dusk") return "invert(1) hue-rotate(180deg) contrast(0.83) brightness(0.93)";
  if (th === "sepia") return "sepia(0.32) contrast(0.96) brightness(0.97)";
  return "none";
};

const getCanvasBg = (th) => {
  if (th === "amoled") return "bg-[#000000]";
  if (th === "dark") return "bg-[#12151C]";
  if (th === "dusk") return "bg-[#1A202B]";
  if (th === "sepia") return "bg-[#F2E7D2]";
  return "bg-white";
};

/**
 * Offscreen-buffered LTR PDF Page Renderer:
 * - Always renders into a detached offscreen canvas with forced LTR context direction & left textAlign
 *   so inherited <html dir="rtl"> never flips PDF.js fillText() glyph placement for Arabic/Urdu text
 * - Universal cross-device CSS filter (with -webkit-filter) that preserves colored Quranic verses/ink in Night Mode on all browsers & mobile WebViews
 * - Cancels in-flight PDF.js render tasks immediately on page turn or unmount
 */
function PdfPageRenderer({
  pdf: pdfProp,
  pdfDoc,
  pageNumber,
  zoom = 1,
  fitMode = "width",
  targetWidth = 0,
  targetHeight = 0,
  theme = "light",
  themeFilter = undefined,
  themeBg = undefined,
  onAspectRatio = undefined,
  onLinkNavigate = undefined,
  disableLinks = false,
  children,
}) {
  const pdf = pdfProp || pdfDoc;
  const t = useT();
  const canvasRef = useRef(null);
  const renderTaskRef = useRef(null);
  const lastRenderedKeyRef = useRef("");
  const hasRenderedRef = useRef(false);
  const lastRenderedPageIdentityRef = useRef("");
  const onAspectRatioRef = useRef(onAspectRatio);
  onAspectRatioRef.current = onAspectRatio;

  const [rendering, setRendering] = useState(true);
  const [hasRenderedOnce, setHasRenderedOnce] = useState(false);
  const [error, setError] = useState(false);
  const [pageDimensions, setPageDimensions] = useState({ width: 0, height: 0 });
  const [linkHotspots, setLinkHotspots] = useState([]);
  const winSize = useSyncExternalStore(_subscribeViewport, _getViewportSnap, _getViewportSnap);

  // Release GPU backing buffer when this page unmounts outside the virtualized window
  useEffect(() => {
    return () => {
      const c = canvasRef.current;
      if (c) {
        try {
          c.width = 0;
          c.height = 0;
        } catch {}
      }
    };
  }, []);

  const docId = pdf?.fingerprints?.[0] || pdf?.fingerprint || "pdf";
  const pageIdentity = `${docId}_${pageNumber}`;
  // Quantize targetWidth/targetHeight to 2px steps so sub-pixel scrollbar jitter never cancels a render
  const qW = Math.floor(Math.max(0, targetWidth) / 2) * 2;
  const qH = Math.floor(Math.max(0, targetHeight) / 2) * 2;
  const qWinW = Math.floor(winSize.w / 8) * 8;
  const qWinH = Math.floor(winSize.h / 8) * 8;
  const renderKey = `${docId}_${pageNumber}_${fitMode}_${qW}_${qH}_${qWinW}_${qWinH}_${Math.round(zoom * 20)}`;

  useEffect(() => {
    if (!pdf || !pageNumber) {
      setRendering(false);
      return;
    }

    const isDifferentPage = lastRenderedPageIdentityRef.current !== pageIdentity;
    if (!isDifferentPage && lastRenderedKeyRef.current === renderKey && hasRenderedRef.current) {
      setError(false);
      setRendering(false);
      return;
    }

    let cancelled = false;
    setError(false);
    setRendering(true);

    if (isDifferentPage) {
      hasRenderedRef.current = false;
      lastRenderedKeyRef.current = "";
      setHasRenderedOnce(false);
      setPageDimensions({ width: 0, height: 0 });
      setLinkHotspots([]);
      const canvas = canvasRef.current;
      if (canvas) {
        try {
          const ctx = canvas.getContext("2d");
          if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
          canvas.width = 0;
          canvas.height = 0;
        } catch {}
      }
    }

    const render = async () => {
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {}
          renderTaskRef.current = null;
        }

        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;

        const baseVp = page.getViewport({ scale: 1 });
        const ratio = baseVp.width / baseVp.height;
        if (onAspectRatioRef.current) {
          onAspectRatioRef.current(pageNumber, ratio);
        }

        const viewportWidth = winSize.w || 800;
        const viewportHeight = winSize.h || 900;
        const isMobileViewport = viewportWidth < 640;
        const defaultTargetWidth = isMobileViewport
          ? Math.max(260, viewportWidth - 12)
          : Math.min(Math.max(460, viewportWidth - 48), 820);

        let cssScale = (defaultTargetWidth / baseVp.width) * zoom;
        if (targetWidth > 0) {
          cssScale = (targetWidth / baseVp.width) * zoom;
        } else if (targetHeight > 0) {
          cssScale = (targetHeight / baseVp.height) * zoom;
        } else if (fitMode === "page") {
          const availH = Math.max(320, viewportHeight - 130);
          const availW = isMobileViewport ? viewportWidth - 12 : viewportWidth - 48;
          const fitScale = Math.min(availW / baseVp.width, availH / baseVp.height);
          cssScale = fitScale * zoom;
        }

        const cssWidth = Math.round(baseVp.width * cssScale);
        const cssHeight = Math.round(baseVp.height * cssScale);

        const isSmallScreen = viewportWidth < 768;
        const dpr = Math.min(window.devicePixelRatio || 1, isSmallScreen ? 2.0 : 2.25);
        const maxPixelDim = isSmallScreen ? 1800 : 2600;
        const rawRenderScale = cssScale * dpr;
        const maxAllowedScale = Math.min(
          maxPixelDim / baseVp.width,
          maxPixelDim / baseVp.height
        );
        const renderScale = Math.min(rawRenderScale, maxAllowedScale);

        const viewport = page.getViewport({ scale: renderScale });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        const pxWidth = Math.max(1, Math.floor(viewport.width));
        const pxHeight = Math.max(1, Math.floor(viewport.height));

        // Always render on a detached offscreen canvas with explicit LTR direction & left textAlign.
        // PDF.js places every glyph assuming LTR coordinates; rendering on an in-DOM canvas inside
        // dir="rtl" causes ctx.direction to inherit "rtl" (so textAlign:"start" flips to right-aligned),
        // tearing/shifting Arabic and Urdu letters across the page.
        const offscreen = document.createElement("canvas");
        offscreen.setAttribute("dir", "ltr");
        offscreen.width = pxWidth;
        offscreen.height = pxHeight;
        try {
          const offCtx = offscreen.getContext("2d");
          if (!offCtx) return;

          offCtx.direction = "ltr";
          offCtx.textAlign = "left";
          offCtx.fillStyle = "#ffffff";
          offCtx.fillRect(0, 0, pxWidth, pxHeight);

          const task = page.render({ canvasContext: offCtx, viewport });
          renderTaskRef.current = task;
          await task.promise;

          if (cancelled) return;

          if (canvas.width !== pxWidth || canvas.height !== pxHeight) {
            canvas.width = pxWidth;
            canvas.height = pxHeight;
          }
          canvas.style.width = `${cssWidth}px`;
          canvas.style.height = `${cssHeight}px`;
          setPageDimensions({ width: cssWidth, height: cssHeight });

          const visCtx = canvas.getContext("2d", { alpha: false });
          if (visCtx) {
            visCtx.direction = "ltr";
            visCtx.drawImage(offscreen, 0, 0);
          }

          lastRenderedKeyRef.current = renderKey;
          lastRenderedPageIdentityRef.current = pageIdentity;
          hasRenderedRef.current = true;
          setHasRenderedOnce(true);
          setError(false);
          setRendering(false);

          // Extract internal PDF link annotations (e.g. printed Table of Contents entries)
          if (onLinkNavigate && !disableLinks && typeof page.getAnnotations === "function") {
            page
              .getAnnotations({ intent: "display" })
              .then(async (anns) => {
                if (cancelled || !Array.isArray(anns) || anns.length === 0) return;
                const hotspots = [];
                for (let i = 0; i < anns.length; i++) {
                  const ann = anns[i];
                  if (!ann || ann.subtype !== "Link" || !ann.dest || !Array.isArray(ann.rect)) continue;
                  let targetPage = null;
                  try {
                    let dest = ann.dest;
                    if (typeof dest === "string") {
                      dest = await pdf.getDestination(dest);
                    }
                    if (Array.isArray(dest) && dest[0] != null) {
                      if (typeof dest[0] === "number") {
                        targetPage = dest[0] + 1;
                      } else {
                        const idx = await pdf.getPageIndex(dest[0]);
                        if (typeof idx === "number" && idx >= 0) targetPage = idx + 1;
                      }
                    }
                  } catch {}
                  if (!targetPage || targetPage < 1 || targetPage > (pdf.numPages || 999999)) continue;
                  const r = baseVp.convertToViewportRectangle(ann.rect);
                  const x1 = Math.min(r[0], r[2]);
                  const x2 = Math.max(r[0], r[2]);
                  const y1 = Math.min(r[1], r[3]);
                  const y2 = Math.max(r[1], r[3]);
                  const w = x2 - x1;
                  const h = y2 - y1;
                  if (w < 4 || h < 4) continue;
                  hotspots.push({
                    id: ann.id || `${pageNumber}_${i}`,
                    targetPage,
                    left: `${((x1 / baseVp.width) * 100).toFixed(3)}%`,
                    top: `${((y1 / baseVp.height) * 100).toFixed(3)}%`,
                    width: `${((w / baseVp.width) * 100).toFixed(3)}%`,
                    height: `${((h / baseVp.height) * 100).toFixed(3)}%`,
                  });
                }
                if (!cancelled) setLinkHotspots(hotspots);
              })
              .catch(() => {});
          }
        } finally {
          offscreen.width = 0;
          offscreen.height = 0;
        }
      } catch (e) {
        if (e?.name !== "RenderingCancelledException" && !cancelled) {
          hasRenderedRef.current = false;
          setError(true);
          setRendering(false);
        }
      }
    };

    render();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {}
        renderTaskRef.current = null;
      }
    };
  }, [pdf, pageNumber, zoom, fitMode, targetWidth, targetHeight, winSize.w, winSize.h, renderKey, pageIdentity]);

  const canvasFilter = themeFilter !== undefined ? themeFilter : getCanvasFilter(theme);
  const containerBg = getCanvasBg(theme);

  const fallbackW = Math.min(620, Math.max(260, winSize.w - 16));

  // Inject width & height into custom React overlay children (such as PageAnnotationLayer)
  const enhancedChildren = React.Children.map(children, (child) => {
    if (React.isValidElement(child) && typeof child.type !== "string") {
      return React.cloneElement(child, {
        width: child.props.width || pageDimensions.width,
        height: child.props.height || pageDimensions.height,
      });
    }
    return child;
  });

  return (
    <div
      data-pdf-page-number={pageNumber}
      style={{
        width: pageDimensions.width > 0 ? `${pageDimensions.width}px` : undefined,
        height: pageDimensions.height > 0 ? `${pageDimensions.height}px` : undefined,
        minWidth: pageDimensions.width === 0 ? `${Math.round(fallbackW * zoom)}px` : undefined,
        minHeight: pageDimensions.height === 0 ? `${Math.round(fallbackW * 1.38 * zoom)}px` : undefined,
        backgroundColor: themeBg || undefined,
      }}
      className={`relative flex items-center justify-center overflow-hidden select-none ${containerBg}`}
    >
      <canvas
        ref={canvasRef}
        dir="ltr"
        data-pdf-canvas={pageNumber}
        style={{
          filter: canvasFilter,
          WebkitFilter: canvasFilter,
          direction: "ltr",
        }}
        className={`block ${
          hasRenderedOnce ? "opacity-100" : "opacity-0"
        }`}
      />

      {/* Warm Amber Eye-Protection Tint in Night/Dusk Mode */}
      {(theme === "dark" || theme === "dusk") && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundColor:
              theme === "dark"
                ? "rgba(254, 243, 199, 0.035)"
                : "rgba(254, 243, 199, 0.025)",
          }}
        />
      )}

      {/* Internal PDF link hotspots (e.g. clickable printed Table of Contents entries) */}
      {!disableLinks && onLinkNavigate && linkHotspots.length > 0 && (
        <div className="absolute inset-0 z-[5] pointer-events-none">
          {linkHotspots.map((link) => (
            <button
              key={link.id}
              type="button"
              data-viewer-ui="true"
              onClick={(e) => {
                e.stopPropagation();
                onLinkNavigate(link.targetPage);
              }}
              aria-label={`${t.pageNo || "ص"} ${link.targetPage}`}
              title={`${t.pageNo || "ص"} ${link.targetPage}`}
              style={{
                left: link.left,
                top: link.top,
                width: link.width,
                height: link.height,
              }}
              className="pointer-events-auto absolute rounded-sm bg-transparent hover:bg-cyan-500/15 active:bg-cyan-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer transition-colors"
            />
          ))}
        </div>
      )}

      {/* Overlay layers (PageAnnotationLayer, etc.) */}
      {enhancedChildren}

      {rendering && !error && (
        <div
          className={`absolute inset-0 flex flex-col items-center justify-center gap-2 ${
            hasRenderedOnce ? "bg-black/5 backdrop-blur-[1px]" : containerBg
          } text-stone-400 pointer-events-none z-10`}
        >
          <Loader2 className="w-5 h-5 text-primary animate-spin" />
          <span className="text-xs font-mono tabular-nums">
            {t.pageNo || "ص"} {pageNumber}
          </span>
        </div>
      )}

      {error && (
        <div className={`absolute inset-0 flex items-center justify-center ${containerBg} px-4 text-center z-20`}>
          <span className="text-xs text-destructive font-medium">
            {t.renderPageFail || "فشل عرض الصفحة"} {pageNumber}
          </span>
        </div>
      )}
    </div>
  );
}

export default React.memo(PdfPageRenderer);