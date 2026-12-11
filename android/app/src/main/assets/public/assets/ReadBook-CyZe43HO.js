import { j as jsxRuntimeExports } from "./vendor-motion-Twd3POF1.js";
import { R as React, a as reactExports, ak as LoaderCircle, O as ArrowRight, f as BookMarked, D as Search, al as BookmarkCheck, am as Bookmark, an as Sun, ao as MousePointer, ap as PenTool, aq as Highlighter, ar as Type, as as Eraser, w as Sparkles, at as Undo2, au as Redo2, u as Trash2, X, E as Eye, av as ChevronRight, x as ChevronLeft, aw as ScrollText, ai as FileText, ax as ZoomOut, ay as ZoomIn, _ as Volume2, az as Minimize2, aA as Maximize2, s as EyeOff, B as BookOpen, z as List, aB as Grid3x3, aC as BookmarkPlus, aD as Moon, aE as MoveHorizontal, aF as CircleAlert, a1 as Clock, N as RefreshCw, af as SkipForward, W as Pause, i as Play, ah as Square, ag as SkipBack, ad as SlidersHorizontal, j as ChevronDown, k as ChevronUp, J as RotateCcw, ae as ShieldCheck } from "./vendor-icons-DzZG1Lhe.js";
import { b as useT, m as intelligentAudioEngine, n as getHighlightColorConfig, o as loadReaderSettings, s as saveReaderSettings, P as PLAYBACK_SPEEDS, p as loadReadingPosition, q as computeFileFingerprint, r as extractAndProcessPdfPage, v as saveReadingPosition, a as useParams, w as useSearchParams, u as useNavigate, L as Link, g as getBook } from "./index-CeqlJ7fh.js";
import { loadPdfDocument, extractRealPdfOutline, extractPageText } from "./pdfLoader-BhR6WryN.js";
import { P as PageAnnotationLayer, l as loadPageAnnotations, c as canRedoPageAnnotation, u as undoPageAnnotation, r as redoPageAnnotation, a as clearPageAnnotations } from "./PageAnnotationLayer-YMGO7o7Q.js";
import { P as PageLogoLoader } from "./PageLogoLoader-C5Bfhtrj.js";
import "./vendor-firebase-eDa9uAq2.js";
import "./vendor-pdf-O0qT2I8z.js";
const getCanvasFilter = (th) => {
  if (th === "dark") return "invert(1) hue-rotate(180deg) contrast(0.90) brightness(0.95)";
  if (th === "dusk") return "invert(1) hue-rotate(180deg) contrast(0.83) brightness(0.93)";
  if (th === "sepia") return "sepia(0.32) contrast(0.96) brightness(0.97)";
  return "none";
};
const getCanvasBg = (th) => {
  if (th === "dark") return "bg-[#12151C]";
  if (th === "dusk") return "bg-[#1A202B]";
  if (th === "sepia") return "bg-[#F2E7D2]";
  return "bg-white";
};
function PdfPageRenderer({
  pdf: pdfProp,
  pdfDoc,
  pageNumber,
  zoom = 1,
  fitMode = "width",
  targetWidth = 0,
  targetHeight = 0,
  theme = "light",
  themeFilter = void 0,
  themeBg = void 0,
  onAspectRatio = void 0,
  children
}) {
  const pdf = pdfProp || pdfDoc;
  const t = useT();
  const canvasRef = reactExports.useRef(null);
  const renderTaskRef = reactExports.useRef(null);
  const lastRenderedKeyRef = reactExports.useRef("");
  const hasRenderedRef = reactExports.useRef(false);
  const onAspectRatioRef = reactExports.useRef(onAspectRatio);
  onAspectRatioRef.current = onAspectRatio;
  const [rendering, setRendering] = reactExports.useState(true);
  const [hasRenderedOnce, setHasRenderedOnce] = reactExports.useState(false);
  const [error, setError] = reactExports.useState(false);
  const [pageDimensions, setPageDimensions] = reactExports.useState({ width: 0, height: 0 });
  const [winSize, setWinSize] = reactExports.useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 800,
    h: typeof window !== "undefined" ? window.innerHeight : 900
  }));
  reactExports.useEffect(() => {
    if (typeof window === "undefined") return;
    let resizeTimer = null;
    const onResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        setWinSize({ w: window.innerWidth, h: window.innerHeight });
      }, 150);
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      if (resizeTimer) clearTimeout(resizeTimer);
    };
  }, []);
  const docId = pdf?.fingerprints?.[0] || pdf?.fingerprint || "pdf";
  const qW = Math.floor(Math.max(0, targetWidth) / 2) * 2;
  const qH = Math.floor(Math.max(0, targetHeight) / 2) * 2;
  const qWinW = Math.floor(winSize.w / 8) * 8;
  const qWinH = Math.floor(winSize.h / 8) * 8;
  const renderKey = `${docId}_${pageNumber}_${fitMode}_${qW}_${qH}_${qWinW}_${qWinH}_${Math.round(zoom * 20)}`;
  reactExports.useEffect(() => {
    if (!pdf || !pageNumber) return;
    if (lastRenderedKeyRef.current === renderKey && hasRenderedRef.current) {
      setRendering(false);
      return;
    }
    let cancelled = false;
    setError(false);
    const render = async () => {
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
          }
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
        const defaultTargetWidth = isMobileViewport ? Math.max(260, viewportWidth - 12) : Math.min(Math.max(460, viewportWidth - 48), 820);
        let cssScale = defaultTargetWidth / baseVp.width * zoom;
        if (targetWidth > 0) {
          cssScale = targetWidth / baseVp.width * zoom;
        } else if (targetHeight > 0) {
          cssScale = targetHeight / baseVp.height * zoom;
        } else if (fitMode === "page") {
          const availH = Math.max(320, viewportHeight - 130);
          const availW = isMobileViewport ? viewportWidth - 12 : viewportWidth - 48;
          const fitScale = Math.min(availW / baseVp.width, availH / baseVp.height);
          cssScale = fitScale * zoom;
        }
        const cssWidth = Math.round(baseVp.width * cssScale);
        const cssHeight = Math.round(baseVp.height * cssScale);
        const isSmallScreen = viewportWidth < 768;
        const dpr = Math.min(window.devicePixelRatio || 1, isSmallScreen ? 2 : 2.25);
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
        const offscreen = document.createElement("canvas");
        offscreen.width = pxWidth;
        offscreen.height = pxHeight;
        const offCtx = offscreen.getContext("2d", { alpha: false });
        if (!offCtx) return;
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
          visCtx.drawImage(offscreen, 0, 0);
        }
        lastRenderedKeyRef.current = renderKey;
        hasRenderedRef.current = true;
        setHasRenderedOnce(true);
        setRendering(false);
      } catch (e) {
        if (e?.name !== "RenderingCancelledException" && !cancelled) {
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
        } catch {
        }
        renderTaskRef.current = null;
      }
    };
  }, [pdf, pageNumber, zoom, fitMode, targetWidth, targetHeight, winSize.w, winSize.h, renderKey]);
  const canvasFilter = themeFilter !== void 0 ? themeFilter : getCanvasFilter(theme);
  const containerBg = getCanvasBg(theme);
  const fallbackW = Math.min(620, Math.max(260, winSize.w - 16));
  const enhancedChildren = React.Children.map(children, (child) => {
    if (React.isValidElement(child) && typeof child.type !== "string") {
      return React.cloneElement(child, {
        width: child.props.width || pageDimensions.width,
        height: child.props.height || pageDimensions.height
      });
    }
    return child;
  });
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "div",
    {
      "data-pdf-page-number": pageNumber,
      style: {
        width: pageDimensions.width > 0 ? `${pageDimensions.width}px` : void 0,
        height: pageDimensions.height > 0 ? `${pageDimensions.height}px` : void 0,
        minWidth: pageDimensions.width === 0 ? `${Math.round(fallbackW * zoom)}px` : void 0,
        minHeight: pageDimensions.height === 0 ? `${Math.round(fallbackW * 1.38 * zoom)}px` : void 0,
        backgroundColor: themeBg || void 0
      },
      className: `relative flex items-center justify-center overflow-hidden select-none ${containerBg}`,
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          "canvas",
          {
            ref: canvasRef,
            "data-pdf-canvas": pageNumber,
            style: {
              filter: canvasFilter,
              WebkitFilter: canvasFilter
            },
            className: `block ${containerBg} ${hasRenderedOnce ? "opacity-100" : "opacity-0"}`
          }
        ),
        (theme === "dark" || theme === "dusk") && /* @__PURE__ */ jsxRuntimeExports.jsx(
          "div",
          {
            className: "pointer-events-none absolute inset-0",
            style: {
              backgroundColor: theme === "dark" ? "rgba(254, 243, 199, 0.035)" : "rgba(254, 243, 199, 0.025)"
            }
          }
        ),
        enhancedChildren,
        rendering && !hasRenderedOnce && !error && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: `absolute inset-0 flex flex-col items-center justify-center gap-2 ${containerBg} text-stone-400`, children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "w-5 h-5 text-primary animate-spin" }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "text-xs font-mono tabular-nums", children: [
            t.pageNo || "ص",
            " ",
            pageNumber
          ] })
        ] }),
        error && !hasRenderedOnce && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: `absolute inset-0 flex items-center justify-center ${containerBg} px-4 text-center`, children: /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "text-xs text-destructive font-medium", children: [
          t.renderPageFail || "فشل عرض الصفحة",
          " ",
          pageNumber
        ] }) })
      ]
    }
  );
}
const PdfPageRenderer$1 = React.memo(PdfPageRenderer);
function readHighlightState(snap, pageNumber, isAudioOpen) {
  const isAudioRunning = snap.playerState === "playing" || snap.playerState === "paused" || snap.playerState === "loading";
  const isThisPage = Boolean(isAudioOpen) && isAudioRunning && Number(snap.pageNumber) === Number(pageNumber);
  return {
    isActive: isThisPage,
    sentenceIndex: isThisPage ? Number(snap.sentenceIndex ?? -1) : -1,
    wordIndex: isThisPage ? Number(snap.wordIndex ?? -1) : -1
  };
}
function SmartWordHighlightLayer({
  pageData,
  pageNumber,
  isAudioOpen = false,
  wordHighlightEnabled = true,
  sentenceHighlightEnabled = true,
  highlightColorId = "cyan",
  isAnnotationActive = false,
  onSelectSentenceOrWord
}) {
  const t = useT();
  const resolvedPageNum = Number(pageNumber || pageData?.pageNumber || 0);
  const [hlState, setHlState] = reactExports.useState(
    () => readHighlightState(
      intelligentAudioEngine.getSnapshot(),
      resolvedPageNum,
      isAudioOpen
    )
  );
  reactExports.useEffect(() => {
    const sync = (snap) => {
      const next = readHighlightState(snap, resolvedPageNum, isAudioOpen);
      setHlState(
        (prev) => prev.isActive === next.isActive && prev.sentenceIndex === next.sentenceIndex && prev.wordIndex === next.wordIndex ? prev : next
      );
    };
    sync(intelligentAudioEngine.getSnapshot());
    if (!isAudioOpen) return void 0;
    return intelligentAudioEngine.subscribe(sync);
  }, [resolvedPageNum, isAudioOpen]);
  const colorCfg = reactExports.useMemo(
    () => getHighlightColorConfig(highlightColorId),
    [highlightColorId]
  );
  if (!pageData || !Array.isArray(pageData.sentences) || pageData.sentences.length === 0) {
    return null;
  }
  const {
    isActive: isPlayingOrPaused,
    sentenceIndex: activeSentenceIndex,
    wordIndex: activeWordIndex
  } = hlState;
  return /* @__PURE__ */ jsxRuntimeExports.jsx(
    "div",
    {
      className: "absolute inset-0 overflow-hidden select-none",
      style: {
        pointerEvents: isAnnotationActive ? "none" : "auto",
        zIndex: 12
      },
      children: pageData.sentences.map((sent, sIdx) => {
        const isCurrentSentence = isPlayingOrPaused && sIdx === activeSentenceIndex;
        const hasLineBoxes = Array.isArray(sent.lineBoxes) && sent.lineBoxes.length > 0;
        const fallbackBox = Array.isArray(sent.box2d) && sent.box2d.length >= 4 ? sent.box2d : null;
        const lineRects = hasLineBoxes ? sent.lineBoxes : fallbackBox ? [
          {
            topPct: Math.max(0, Math.min(98, fallbackBox[0] / 10)),
            leftPct: Math.max(0, Math.min(98, fallbackBox[1] / 10)),
            widthPct: Math.max(
              2,
              Math.min(98, (fallbackBox[3] - fallbackBox[1]) / 10)
            ),
            heightPct: Math.max(
              1.8,
              Math.min(45, (fallbackBox[2] - fallbackBox[0]) / 10)
            )
          }
        ] : [];
        return /* @__PURE__ */ jsxRuntimeExports.jsxs(React.Fragment, { children: [
          lineRects.map((rect, lIdx) => /* @__PURE__ */ jsxRuntimeExports.jsx(
            "div",
            {
              onClick: (e) => {
                if (isAnnotationActive) return;
                e.stopPropagation();
                onSelectSentenceOrWord?.(sIdx, 0, resolvedPageNum, pageData);
              },
              title: t.readerTapToReadSentence || "اضغط لبدء القراءة الصوتية من هذه الجملة",
              className: "absolute transition-colors duration-100 rounded-md cursor-pointer group",
              style: {
                top: `${rect.topPct}%`,
                left: `${rect.leftPct}%`,
                width: `${rect.widthPct}%`,
                height: `${rect.heightPct}%`,
                backgroundColor: isCurrentSentence && sentenceHighlightEnabled ? colorCfg.sentenceBg : "transparent",
                border: isCurrentSentence && sentenceHighlightEnabled ? `1.5px solid ${colorCfg.wordBorder}` : "1px solid transparent",
                boxShadow: isCurrentSentence && sentenceHighlightEnabled ? `0 0 8px ${colorCfg.sentenceBg}` : "none",
                zIndex: 12
              },
              children: !isCurrentSentence && !isAnnotationActive && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-full h-full opacity-0 group-hover:opacity-100 transition-opacity rounded-md border border-dashed border-[#0891B2]/45 bg-[#A5F3FC]/10" })
            },
            `sent-line-${sIdx}-${lIdx}`
          )),
          Array.isArray(sent.words) && sent.words.map((wObj, wIdx) => {
            if (!wObj?.rect) return null;
            const resolvedWordIdx = typeof wObj.wordIndex === "number" ? wObj.wordIndex : wIdx;
            const isCurrentWord = isCurrentSentence && wordHighlightEnabled && resolvedWordIdx === activeWordIndex;
            const isUncertainWord = Boolean(wObj.isUncertain);
            return /* @__PURE__ */ jsxRuntimeExports.jsx(
              "div",
              {
                "data-word-id": wObj.wordId || `w_p${resolvedPageNum}_s${sIdx}_w${resolvedWordIdx}`,
                "data-word-index": resolvedWordIdx,
                "data-uncertain": isUncertainWord ? "true" : "false",
                onClick: (e) => {
                  if (isAnnotationActive) return;
                  e.stopPropagation();
                  onSelectSentenceOrWord?.(
                    sIdx,
                    resolvedWordIdx,
                    resolvedPageNum,
                    pageData
                  );
                },
                title: isUncertainWord ? `${t.readerUncertainWordTip || "كلمة غير مؤكدة في الاستخراج — لم يتم تخمينها"}${wObj.word ? ` (${wObj.word})` : ""}` : wObj.word ? (t.readerReadFromWord || "اقرأ من: {word}").replace(
                  "{word}",
                  wObj.word
                ) : t.readerTapToReadWord || "اضغط للقراءة من هذه الكلمة",
                className: `absolute rounded-[4px] cursor-pointer ${!isCurrentWord && !isAnnotationActive ? "hover:bg-[#0891B2]/25 hover:ring-1 hover:ring-[#0891B2]" : ""}`,
                style: {
                  top: `${wObj.rect.topPct}%`,
                  left: `${wObj.rect.leftPct}%`,
                  width: `${wObj.rect.widthPct}%`,
                  height: `${wObj.rect.heightPct}%`,
                  backgroundColor: isCurrentWord ? colorCfg.wordBg : isUncertainWord ? "rgba(245, 158, 11, 0.12)" : void 0,
                  borderBottom: isCurrentWord ? `3px solid ${colorCfg.wordBorder}` : isUncertainWord ? "2px dashed rgba(245, 158, 11, 0.75)" : void 0,
                  boxShadow: isCurrentWord ? `0 2px 6px ${colorCfg.wordBg}` : void 0,
                  transform: isCurrentWord ? "scale(1.04)" : void 0,
                  zIndex: isCurrentWord ? 18 : 15
                }
              },
              wObj.wordId || `word-box-${sIdx}-${wIdx}`
            );
          })
        ] }, `sent-box-${sIdx}`);
      })
    }
  );
}
const SmartWordHighlightLayer$1 = React.memo(SmartWordHighlightLayer);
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
  annotationRevision = 0,
  onAnnotationChange,
  bookId,
  scrollTriggerPage,
  // Intelligent Reader Word/Sentence Highlight props (no high-frequency wordIndex/sentenceIndex!)
  activePageData = null,
  pageDataMap = {},
  isAudioOpen = false,
  wordHighlightEnabled = true,
  sentenceHighlightEnabled = true,
  highlightColorId = "cyan",
  onSelectSentenceOrWord
}) {
  const t = useT();
  const containerRef = reactExports.useRef(null);
  const pageRefs = reactExports.useRef({});
  const onVisiblePageChangeRef = reactExports.useRef(onVisiblePageChange);
  onVisiblePageChangeRef.current = onVisiblePageChange;
  const [visibleSet, setVisibleSet] = reactExports.useState(
    () => /* @__PURE__ */ new Set([1, 2, currentPage])
  );
  const isProgrammaticScroll = reactExports.useRef(false);
  reactExports.useEffect(() => {
    const targetPage = typeof scrollTriggerPage === "object" ? Number(scrollTriggerPage?.page || 0) : Number(scrollTriggerPage || 0);
    if (!targetPage || !pageRefs.current[targetPage]) return;
    const targetEl = pageRefs.current[targetPage];
    if (targetEl && containerRef.current) {
      isProgrammaticScroll.current = true;
      targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
      setVisibleSet((prev) => {
        if (prev.has(targetPage) && (targetPage <= 1 || prev.has(targetPage - 1)) && (targetPage >= totalPages || prev.has(targetPage + 1))) {
          return prev;
        }
        const next = new Set(prev);
        next.add(targetPage);
        if (targetPage > 1) next.add(targetPage - 1);
        if (targetPage < totalPages) next.add(targetPage + 1);
        return next;
      });
      const timer = setTimeout(() => {
        isProgrammaticScroll.current = false;
      }, 420);
      return () => clearTimeout(timer);
    }
  }, [scrollTriggerPage, totalPages]);
  reactExports.useEffect(() => {
    const root = containerRef.current;
    if (!root || !totalPages) return;
    const ratios = /* @__PURE__ */ new Map();
    const observer = new IntersectionObserver(
      (entries) => {
        let changed = false;
        setVisibleSet((prev) => {
          const next = new Set(prev);
          entries.forEach((entry) => {
            const p = Number(entry.target.getAttribute("data-page-num"));
            if (!p) return;
            ratios.set(p, entry.isIntersecting ? entry.intersectionRatio : 0);
            if (entry.isIntersecting) {
              if (!next.has(p)) {
                next.add(p);
                changed = true;
              }
              if (p > 1 && !next.has(p - 1)) {
                next.add(p - 1);
                changed = true;
              }
              if (p < totalPages && !next.has(p + 1)) {
                next.add(p + 1);
                changed = true;
              }
            }
          });
          return changed ? next : prev;
        });
        if (!isProgrammaticScroll.current) {
          let bestPage = null;
          let bestRatio = 0;
          ratios.forEach((ratio, p) => {
            if (ratio > bestRatio) {
              bestRatio = ratio;
              bestPage = p;
            }
          });
          if (bestPage && bestRatio > 0.15) {
            onVisiblePageChangeRef.current?.(bestPage);
          }
        }
      },
      {
        root,
        rootMargin: "450px 0px",
        threshold: [0.05, 0.2, 0.4, 0.6, 0.8]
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
  const pages = reactExports.useMemo(
    () => Array.from({ length: totalPages || 0 }, (_, idx) => idx + 1),
    [totalPages]
  );
  const fallbackW = typeof window !== "undefined" ? Math.min(620, Math.max(280, window.innerWidth - 16)) : 540;
  return /* @__PURE__ */ jsxRuntimeExports.jsx(
    "div",
    {
      ref: containerRef,
      className: "flex-1 w-full h-full overflow-y-auto overflow-x-auto px-2 sm:px-4 pt-3 sm:pt-4 pb-10 space-y-4 select-none overscroll-contain",
      children: pages.map((p) => {
        const shouldRender = visibleSet.has(p) || Math.abs(p - currentPage) <= 1;
        const pageDataForThisPage = (activePageData && Number(activePageData.pageNumber) === p ? activePageData : null) || pageDataMap?.[p] || null;
        return /* @__PURE__ */ jsxRuntimeExports.jsxs(
          "div",
          {
            "data-page-num": p,
            ref: (el) => {
              pageRefs.current[p] = el;
            },
            className: "mx-auto flex flex-col items-center",
            children: [
              shouldRender ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "relative inline-block shadow-lg rounded-lg overflow-hidden border border-black/5 dark:border-white/5", children: /* @__PURE__ */ jsxRuntimeExports.jsxs(
                PdfPageRenderer$1,
                {
                  pdfDoc,
                  pageNumber: p,
                  zoom,
                  fitMode,
                  theme,
                  themeFilter: themeCfg?.pageFilter,
                  themeBg: themeCfg?.pageBg,
                  children: [
                    pageDataForThisPage && /* @__PURE__ */ jsxRuntimeExports.jsx(
                      SmartWordHighlightLayer$1,
                      {
                        pageData: pageDataForThisPage,
                        pageNumber: p,
                        isAudioOpen,
                        wordHighlightEnabled,
                        sentenceHighlightEnabled,
                        highlightColorId,
                        isAnnotationActive,
                        onSelectSentenceOrWord
                      }
                    ),
                    /* @__PURE__ */ jsxRuntimeExports.jsx(
                      PageAnnotationLayer,
                      {
                        bookId,
                        pageNumber: p,
                        active: isAnnotationActive,
                        tool: annotationTool,
                        color: annotationColor,
                        size: annotationStrokeWidth,
                        theme,
                        revision: annotationRevision,
                        onAnnotationChange
                      }
                    )
                  ]
                }
              ) }) : /* @__PURE__ */ jsxRuntimeExports.jsx(
                "div",
                {
                  className: "rounded-lg border border-current/10 flex items-center justify-center opacity-40",
                  style: {
                    width: Math.round(fallbackW * zoom),
                    height: Math.round(fallbackW * 1.38 * zoom),
                    backgroundColor: themeCfg?.pageBg || "#ffffff"
                  },
                  children: /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-xs font-medium tabular-nums", children: (t.pageNumberLabel || "Page {page}").replace("{page}", String(p)) })
                }
              ),
              /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mt-1 text-[11px] opacity-50 font-medium tabular-nums", children: p })
            ]
          },
          p
        );
      })
    }
  );
}
const VerticalPageStream$1 = React.memo(VerticalPageStream);
const PEN_COLORS = [
  { id: "red", value: "#EF4444", key: "colorRed", fallback: "أحمر" },
  { id: "amber", value: "#F59E0B", key: "colorAmber", fallback: "ذهبي" },
  { id: "emerald", value: "#10B981", key: "colorEmerald", fallback: "أخضر" },
  { id: "blue", value: "#3B82F6", key: "colorBlue", fallback: "أزرق" },
  { id: "purple", value: "#8B5CF6", key: "colorPurple", fallback: "بنفسجي" },
  { id: "pink", value: "#EC4899", key: "colorPink", fallback: "وردي" },
  { id: "cyan", value: "#06B6D4", key: "colorCyan", fallback: "سماوي" },
  { id: "ink", value: "#1E293B", key: "colorInk", fallback: "حبر داكن" }
];
const PEN_STROKE_WIDTHS = [
  { width: 2, key: "sizeFine", fallback: "رفيع", dot: 5 },
  { width: 4, key: "sizeMedium", fallback: "متوسط", dot: 8 },
  { width: 7, key: "sizeBold", fallback: "عريض", dot: 11 },
  { width: 12, key: "sizeXBold", fallback: "سميك جداً", dot: 14 }
];
const TopHeaderBarInner = function TopHeaderBar2({
  title,
  themeCfg,
  currentPage,
  totalPages,
  isBookmarked,
  activePanel,
  onBack,
  onTogglePanel,
  onToggleBookmark
}) {
  const t = useT() || {};
  const progressPct = totalPages > 0 ? Math.min(100, Math.round(currentPage / totalPages * 100)) : 0;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "header",
    {
      className: "shrink-0 z-30 border-b select-none",
      style: {
        backgroundColor: themeCfg?.toolbar || "#FFFFFF",
        borderColor: themeCfg?.border || "#E2E8F0",
        color: themeCfg?.text || "#0F172A"
      },
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "max-w-7xl mx-auto px-2 sm:px-4 h-12 flex items-center justify-between gap-2", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: onBack,
                className: "inline-flex items-center gap-1 h-8 px-2.5 rounded-xl border border-current/15 hover:bg-current/5 text-xs font-bold transition-colors active:scale-95 shrink-0 cursor-pointer",
                title: t.backToLib || "رجوع",
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(ArrowRight, { className: "w-4 h-4" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "hidden sm:inline", children: t.backBtn || "رجوع" })
                ]
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: () => onTogglePanel?.("toc"),
                className: `inline-flex items-center gap-1 h-8 px-2.5 rounded-xl border text-xs font-bold transition-colors shrink-0 cursor-pointer ${activePanel === "toc" ? "bg-emerald-600 text-white border-emerald-600" : "bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-700 dark:text-emerald-400 border-emerald-600/20"}`,
                title: t.idxTitle || "الفهرس",
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(BookMarked, { className: "w-3.5 h-3.5" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "hidden md:inline", children: t.idxTitle || "الفهرس" })
                ]
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsx("h1", { className: "text-xs sm:text-sm font-bold truncate leading-tight", children: title })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1 shrink-0", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                onClick: () => onTogglePanel?.("search"),
                className: `w-8 h-8 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${activePanel === "search" ? "bg-emerald-600 text-white" : "hover:bg-current/10"}`,
                title: t.tbSearch || "بحث في الكتاب",
                children: /* @__PURE__ */ jsxRuntimeExports.jsx(Search, { className: "w-4 h-4" })
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                onClick: onToggleBookmark,
                className: `w-8 h-8 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${isBookmarked ? "bg-amber-500/20 text-amber-500 border border-amber-500/30" : "hover:bg-current/10"}`,
                title: t.tbBookmark || "علامة مرجعية",
                children: isBookmarked ? /* @__PURE__ */ jsxRuntimeExports.jsx(BookmarkCheck, { className: "w-4 h-4 fill-amber-500 text-amber-500" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Bookmark, { className: "w-4 h-4" })
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                onClick: () => onTogglePanel?.("settings"),
                className: `w-8 h-8 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${activePanel === "settings" ? "bg-emerald-600 text-white" : "hover:bg-current/10 text-amber-500"}`,
                title: t.tbTheme || "المظهر وراحة العين",
                children: /* @__PURE__ */ jsxRuntimeExports.jsx(Sun, { className: "w-4 h-4" })
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "h-[2px] w-full bg-current/10 overflow-hidden", children: /* @__PURE__ */ jsxRuntimeExports.jsx(
          "div",
          {
            className: "h-full bg-emerald-600 transition-[width] duration-200",
            style: { width: `${progressPct}%` }
          }
        ) })
      ]
    }
  );
};
const TopHeaderBar = React.memo(TopHeaderBarInner);
const AnnotationDockInner = function AnnotationDock2({
  isOpen = true,
  activeTool,
  onSelectTool,
  activeColor,
  onSelectColor,
  strokeWidth = 4,
  onChangeStrokeWidth,
  onUndo,
  onRedo,
  canRedo = false,
  hasAnnotations = false,
  onClearPage,
  onClose
}) {
  const t = useT() || {};
  if (!isOpen) return null;
  const tools = [
    {
      id: "pan",
      icon: MousePointer,
      label: t.penPan || "تحريك",
      tip: t.penPanTip || "تحريك وتصفح الصفحات"
    },
    {
      id: "pen",
      icon: PenTool,
      label: t.penDraw || "قلم",
      tip: t.penDrawTip || "قلم كتابة حر"
    },
    {
      id: "highlighter",
      icon: Highlighter,
      label: t.penHighlight || "تظليل",
      tip: t.penHighlightTip || "قلم تظليل شفاف"
    },
    {
      id: "text",
      icon: Type,
      label: t.penText || "ملاحظة",
      tip: t.penTextTip || "إضافة ملاحظة نصية على الصفحة"
    },
    {
      id: "eraser",
      icon: Eraser,
      label: t.penEraser || "ممحاة",
      tip: t.penEraserTip || "ممحاة (مرّر فوق الرسم لمسحه)"
    },
    {
      id: "laser",
      icon: Sparkles,
      label: t.penLaser || "ليزر",
      tip: t.penLaserTip || "مؤشر ليزر يختفي تلقائياً"
    }
  ];
  const showColors = activeTool !== "pan" && activeTool !== "eraser";
  const showWidths = activeTool !== "pan" && activeTool !== "text";
  return /* @__PURE__ */ jsxRuntimeExports.jsx(
    "div",
    {
      dir: "rtl",
      className: "w-full shrink-0 z-30 border-t border-slate-700/80 bg-[#0F172A] text-white select-none",
      children: /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "max-w-6xl mx-auto px-2 sm:px-4 py-1.5 flex items-center justify-start sm:justify-center gap-2 overflow-x-auto no-scrollbar", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex items-center gap-0.5 bg-white/5 p-0.5 rounded-xl border border-white/10 shrink-0", children: tools.map((tool) => {
          const Icon = tool.icon;
          const active = activeTool === tool.id;
          return /* @__PURE__ */ jsxRuntimeExports.jsxs(
            "button",
            {
              type: "button",
              onClick: () => onSelectTool?.(tool.id),
              title: tool.tip,
              className: `inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer shrink-0 ${active ? "bg-emerald-600 text-white shadow-xs" : "hover:bg-white/10 text-slate-200"}`,
              children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(Icon, { className: "w-3.5 h-3.5 shrink-0" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "hidden md:inline", children: tool.label })
              ]
            },
            tool.id
          );
        }) }),
        showColors && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex items-center gap-1.5 px-2 h-8 bg-white/5 rounded-xl border border-white/10 shrink-0", children: PEN_COLORS.map((c) => {
          const selected = String(activeColor || "").toLowerCase() === c.value.toLowerCase();
          return /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              onClick: () => onSelectColor?.(c.value),
              title: t[c.key] || c.fallback,
              className: `w-4 h-4 sm:w-5 sm:h-5 rounded-full transition-transform cursor-pointer shrink-0 ${selected ? "scale-120 ring-2 ring-white ring-offset-1 ring-offset-slate-900" : "opacity-80 hover:opacity-100 hover:scale-110"}`,
              style: { backgroundColor: c.value }
            },
            c.id
          );
        }) }),
        showWidths && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex items-center gap-0.5 bg-white/5 p-0.5 rounded-xl border border-white/10 shrink-0", children: PEN_STROKE_WIDTHS.map((sw) => {
          const selected = Number(strokeWidth) === sw.width;
          return /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              onClick: () => onChangeStrokeWidth?.(sw.width),
              title: t[sw.key] || sw.fallback,
              className: `w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer shrink-0 ${selected ? "bg-emerald-500/25 ring-1 ring-emerald-400" : "hover:bg-white/10"}`,
              children: /* @__PURE__ */ jsxRuntimeExports.jsx(
                "span",
                {
                  className: "rounded-full",
                  style: {
                    width: `${sw.dot}px`,
                    height: `${sw.dot}px`,
                    backgroundColor: activeTool === "eraser" ? "#FB7185" : activeColor || "#10B981"
                  }
                }
              )
            },
            sw.width
          );
        }) }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1 border-r border-white/15 pr-2 shrink-0", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              onClick: onUndo,
              disabled: !hasAnnotations,
              title: t.penUndo || "تراجع",
              className: "w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer",
              children: /* @__PURE__ */ jsxRuntimeExports.jsx(Undo2, { className: "w-3.5 h-3.5" })
            }
          ),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              onClick: onRedo,
              disabled: !canRedo,
              title: t.penRedo || "إعادة",
              className: "w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer",
              children: /* @__PURE__ */ jsxRuntimeExports.jsx(Redo2, { className: "w-3.5 h-3.5" })
            }
          ),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              onClick: onClearPage,
              disabled: !hasAnnotations,
              title: t.penClearPage || "مسح رسومات هذه الصفحة",
              className: "w-7 h-7 rounded-lg hover:bg-rose-500/20 text-rose-400 flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer",
              children: /* @__PURE__ */ jsxRuntimeExports.jsx(Trash2, { className: "w-3.5 h-3.5" })
            }
          ),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              onClick: onClose,
              title: t.penClose || "إغلاق شريط القلم",
              className: "w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 transition-colors cursor-pointer",
              children: /* @__PURE__ */ jsxRuntimeExports.jsx(X, { className: "w-3.5 h-3.5" })
            }
          )
        ] })
      ] })
    }
  );
};
const AnnotationDock = React.memo(AnnotationDockInner);
const BottomControlBarInner = function BottomControlBar2({
  currentPage,
  totalPages,
  zoom = 1,
  themeCfg,
  isFullscreen = false,
  viewMode = "vertical",
  onToggleViewMode,
  isAudioOpen = false,
  onToggleAudioOpen,
  onPrevPage,
  onNextPage,
  onOpenGoTo,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onToggleFullscreen,
  onToggleAnnotation,
  isAnnotationActive = false,
  audioPlayerState = "idle"
}) {
  const t = useT() || {};
  const [isHidden, setIsHidden] = reactExports.useState(false);
  const isAudioPlaying = audioPlayerState === "playing";
  if (isHidden) {
    return /* @__PURE__ */ jsxRuntimeExports.jsxs(
      "button",
      {
        type: "button",
        onClick: () => setIsHidden(false),
        className: "fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] left-3 z-40 px-3 py-1.5 rounded-full border shadow-lg flex items-center gap-1.5 text-xs font-bold transition-transform hover:scale-105 active:scale-95 cursor-pointer",
        style: {
          backgroundColor: themeCfg?.toolbar || "#FFFFFF",
          borderColor: themeCfg?.border || "#E2E8F0",
          color: themeCfg?.text || "#0F172A"
        },
        title: t.tbShow || "إظهار شريط العارض",
        children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Eye, { className: "w-3.5 h-3.5 text-emerald-600" }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "tabular-nums", children: [
            currentPage,
            " / ",
            totalPages || 1
          ] })
        ]
      }
    );
  }
  return /* @__PURE__ */ jsxRuntimeExports.jsx(
    "footer",
    {
      dir: "rtl",
      className: "shrink-0 z-30 border-t px-2 sm:px-4 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] select-none",
      style: {
        backgroundColor: themeCfg?.toolbar || "#FFFFFF",
        borderColor: themeCfg?.border || "#E2E8F0",
        color: themeCfg?.text || "#0F172A"
      },
      children: /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "max-w-5xl mx-auto flex items-center justify-between gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-0.5 bg-current/5 p-0.5 rounded-xl shrink-0", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              onClick: onPrevPage,
              disabled: currentPage <= 1,
              className: "w-8 h-8 rounded-lg hover:bg-current/10 flex items-center justify-center disabled:opacity-30 transition-colors active:scale-95 cursor-pointer",
              title: t.tbPrev || "الصفحة السابقة",
              children: /* @__PURE__ */ jsxRuntimeExports.jsx(ChevronRight, { className: "w-4 h-4" })
            }
          ),
          /* @__PURE__ */ jsxRuntimeExports.jsxs(
            "button",
            {
              type: "button",
              onClick: onOpenGoTo,
              className: "h-8 px-2.5 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-700 dark:text-emerald-300 border border-emerald-600/25 text-xs font-bold tabular-nums transition-colors min-w-[64px] text-center cursor-pointer",
              title: t.tbGoTo || "الانتقال إلى صفحة",
              children: [
                currentPage,
                " ",
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "opacity-50", children: "/" }),
                " ",
                totalPages || 1
              ]
            }
          ),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              onClick: onNextPage,
              disabled: totalPages > 0 && currentPage >= totalPages,
              className: "w-8 h-8 rounded-lg hover:bg-current/10 flex items-center justify-center disabled:opacity-30 transition-colors active:scale-95 cursor-pointer",
              title: t.tbNext || "الصفحة التالية",
              children: /* @__PURE__ */ jsxRuntimeExports.jsx(ChevronLeft, { className: "w-4 h-4" })
            }
          )
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1 shrink-0", children: [
          onToggleViewMode && /* @__PURE__ */ jsxRuntimeExports.jsxs(
            "button",
            {
              type: "button",
              onClick: onToggleViewMode,
              className: "h-8 px-2 rounded-xl bg-current/5 hover:bg-current/10 border border-current/10 flex items-center justify-center gap-1 text-xs font-bold transition-colors cursor-pointer",
              title: viewMode === "vertical" ? t.viewModeScroll || "تمرير عمودي" : t.viewModeSingle || "صفحة مفردة",
              children: [
                viewMode === "vertical" ? /* @__PURE__ */ jsxRuntimeExports.jsx(ScrollText, { className: "w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(FileText, { className: "w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "hidden md:inline text-[11px]", children: viewMode === "vertical" ? t.viewModeScroll || "تمرير عمودي" : t.viewModeSingle || "صفحة مفردة" })
              ]
            }
          ),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-0.5 bg-current/5 p-0.5 rounded-xl", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                onClick: onZoomOut,
                disabled: zoom <= 0.6,
                className: "w-7 h-7 sm:w-8 sm:h-8 rounded-lg hover:bg-current/10 flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer",
                title: t.tbZoomOut || "تصغير",
                children: /* @__PURE__ */ jsxRuntimeExports.jsx(ZoomOut, { className: "w-3.5 h-3.5 sm:w-4 sm:h-4" })
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: onResetZoom,
                className: "px-1.5 h-7 rounded-lg hover:bg-current/10 text-[11px] font-bold tabular-nums min-w-[40px] text-center transition-colors cursor-pointer",
                title: t.tbResetZoom || "100%",
                children: [
                  Math.round(zoom * 100),
                  "%"
                ]
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                onClick: onZoomIn,
                disabled: zoom >= 2.5,
                className: "w-7 h-7 sm:w-8 sm:h-8 rounded-lg hover:bg-current/10 flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer",
                title: t.tbZoomIn || "تكبير",
                children: /* @__PURE__ */ jsxRuntimeExports.jsx(ZoomIn, { className: "w-3.5 h-3.5 sm:w-4 sm:h-4" })
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1.5 shrink-0", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs(
            "button",
            {
              type: "button",
              onClick: onToggleAudioOpen,
              className: `h-8 px-2.5 sm:px-3 rounded-xl flex items-center justify-center gap-1.5 text-xs font-bold transition-colors cursor-pointer ${isAudioOpen || isAudioPlaying ? "bg-emerald-600 text-white shadow-xs" : "bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-700 dark:text-emerald-300 border border-emerald-600/25"}`,
              title: t.smartReaderTitle || "القارئ الصوتي الذكي",
              children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(
                  Volume2,
                  {
                    className: `w-4 h-4 shrink-0 ${isAudioPlaying ? "animate-pulse" : ""}`
                  }
                ),
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-[11px] whitespace-nowrap", children: t.smartReaderBtn || "القارئ" })
              ]
            }
          ),
          /* @__PURE__ */ jsxRuntimeExports.jsxs(
            "button",
            {
              type: "button",
              onClick: onToggleAnnotation,
              className: `h-8 px-2.5 rounded-xl flex items-center justify-center gap-1 text-xs font-bold transition-colors cursor-pointer ${isAnnotationActive ? "bg-amber-500 text-slate-950 shadow-xs" : "bg-current/5 hover:bg-current/10 border border-current/10"}`,
              title: t.penToolTitle || "قلم الكتابة والتظليل",
              children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(PenTool, { className: "w-3.5 h-3.5 shrink-0" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "hidden sm:inline text-[11px]", children: t.penDraw || "القلم" })
              ]
            }
          ),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              onClick: onToggleFullscreen,
              className: "w-8 h-8 rounded-xl hover:bg-current/10 hidden sm:flex items-center justify-center transition-colors cursor-pointer",
              title: t.tbFullscreen || "ملء الشاشة",
              children: isFullscreen ? /* @__PURE__ */ jsxRuntimeExports.jsx(Minimize2, { className: "w-4 h-4" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Maximize2, { className: "w-4 h-4" })
            }
          ),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              onClick: () => setIsHidden(true),
              className: "w-8 h-8 rounded-xl hover:bg-current/10 flex items-center justify-center opacity-70 hover:opacity-100 transition-colors cursor-pointer",
              title: t.tbHide || "إخفاء الشريط",
              children: /* @__PURE__ */ jsxRuntimeExports.jsx(EyeOff, { className: "w-4 h-4" })
            }
          )
        ] })
      ] })
    }
  );
};
const BottomControlBar = React.memo(BottomControlBarInner);
const PANEL_THEMES = {
  light: {
    drawerBg: "bg-[#FFFFFF] border-[#E2DDD5] text-[#1C1917]",
    headerBorder: "border-[#E6E1DA]",
    tabBarBg: "bg-[#F5F2EC] border-[#E6E1DA]",
    tabActive: "bg-[#15803D] text-white shadow-sm",
    tabInactive: "text-[#57534E] hover:bg-[#EAE5DC] hover:text-[#1C1917]",
    closeBtn: "text-[#57534E] hover:bg-[#EAE5DC] hover:text-[#1C1917]",
    itemActive: "bg-[#15803D] text-white font-bold shadow-sm",
    itemHover: "text-[#1C1917] hover:bg-[#F3EFE8]",
    itemDisabled: "text-[#78716C] cursor-default",
    itemIconActive: "text-white",
    itemIconIdle: "text-[#15803D]",
    badgeActive: "bg-black/20 text-white",
    badgeIdle: "bg-[#EFECE6] text-[#44403C] border border-[#E2DDD5]",
    mutedText: "text-[#57534E]",
    emptyIcon: "text-[#A8A29E]",
    cardIdle: "bg-[#FAF8F5] border-[#E6E1DA] text-[#1C1917] hover:bg-[#F2EDE4]",
    cardActive: "bg-[#ECFDF5] border-[#15803D] text-[#14532D]",
    gridBtnIdle: "bg-[#F5F2EC] hover:bg-[#EAE5DC] text-[#1C1917] border border-[#E6E1DA]",
    gridBtnActive: "bg-[#15803D] text-white font-bold shadow",
    gridBtnBm: "bg-[#FEF3C7] text-[#B45309] border border-[#F59E0B] font-semibold",
    addBmIdle: "border-[#15803D]/40 bg-[#ECFDF5] text-[#15803D] hover:bg-[#D1FAE5]",
    addBmActive: "border-[#F59E0B]/50 bg-[#FEF3C7] text-[#B45309]",
    inputBg: "bg-[#F5F2EC] border border-[#D6D0C4] text-[#1C1917] placeholder:text-[#78716C]",
    accentIcon: "text-[#15803D]",
    primaryBtn: "bg-[#15803D] hover:bg-[#166534] text-white"
  },
  sepia: {
    drawerBg: "bg-[#F4EAD5] border-[#D8C8A8] text-[#2C1E11]",
    headerBorder: "border-[#DECFAFFE]",
    tabBarBg: "bg-[#EADBC0] border-[#D8C8A8]",
    tabActive: "bg-[#8B5A2B] text-[#FFFDF9] shadow-sm",
    tabInactive: "text-[#5C4328] hover:bg-[#DFCCA9] hover:text-[#2C1E11]",
    closeBtn: "text-[#5C4328] hover:bg-[#DFCCA9] hover:text-[#2C1E11]",
    itemActive: "bg-[#8B5A2B] text-[#FFFDF9] font-bold shadow-sm",
    itemHover: "text-[#2C1E11] hover:bg-[#EADBC0]",
    itemDisabled: "text-[#7A5F43] cursor-default",
    itemIconActive: "text-[#FFFDF9]",
    itemIconIdle: "text-[#8B5A2B]",
    badgeActive: "bg-black/20 text-[#FFFDF9]",
    badgeIdle: "bg-[#E6D5B8] text-[#4A341D] border border-[#D3C09E]",
    mutedText: "text-[#5C4328]",
    emptyIcon: "text-[#9C8265]",
    cardIdle: "bg-[#EFE2C8] border-[#D8C8A8] text-[#2C1E11] hover:bg-[#E6D5B8]",
    cardActive: "bg-[#E5D2B0] border-[#8B5A2B] text-[#2C1E11]",
    gridBtnIdle: "bg-[#EADBC0] hover:bg-[#DFCCA9] text-[#2C1E11] border border-[#D8C8A8]",
    gridBtnActive: "bg-[#8B5A2B] text-[#FFFDF9] font-bold shadow",
    gridBtnBm: "bg-[#FDE68A] text-[#92400E] border border-[#D97706] font-semibold",
    addBmIdle: "border-[#8B5A2B]/50 bg-[#EADBC0] text-[#5C3A1B] hover:bg-[#DFCCA9]",
    addBmActive: "border-[#D97706] bg-[#FDE68A] text-[#92400E]",
    inputBg: "bg-[#EADBC0] border border-[#C8B594] text-[#2C1E11] placeholder:text-[#7A5F43]",
    accentIcon: "text-[#8B5A2B]",
    primaryBtn: "bg-[#8B5A2B] hover:bg-[#70461F] text-[#FFFDF9]"
  },
  dusk: {
    drawerBg: "bg-[#181E29] border-[#2C3548] text-[#F1F5F9]",
    headerBorder: "border-[#2A3346]",
    tabBarBg: "bg-[#111620] border-[#2A3346]",
    tabActive: "bg-[#10B981] text-[#052E16] font-bold shadow-sm",
    tabInactive: "text-[#94A3B8] hover:bg-[#232B3B] hover:text-[#F8FAFC]",
    closeBtn: "text-[#94A3B8] hover:bg-[#232B3B] hover:text-[#F8FAFC]",
    itemActive: "bg-[#10B981] text-[#052E16] font-bold shadow-sm",
    itemHover: "text-[#E2E8F0] hover:bg-[#232B3B]",
    itemDisabled: "text-[#64748B] cursor-default",
    itemIconActive: "text-[#052E16]",
    itemIconIdle: "text-[#34D399]",
    badgeActive: "bg-black/25 text-[#052E16] font-bold",
    badgeIdle: "bg-[#232B3B] text-[#CBD5E1] border border-[#334155]",
    mutedText: "text-[#94A3B8]",
    emptyIcon: "text-[#475569]",
    cardIdle: "bg-[#1E2636] border-[#2C3548] text-[#E2E8F0] hover:bg-[#263044]",
    cardActive: "bg-[#064E3B] border-[#10B981] text-[#ECFDF5]",
    gridBtnIdle: "bg-[#1E2636] hover:bg-[#283246] text-[#E2E8F0] border border-[#2C3548]",
    gridBtnActive: "bg-[#10B981] text-[#052E16] font-bold shadow",
    gridBtnBm: "bg-[#451A03] text-[#FBBF24] border border-[#D97706] font-semibold",
    addBmIdle: "border-[#10B981]/40 bg-[#064E3B]/70 text-[#6EE7B7] hover:bg-[#064E3B]",
    addBmActive: "border-[#F59E0B]/50 bg-[#451A03] text-[#FBBF24]",
    inputBg: "bg-[#111620] border border-[#334155] text-[#F8FAFC] placeholder:text-[#64748B]",
    accentIcon: "text-[#34D399]",
    primaryBtn: "bg-[#10B981] hover:bg-[#059669] text-[#052E16]"
  },
  dark: {
    drawerBg: "bg-[#11151E] border-[#262C3A] text-[#F3F4F6]",
    headerBorder: "border-[#222836]",
    tabBarBg: "bg-[#0B0E15] border-[#222836]",
    tabActive: "bg-[#10B981] text-[#052E16] font-bold shadow-sm",
    tabInactive: "text-[#9CA3AF] hover:bg-[#1C2230] hover:text-[#FFFFFF]",
    closeBtn: "text-[#9CA3AF] hover:bg-[#1C2230] hover:text-[#FFFFFF]",
    itemActive: "bg-[#10B981] text-[#052E16] font-bold shadow-sm",
    itemHover: "text-[#E5E7EB] hover:bg-[#1C2230]",
    itemDisabled: "text-[#6B7280] cursor-default",
    itemIconActive: "text-[#052E16]",
    itemIconIdle: "text-[#34D399]",
    badgeActive: "bg-black/25 text-[#052E16] font-bold",
    badgeIdle: "bg-[#1C2230] text-[#D1D5DB] border border-[#2E3646]",
    mutedText: "text-[#9CA3AF]",
    emptyIcon: "text-[#4B5563]",
    cardIdle: "bg-[#171C28] border-[#262C3A] text-[#E5E7EB] hover:bg-[#1F2636]",
    cardActive: "bg-[#064E3B] border-[#10B981] text-[#ECFDF5]",
    gridBtnIdle: "bg-[#171C28] hover:bg-[#22293A] text-[#E5E7EB] border border-[#262C3A]",
    gridBtnActive: "bg-[#10B981] text-[#052E16] font-bold shadow",
    gridBtnBm: "bg-[#451A03] text-[#FBBF24] border border-[#D97706] font-semibold",
    addBmIdle: "border-[#10B981]/40 bg-[#064E3B]/70 text-[#6EE7B7] hover:bg-[#064E3B]",
    addBmActive: "border-[#F59E0B]/50 bg-[#451A03] text-[#FBBF24]",
    inputBg: "bg-[#171C28] border border-[#323A4E] text-[#FFFFFF] placeholder:text-[#6B7280]",
    accentIcon: "text-[#34D399]",
    primaryBtn: "bg-[#10B981] hover:bg-[#059669] text-[#052E16]"
  }
};
function getPanelPalette(theme, darkMode) {
  if (theme && PANEL_THEMES[theme]) return PANEL_THEMES[theme];
  return darkMode ? PANEL_THEMES.dark : PANEL_THEMES.light;
}
function OutlineNode({
  item,
  currentPage,
  onSelect,
  depth = 0,
  pageLabel = "p.",
  palette
}) {
  const isCurrent = Boolean(item.pageNumber && item.pageNumber === currentPage);
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs(
      "button",
      {
        type: "button",
        onClick: () => item.pageNumber && onSelect(item.pageNumber),
        style: { paddingInlineStart: `${12 + depth * 14}px` },
        className: `w-full text-start py-2.5 pe-3 rounded-xl text-xs transition-all flex items-center justify-between gap-2 ${isCurrent ? palette.itemActive : item.pageNumber ? palette.itemHover : palette.itemDisabled}`,
        children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2 min-w-0 flex-1", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              FileText,
              {
                className: `w-3.5 h-3.5 shrink-0 ${isCurrent ? palette.itemIconActive : palette.itemIconIdle}`
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "truncate leading-relaxed", children: item.title })
          ] }),
          item.pageNumber && /* @__PURE__ */ jsxRuntimeExports.jsxs(
            "span",
            {
              className: `text-[10px] font-mono tabular-nums shrink-0 px-2 py-0.5 rounded-md ${isCurrent ? palette.badgeActive : palette.badgeIdle}`,
              children: [
                pageLabel,
                " ",
                item.pageNumber
              ]
            }
          )
        ]
      }
    ),
    item.items?.length > 0 && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mt-0.5 space-y-0.5", children: item.items.map((child, idx) => /* @__PURE__ */ jsxRuntimeExports.jsx(
      OutlineNode,
      {
        item: child,
        currentPage,
        onSelect,
        depth: depth + 1,
        pageLabel,
        palette
      },
      idx
    )) })
  ] });
}
function TocPanel({
  show,
  isRTL,
  darkMode,
  theme,
  outline = [],
  totalPages,
  currentPage,
  bookmarks = [],
  onClose,
  onPageClick,
  onToggleBookmark,
  onRemoveBookmark
}) {
  const t = useT();
  const [activeTab, setActiveTab] = reactExports.useState("toc");
  const isCurrentBookmarked = bookmarks.includes(currentPage);
  const palette = getPanelPalette(theme, darkMode);
  const realOutline = reactExports.useMemo(() => {
    if (!Array.isArray(outline)) return [];
    return outline.filter((item) => item && !item.isAuto);
  }, [outline]);
  const pageNumbers = reactExports.useMemo(() => {
    if (!totalPages || totalPages <= 0) return [];
    if (totalPages <= 240) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const set = /* @__PURE__ */ new Set([1, 2, 3, totalPages - 1, totalPages]);
    const step = Math.max(1, Math.floor(totalPages / 120));
    for (let p = 1; p <= totalPages; p += step) set.add(p);
    for (let p = Math.max(1, currentPage - 30); p <= Math.min(totalPages, currentPage + 30); p++) {
      set.add(p);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [totalPages, currentPage]);
  if (!show) return null;
  return /* @__PURE__ */ jsxRuntimeExports.jsx(
    "div",
    {
      "data-viewer-ui": true,
      onClick: onClose,
      className: "fixed inset-0 z-30 bg-black/55 flex",
      children: /* @__PURE__ */ jsxRuntimeExports.jsxs(
        "div",
        {
          onClick: (e) => e.stopPropagation(),
          dir: t.dir || "rtl",
          className: `w-80 max-w-[86vw] h-full border-e flex flex-col shadow-2xl ${isRTL ? "ms-0" : "me-0"} ${palette.drawerBg}`,
          children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "div",
              {
                className: `p-3.5 border-b ${palette.headerBorder} flex items-center justify-between`,
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2 font-bold text-sm", children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx(BookOpen, { className: `w-4 h-4 ${palette.accentIcon}` }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.idxTitle || "فهرس الكتاب والتنقل" })
                  ] }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx(
                    "button",
                    {
                      type: "button",
                      onClick: onClose,
                      className: `w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${palette.closeBtn}`,
                      children: /* @__PURE__ */ jsxRuntimeExports.jsx(X, { className: "w-4 h-4" })
                    }
                  )
                ]
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "div",
              {
                className: `grid grid-cols-3 gap-1 p-2 border-b ${palette.tabBarBg} text-xs font-semibold`,
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs(
                    "button",
                    {
                      type: "button",
                      onClick: () => setActiveTab("toc"),
                      className: `py-2 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all ${activeTab === "toc" ? palette.tabActive : palette.tabInactive}`,
                      children: [
                        /* @__PURE__ */ jsxRuntimeExports.jsx(List, { className: "w-3.5 h-3.5 shrink-0" }),
                        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "truncate", children: t.tabToc || "الفهرس" })
                      ]
                    }
                  ),
                  /* @__PURE__ */ jsxRuntimeExports.jsxs(
                    "button",
                    {
                      type: "button",
                      onClick: () => setActiveTab("bookmarks"),
                      className: `py-2 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all ${activeTab === "bookmarks" ? palette.tabActive : palette.tabInactive}`,
                      children: [
                        /* @__PURE__ */ jsxRuntimeExports.jsx(Bookmark, { className: "w-3.5 h-3.5 shrink-0" }),
                        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "truncate", children: t.tabBookmarks || "العلامات" }),
                        bookmarks.length > 0 && /* @__PURE__ */ jsxRuntimeExports.jsx(
                          "span",
                          {
                            className: `px-1.5 py-0.2 rounded-full text-[10px] font-mono ${activeTab === "bookmarks" ? "bg-black/25 text-white" : "bg-amber-500/20 text-amber-500"}`,
                            children: bookmarks.length
                          }
                        )
                      ]
                    }
                  ),
                  /* @__PURE__ */ jsxRuntimeExports.jsxs(
                    "button",
                    {
                      type: "button",
                      onClick: () => setActiveTab("pages"),
                      className: `py-2 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all ${activeTab === "pages" ? palette.tabActive : palette.tabInactive}`,
                      children: [
                        /* @__PURE__ */ jsxRuntimeExports.jsx(Grid3x3, { className: "w-3.5 h-3.5 shrink-0" }),
                        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "truncate", children: t.tabPages || "الصفحات" })
                      ]
                    }
                  )
                ]
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex-1 overflow-y-auto p-3", children: [
              activeTab === "toc" && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "space-y-1", children: realOutline.length > 0 ? realOutline.map((item, idx) => /* @__PURE__ */ jsxRuntimeExports.jsx(
                OutlineNode,
                {
                  item,
                  currentPage,
                  pageLabel: t.pageNo || "ص",
                  palette,
                  onSelect: (p) => {
                    onPageClick(p);
                    onClose();
                  }
                },
                idx
              )) : /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "text-center py-10 px-4 space-y-3", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(BookOpen, { className: `w-9 h-9 mx-auto ${palette.emptyIcon}` }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: `text-xs leading-relaxed ${palette.mutedText}`, children: t.noTocFound || "لا يوجد فهرس أصلي مدمج في هذا الكتاب" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx(
                  "button",
                  {
                    type: "button",
                    onClick: () => setActiveTab("pages"),
                    className: `px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${palette.primaryBtn}`,
                    children: t.browsePageGrid || "فتح شبكة الصفحات"
                  }
                )
              ] }) }),
              activeTab === "bookmarks" && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "space-y-3", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsxs(
                  "button",
                  {
                    type: "button",
                    onClick: onToggleBookmark,
                    className: `w-full py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all ${isCurrentBookmarked ? palette.addBmActive : palette.addBmIdle}`,
                    children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsx(BookmarkPlus, { className: "w-4 h-4" }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: isCurrentBookmarked ? `${t.removeBookmarkCurrent || "إزالة علامة الصفحة الحالية"} (${currentPage})` : `${t.addBookmarkCurrent || "حفظ الصفحة الحالية كعلامة"} (${currentPage})` })
                    ]
                  }
                ),
                bookmarks.length === 0 ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "text-center py-10 px-4 space-y-2", children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(Bookmark, { className: `w-8 h-8 mx-auto ${palette.emptyIcon}` }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: `text-xs font-medium ${palette.mutedText}`, children: t.noBookmarksYet || "لا توجد إشارات مرجعية محفوظة بعد" })
                ] }) : /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "space-y-1.5", children: bookmarks.map((bmPage) => {
                  const isCurrent = bmPage === currentPage;
                  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
                    "div",
                    {
                      className: `flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-all ${isCurrent ? palette.cardActive : palette.cardIdle}`,
                      children: [
                        /* @__PURE__ */ jsxRuntimeExports.jsxs(
                          "button",
                          {
                            type: "button",
                            onClick: () => {
                              onPageClick(bmPage);
                              onClose();
                            },
                            className: "flex-1 flex items-center gap-2.5 text-start text-xs font-semibold",
                            children: [
                              /* @__PURE__ */ jsxRuntimeExports.jsx(Bookmark, { className: "w-4 h-4 text-amber-500 fill-amber-500 shrink-0" }),
                              /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
                                t.idxPage || t.pageNo || "ص",
                                " ",
                                bmPage
                              ] }),
                              /* @__PURE__ */ jsxRuntimeExports.jsx(
                                "span",
                                {
                                  className: `text-[10px] font-mono ms-auto ${palette.mutedText}`,
                                  children: totalPages ? `${Math.round(bmPage / totalPages * 100)}%` : ""
                                }
                              )
                            ]
                          }
                        ),
                        /* @__PURE__ */ jsxRuntimeExports.jsx(
                          "button",
                          {
                            type: "button",
                            onClick: () => onRemoveBookmark?.(bmPage),
                            title: t.deleteBookmark || t.delete || "حذف",
                            className: "w-7 h-7 rounded-lg hover:bg-red-500/15 text-red-500 flex items-center justify-center transition-colors",
                            children: /* @__PURE__ */ jsxRuntimeExports.jsx(Trash2, { className: "w-3.5 h-3.5" })
                          }
                        )
                      ]
                    },
                    bmPage
                  );
                }) })
              ] }),
              activeTab === "pages" && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-4 gap-1.5", children: pageNumbers.map((p) => {
                const isCurrent = p === currentPage;
                const isBm = bookmarks.includes(p);
                return /* @__PURE__ */ jsxRuntimeExports.jsxs(
                  "button",
                  {
                    type: "button",
                    onClick: () => {
                      onPageClick(p);
                      onClose();
                    },
                    className: `relative py-2.5 rounded-lg text-xs font-mono tabular-nums transition-all ${isCurrent ? palette.gridBtnActive : isBm ? palette.gridBtnBm : palette.gridBtnIdle}`,
                    children: [
                      p,
                      isBm && /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "w-1.5 h-1.5 rounded-full bg-amber-500 absolute top-1 right-1" })
                    ]
                  },
                  p
                );
              }) })
            ] })
          ]
        }
      )
    }
  );
}
function ThemeComfortPanel({
  show,
  theme,
  onSelectTheme,
  viewMode = "vertical",
  onSelectViewMode,
  fitMode,
  onSelectFitMode,
  brightness,
  onChangeBrightness,
  onClose
}) {
  const t = useT();
  const palette = getPanelPalette(theme, theme === "dark" || theme === "dusk");
  const themes = [
    {
      id: "light",
      label: t.themeLightLabel || "نهاري",
      bg: "bg-white text-stone-900 border-stone-300 shadow-xs",
      sampleBg: "#FFFFFF",
      sampleText: "#1C1917",
      icon: Sun
    },
    {
      id: "sepia",
      label: t.themeSepiaLabel || t.themeSepia || "ورق دافئ",
      bg: "bg-[#F2E7D2] text-[#3D2E1E] border-[#D5C5A5] shadow-xs",
      sampleBg: "#F2E7D2",
      sampleText: "#3D2E1E",
      icon: BookOpen
    },
    {
      id: "dusk",
      label: t.themeDuskLabel || "مسائي",
      bg: "bg-[#1A202B] text-[#E2E5EC] border-slate-700 shadow-xs",
      sampleBg: "#1A202B",
      sampleText: "#E2E5EC",
      icon: Moon
    },
    {
      id: "dark",
      label: t.themeDarkLabel || "ليلي داكن",
      bg: "bg-[#12151C] text-[#EAE6DF] border-white/15 shadow-xs",
      sampleBg: "#12151C",
      sampleText: "#EAE6DF",
      icon: Moon
    }
  ];
  const fitModes = [
    {
      id: "width",
      label: t.fitWidth || "ملائمة العرض",
      icon: MoveHorizontal
    },
    {
      id: "page",
      label: t.fitPage || "صفحة كاملة",
      icon: Maximize2
    }
  ];
  if (!show) return null;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "div",
    {
      "data-viewer-ui": true,
      onClick: (e) => e.stopPropagation(),
      dir: t.dir || "rtl",
      className: `absolute bottom-14 left-1/2 -translate-x-1/2 z-30 w-[340px] max-w-[92vw] border rounded-2xl shadow-2xl p-4 space-y-4 ${palette.drawerBg}`,
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "text-xs font-bold flex items-center gap-1.5", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Sun, { className: `w-4 h-4 ${palette.accentIcon}` }),
            t.readingSettingsTitle || "إعدادات القراءة وراحة العين"
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              onClick: onClose,
              className: `w-6 h-6 rounded-lg flex items-center justify-center ${palette.closeBtn}`,
              children: /* @__PURE__ */ jsxRuntimeExports.jsx(X, { className: "w-3.5 h-3.5" })
            }
          )
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "space-y-1.5", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("label", { className: `text-[11px] font-medium ${palette.mutedText}`, children: t.paperThemeLabel || "لون الورق والإضاءة" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-4 gap-2", children: themes.map((th) => {
            const active = theme === th.id;
            return /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: () => onSelectTheme(th.id),
                className: `py-2.5 px-1.5 rounded-xl border text-center transition-all flex flex-col items-center gap-1.5 ${th.bg} ${active ? "ring-2 ring-emerald-500 scale-[1.03] font-bold" : "opacity-90 hover:opacity-100"}`,
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1", children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx(th.icon, { className: "w-3.5 h-3.5" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx(
                      "span",
                      {
                        className: "text-[10px] font-serif font-bold px-1 rounded",
                        style: {
                          backgroundColor: th.sampleBg,
                          color: th.sampleText
                        },
                        children: t.sampleGlyph || "Aa"
                      }
                    )
                  ] }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-[10px] leading-tight", children: th.label })
                ]
              },
              th.id
            );
          }) })
        ] }),
        onSelectViewMode && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "space-y-1.5", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("label", { className: `text-[11px] font-medium ${palette.mutedText}`, children: t.viewModeLabel || "نمط عرض الصفحات" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-2 gap-2", children: [
            { id: "vertical", label: t.viewModeScroll || "تمرير عمودي" },
            { id: "single", label: t.viewModeSingle || "صفحة مفردة" }
          ].map((vm) => {
            const active = viewMode === vm.id;
            return /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                onClick: () => onSelectViewMode(vm.id),
                className: `py-2 px-3 rounded-xl border text-xs flex items-center justify-center gap-1.5 transition-all ${active ? palette.cardActive + " font-bold" : palette.cardIdle}`,
                children: /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: vm.label })
              },
              vm.id
            );
          }) })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "space-y-1.5", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("label", { className: `text-[11px] font-medium ${palette.mutedText}`, children: t.fitModeLabel || "مقاس الصفحة" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-2 gap-2", children: fitModes.map((fm) => {
            const active = fitMode === fm.id;
            return /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: () => onSelectFitMode(fm.id),
                className: `py-2 px-3 rounded-xl border text-xs flex items-center justify-center gap-1.5 transition-all ${active ? palette.cardActive + " font-bold" : palette.cardIdle}`,
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(fm.icon, { className: "w-3.5 h-3.5" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: fm.label })
                ]
              },
              fm.id
            );
          }) })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "space-y-1.5", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between text-[11px]", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: `font-medium ${palette.mutedText}`, children: t.pageBrightness || "سطوع الصفحة" }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "font-mono text-xs font-bold", children: [
              brightness,
              "%"
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "input",
            {
              type: "range",
              min: 55,
              max: 100,
              step: 5,
              value: Math.min(100, brightness),
              onChange: (e) => onChangeBrightness(Number(e.target.value)),
              className: "w-full accent-emerald-600 cursor-pointer"
            }
          )
        ] })
      ]
    }
  );
}
function GoToPanel({
  show,
  value,
  setValue,
  totalPages,
  onGo,
  onClose,
  darkMode = false,
  theme
}) {
  const t = useT();
  const palette = getPanelPalette(theme, darkMode);
  if (!show) return null;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "div",
    {
      "data-viewer-ui": true,
      onClick: (e) => e.stopPropagation(),
      dir: t.dir || "rtl",
      className: `absolute bottom-14 left-1/2 -translate-x-1/2 z-30 border rounded-2xl shadow-2xl p-3 flex items-center gap-2 ${palette.drawerBg}`,
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: `text-xs font-medium whitespace-nowrap ${palette.mutedText}`, children: t.goToPageTitle || "انتقال إلى صفحة:" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          "input",
          {
            autoFocus: true,
            type: "number",
            min: 1,
            max: totalPages,
            value,
            onChange: (e) => setValue(e.target.value),
            onKeyDown: (e) => e.key === "Enter" && onGo(),
            placeholder: `1 - ${totalPages}`,
            className: `w-20 rounded-lg px-2.5 py-1.5 text-xs text-center font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500/50 ${palette.inputBg}`
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          "button",
          {
            type: "button",
            onClick: onGo,
            className: `px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${palette.primaryBtn}`,
            children: t.goBtn || t.goToBtn
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          "button",
          {
            type: "button",
            onClick: onClose,
            className: `p-1 rounded-lg ${palette.closeBtn}`,
            children: /* @__PURE__ */ jsxRuntimeExports.jsx(X, { className: "w-3.5 h-3.5" })
          }
        )
      ]
    }
  );
}
const SEGMENT_BADGE_MAP = {
  quran: {
    key: "readerSegQuran",
    fallback: "تلاوة قرآنية • الشيخ سعود الشريم",
    cls: "bg-emerald-500/20 text-emerald-300 border-emerald-500/35"
  },
  hadith: {
    key: "readerSegHadith",
    fallback: "حديث نبوي شريف",
    cls: "bg-sky-500/20 text-sky-300 border-sky-500/35"
  },
  dua: {
    key: "readerSegDua",
    fallback: "دعاء مأثور",
    cls: "bg-indigo-500/20 text-indigo-300 border-indigo-500/35"
  },
  arabic_quote: {
    key: "readerSegArabic",
    fallback: "نص عربي",
    cls: "bg-teal-500/20 text-teal-300 border-teal-500/35"
  },
  heading: {
    key: "readerSegHeading",
    fallback: "عنوان",
    cls: "bg-amber-500/20 text-amber-300 border-amber-500/35"
  },
  urdu_body: {
    key: "readerSegUrdu",
    fallback: "نص أردي",
    cls: "bg-amber-500/20 text-amber-300 border-amber-500/35"
  },
  english_body: {
    key: "readerSegEnglish",
    fallback: "نص إنجليزي • English",
    cls: "bg-blue-500/20 text-blue-300 border-blue-500/35"
  }
};
function IntelligentAudioPlayer({
  isOpen = true,
  pageData,
  readerSettings: readerSettingsProp,
  isRunningOcr,
  isExtracting,
  onRetryExtract,
  onForceReOcr,
  onClose,
  onPlay,
  onPause,
  onStop,
  onPrevSentence,
  onNextSentence,
  onChangeSpeed,
  onUpdateSettings
}) {
  const t = useT() || {};
  const [snap, setSnap] = reactExports.useState(() => intelligentAudioEngine.getSnapshot());
  const [settings, setSettings] = reactExports.useState(
    () => readerSettingsProp || loadReaderSettings()
  );
  const [showOptions, setShowOptions] = reactExports.useState(false);
  const [showDiacritizedLayer, setShowDiacritizedLayer] = reactExports.useState(false);
  const sentenceScrollRef = reactExports.useRef(null);
  const activeWordRef = reactExports.useRef(null);
  reactExports.useEffect(() => {
    if (!isOpen) return void 0;
    setSnap(intelligentAudioEngine.getSnapshot());
    return intelligentAudioEngine.subscribe((newSnap) => {
      setSnap(newSnap);
    });
  }, [isOpen]);
  reactExports.useEffect(() => {
    if (readerSettingsProp) {
      setSettings(readerSettingsProp);
    }
  }, [readerSettingsProp]);
  reactExports.useEffect(() => {
    const onSettingsChanged = (e) => {
      if (e.detail) setSettings(e.detail);
    };
    window.addEventListener("dat:reader-settings-changed", onSettingsChanged);
    return () => window.removeEventListener(
      "dat:reader-settings-changed",
      onSettingsChanged
    );
  }, []);
  reactExports.useEffect(() => {
    if (!isOpen) return;
    const container = sentenceScrollRef.current;
    const wordEl = activeWordRef.current;
    if (!container || !wordEl) return;
    const wordTop = wordEl.offsetTop;
    const wordBottom = wordTop + wordEl.offsetHeight;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight;
    if (wordTop < viewTop || wordBottom > viewBottom) {
      container.scrollTop = Math.max(
        0,
        wordTop - container.clientHeight / 2 + wordEl.offsetHeight / 2
      );
    }
  }, [isOpen, snap.sentenceIndex, snap.wordIndex]);
  const sentences = reactExports.useMemo(
    () => pageData?.sentences || intelligentAudioEngine.pageData?.sentences || [],
    [pageData]
  );
  const quranCount = reactExports.useMemo(
    () => sentences.filter((s) => s?.segmentType === "quran").length,
    [sentences]
  );
  if (!isOpen) return null;
  const extracting = Boolean(
    isRunningOcr || isExtracting || snap.isExtractingPage
  );
  const handleReExtract = onRetryExtract || onForceReOcr;
  const updateSpeed = (newSpeed) => {
    const next = saveReaderSettings({ defaultSpeed: newSpeed });
    setSettings(next);
    onUpdateSettings?.({ defaultSpeed: newSpeed });
    intelligentAudioEngine.setPlaybackRate(newSpeed);
    onChangeSpeed?.(newSpeed);
  };
  const currentSentence = snap.currentSentence || sentences[snap.sentenceIndex] || null;
  const totalSentenceCount = sentences.length || snap.totalSentencesOnPage || (currentSentence ? 1 : 0);
  const isPlaying = snap.playerState === "playing";
  const isPaused = snap.playerState === "paused";
  const isBuffering = snap.playerState === "loading" || extracting;
  const isError = snap.playerState === "error";
  const hasSentences = totalSentenceCount > 0 || Boolean(currentSentence);
  const isEnglishSentence = currentSentence?.language === "en" || currentSentence?.segmentType === "english_body";
  const isUrduSentence = !isEnglishSentence && (currentSentence?.language === "ur" || currentSentence?.segmentType === "urdu_body" && currentSentence?.language !== "ar");
  const activeSpeed = settings.defaultSpeed || settings.playbackSpeed || snap.playbackRate || 1;
  const cycleSpeed = () => {
    const idx = PLAYBACK_SPEEDS.indexOf(Number(activeSpeed));
    const nextSpeed = idx >= 0 && idx < PLAYBACK_SPEEDS.length - 1 ? PLAYBACK_SPEEDS[idx + 1] : PLAYBACK_SPEEDS[0];
    updateSpeed(nextSpeed);
  };
  const segmentBadge = SEGMENT_BADGE_MAP[currentSentence?.segmentType] || (isEnglishSentence ? SEGMENT_BADGE_MAP.english_body : isUrduSentence ? SEGMENT_BADGE_MAP.urdu_body : SEGMENT_BADGE_MAP.arabic_quote);
  const diacritizedPreviewText = currentSentence?.arabicDiacritizedText || currentSentence?.diacritizationLayer?.diacritizedText || currentSentence?.urduPronunciationText || currentSentence?.linguisticProcessedText || currentSentence?.originalText || "";
  const diacritizedTokens = diacritizedPreviewText ? diacritizedPreviewText.split(/\s+/).filter(Boolean) : [];
  const handleTogglePlay = () => {
    if (isPlaying) {
      if (onPause) onPause();
      else intelligentAudioEngine.pause("immediate");
      return;
    }
    if (!hasSentences && !extracting && handleReExtract) {
      handleReExtract();
      return;
    }
    const opts = {
      sentenceIndex: snap.sentenceIndex || 0,
      wordIndex: snap.wordIndex || 0
    };
    if (onPlay) onPlay(opts);
    else intelligentAudioEngine.playFrom(opts);
  };
  const handleStop = () => {
    if (onStop) onStop();
    else intelligentAudioEngine.stop();
  };
  const handlePrev = () => {
    if (onPrevSentence) onPrevSentence();
    else intelligentAudioEngine.prevSentence();
  };
  const handleNext = () => {
    if (onNextSentence) onNextSentence();
    else intelligentAudioEngine.nextSentence();
  };
  const hasActiveCompletionMode = Boolean(
    snap.completionStopMode === "sentence" || snap.completionStopMode === "paragraph" || snap.completionStopMode === "topic"
  );
  return /* @__PURE__ */ jsxRuntimeExports.jsx(
    "div",
    {
      dir: "rtl",
      className: "w-full shrink-0 z-30 border-t border-slate-700/80 bg-[#111827] text-white select-none",
      children: /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "max-w-5xl mx-auto px-2.5 sm:px-4 py-2 space-y-1.5", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-start justify-between gap-2", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex-1 min-w-0", children: extracting ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2 text-xs text-amber-300 font-medium py-0.5", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "w-3.5 h-3.5 animate-spin shrink-0" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "truncate", children: t.smartReaderExtracting || "جاري استخراج النص ومعالجته..." })
          ] }) : isError ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between gap-2 text-xs text-rose-200 bg-rose-500/15 border border-rose-500/30 rounded-lg px-2.5 py-1", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1.5 min-w-0", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(CircleAlert, { className: "w-3.5 h-3.5 shrink-0 text-rose-400" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "truncate", children: snap.errorMessage || t.smartReaderAudioError || "تعذر تشغيل الصوت، يرجى المحاولة مرة أخرى" })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1 shrink-0", children: [
              (snap.errorCode === "TEXT_EXTRACTION_FAILED" || snap.errorCode === "INVALID_TEXT" || snap.errorCode === "OCR_FAILED") && handleReExtract && /* @__PURE__ */ jsxRuntimeExports.jsx(
                "button",
                {
                  type: "button",
                  onClick: handleReExtract,
                  className: "px-2 py-0.5 rounded bg-amber-500/25 hover:bg-amber-500/40 text-amber-200 font-bold text-[11px] cursor-pointer",
                  children: "OCR"
                }
              ),
              /* @__PURE__ */ jsxRuntimeExports.jsx(
                "button",
                {
                  type: "button",
                  onClick: () => intelligentAudioEngine.playFrom({
                    sentenceIndex: snap.sentenceIndex || 0,
                    wordIndex: snap.wordIndex || 0
                  }),
                  className: "px-2 py-0.5 rounded bg-rose-500/30 hover:bg-rose-500/45 text-white font-bold text-[11px] cursor-pointer",
                  children: t.readerRetry || "إعادة"
                }
              )
            ] })
          ] }) : currentSentence ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "space-y-1", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1.5 flex-wrap", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(
                "span",
                {
                  className: `inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold ${segmentBadge.cls}`,
                  children: t[segmentBadge.key] || segmentBadge.fallback
                }
              ),
              /* @__PURE__ */ jsxRuntimeExports.jsx(
                "button",
                {
                  type: "button",
                  onClick: () => setShowDiacritizedLayer((v) => !v),
                  className: `inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold transition-colors cursor-pointer ${showDiacritizedLayer ? "bg-violet-500/25 border-violet-400/50 text-violet-200" : "bg-white/5 hover:bg-white/10 border-white/15 text-slate-300"}`,
                  title: t.readerToggleLayerTip || "التبديل بين النص الأصلي للكتاب وطبقة التشكيل والمعالجة اللغوية المستقلة",
                  children: /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: showDiacritizedLayer ? t.readerDiacritizedLayer || "طبقة التشكيل والنطق المستقلة" : t.readerOriginalTextLayer || "النص الأصلي" })
                }
              ),
              currentSentence.quranUnverifiedNotice && /* @__PURE__ */ jsxRuntimeExports.jsx(
                "span",
                {
                  className: "inline-flex items-center px-2 py-0.5 rounded-md bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-bold",
                  title: t.readerUnverifiedQuranBadge || "نص غير متحقق كمصحف (يُقرأ كنص عادي)",
                  children: t.readerUnverifiedQuranBadge || "نص غير متحقق كمصحف (يُقرأ كنص عادي)"
                }
              ),
              Number(currentSentence.uncertainWordCount || 0) > 0 && /* @__PURE__ */ jsxRuntimeExports.jsx(
                "span",
                {
                  className: "inline-flex items-center px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-bold",
                  title: t.readerUncertainWordTip || "كلمة غير مؤكدة في الاستخراج — لم يتم تخمينها",
                  children: (t.readerUncertainWordsBadge || "كلمات غير مؤكدة: {count}").replace("{count}", String(currentSentence.uncertainWordCount))
                }
              ),
              currentSentence.continuesToNextPage && /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "inline-flex items-center px-2 py-0.5 rounded-md bg-cyan-500/20 border border-cyan-500/35 text-cyan-300 text-[10px] font-bold", children: t.readerContinuesNextPage || "متصل بالصفحة التالية" }),
              hasActiveCompletionMode && /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/35 text-amber-300 text-[10px] font-bold", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(Clock, { className: "w-3 h-3" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: snap.completionStopMode === "sentence" ? t.readerStoppingSentence || "توقف بعد الجملة" : snap.completionStopMode === "paragraph" ? t.readerStoppingParagraph || "توقف بعد الفقرة" : t.readerStoppingTopic || "توقف بعد الموضوع" })
              ] })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "div",
              {
                ref: sentenceScrollRef,
                dir: isEnglishSentence ? "ltr" : "rtl",
                className: `relative text-xs sm:text-sm text-slate-100 ${isUrduSentence ? "leading-[2.05]" : "leading-relaxed"} max-h-14 sm:max-h-16 overflow-y-auto pr-0.5`,
                style: {
                  fontFamily: isEnglishSentence ? "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" : isUrduSentence ? "'Noto Nastaliq Urdu', 'Jameel Noori Nastaleeq', 'Urdu Typesetting', 'Amiri', serif" : "'Amiri', 'Traditional Arabic', serif"
                },
                children: (currentSentence.words || []).length > 0 ? currentSentence.words.map((wObj, idx) => {
                  const resolvedIdx = typeof wObj?.wordIndex === "number" ? wObj.wordIndex : idx;
                  const origWordText = typeof wObj === "string" ? wObj : wObj.text || wObj.word || "";
                  const wordText = showDiacritizedLayer && diacritizedTokens.length === currentSentence.words.length ? diacritizedTokens[idx] : showDiacritizedLayer && wObj?.spokenForm ? wObj.spokenForm : origWordText;
                  const isActiveWord = resolvedIdx === snap.wordIndex && (isPlaying || isPaused);
                  const isUncertainWord = Boolean(wObj?.isUncertain);
                  return /* @__PURE__ */ jsxRuntimeExports.jsx(
                    "span",
                    {
                      "data-word-id": wObj?.wordId,
                      "data-word-index": resolvedIdx,
                      "data-uncertain": isUncertainWord ? "true" : "false",
                      ref: isActiveWord ? activeWordRef : null,
                      onClick: () => intelligentAudioEngine.playFrom({
                        sentenceIndex: snap.sentenceIndex,
                        wordIndex: resolvedIdx
                      }),
                      title: isUncertainWord ? t.readerUncertainWordTip || "كلمة غير مؤكدة في الاستخراج — لم يتم تخمينها" : void 0,
                      className: `inline-block mx-0.5 px-1 py-0.2 rounded cursor-pointer transition-colors ${isActiveWord ? "bg-amber-400 text-slate-950 font-bold" : isUncertainWord ? "border-b-2 border-dashed border-amber-400/80 text-amber-200 hover:bg-white/10" : showDiacritizedLayer ? "text-violet-200 hover:bg-white/10" : "hover:bg-white/10"}`,
                      children: wordText
                    },
                    wObj?.wordId || idx
                  );
                }) : showDiacritizedLayer ? diacritizedPreviewText : currentSentence.originalText || currentSentence.text
              }
            )
          ] }) : /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between gap-2 text-xs text-slate-300 py-0.5", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "truncate", children: t.smartReaderNoText || "اضغط تشغيل لبدء القراءة الصوتية لهذه الصفحة" }),
            handleReExtract && /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: handleReExtract,
                className: "inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 font-bold text-[11px] shrink-0 cursor-pointer",
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(RefreshCw, { className: "w-3 h-3" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.readerExtractBtn || "استخراج" })
                ]
              }
            )
          ] }) }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1.5 shrink-0", children: [
            hasSentences && /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "px-2 py-0.5 rounded-md bg-white/10 text-[10px] font-bold text-amber-300 tabular-nums", children: [
              (snap.sentenceIndex || 0) + 1,
              " / ",
              totalSentenceCount
            ] }),
            onClose && /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                onClick: () => {
                  intelligentAudioEngine.pause("immediate");
                  onClose();
                },
                className: "w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer",
                title: t.smartReaderClose || "إغلاق شريط القارئ",
                children: /* @__PURE__ */ jsxRuntimeExports.jsx(X, { className: "w-3.5 h-3.5" })
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between gap-2 pt-1.5 border-t border-white/10", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                onClick: handlePrev,
                disabled: !hasSentences,
                className: "w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-slate-200 disabled:opacity-35 transition-colors cursor-pointer",
                title: t.smartReaderPrev || "الجملة السابقة",
                children: /* @__PURE__ */ jsxRuntimeExports.jsx(SkipForward, { className: "w-4 h-4" })
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: handleTogglePlay,
                disabled: extracting,
                className: "h-8 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-xs disabled:opacity-40 transition-colors active:scale-95 cursor-pointer",
                title: isPlaying ? t.smartReaderPause || "إيقاف مؤقت" : t.smartReaderPlay || "تشغيل القراءة",
                children: [
                  isBuffering ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "w-3.5 h-3.5 animate-spin" }) : isPlaying ? /* @__PURE__ */ jsxRuntimeExports.jsx(Pause, { className: "w-3.5 h-3.5 fill-current" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Play, { className: "w-3.5 h-3.5 fill-current" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: isPlaying ? t.smartReaderPause || "إيقاف" : isPaused ? t.readerResume || "متابعة" : t.smartReaderPlay || "تشغيل" })
                ]
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                onClick: handleStop,
                disabled: !isPlaying && !isPaused && !isBuffering,
                className: "w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-slate-200 disabled:opacity-30 transition-colors cursor-pointer",
                title: t.readerStopFull || "إيقاف كامل",
                children: /* @__PURE__ */ jsxRuntimeExports.jsx(Square, { className: "w-3.5 h-3.5 fill-current" })
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                onClick: handleNext,
                disabled: !hasSentences,
                className: "w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-slate-200 disabled:opacity-35 transition-colors cursor-pointer",
                title: t.smartReaderNext || "الجملة التالية",
                children: /* @__PURE__ */ jsxRuntimeExports.jsx(SkipBack, { className: "w-4 h-4" })
              }
            )
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1.5 shrink-0", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: cycleSpeed,
                title: t.readerSpeedTip || "سرعة القراءة",
                className: "h-7 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/10 text-amber-300 font-bold text-[11px] transition-colors cursor-pointer tabular-nums",
                children: [
                  activeSpeed,
                  "x"
                ]
              }
            ),
            handleReExtract && /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                onClick: handleReExtract,
                disabled: extracting,
                title: t.smartReaderRetry || "إعادة استخراج النص (OCR)",
                className: "w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 disabled:opacity-40 transition-colors cursor-pointer",
                children: /* @__PURE__ */ jsxRuntimeExports.jsx(
                  RefreshCw,
                  {
                    className: `w-3.5 h-3.5 ${extracting ? "animate-spin" : ""}`
                  }
                )
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: () => setShowOptions((v) => !v),
                className: `h-7 px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${showOptions || hasActiveCompletionMode ? "bg-emerald-600/25 border-emerald-500/50 text-emerald-200" : "bg-white/10 hover:bg-white/20 border-white/10 text-slate-200"}`,
                title: t.readerOptionsTip || "خيارات الإكمال والانتقال السريع",
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(SlidersHorizontal, { className: "w-3 h-3" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "hidden xs:inline sm:inline", children: t.readerOptionsBtn || "خيارات" }),
                  showOptions ? /* @__PURE__ */ jsxRuntimeExports.jsx(ChevronDown, { className: "w-3 h-3" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(ChevronUp, { className: "w-3 h-3" })
                ]
              }
            )
          ] })
        ] }),
        showOptions && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "pt-1.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-2", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1 flex-wrap", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-[10px] text-slate-400 font-bold ml-1", children: t.readerStopAfterLabel || "التوقف عند:" }),
            [
              { id: "sentence", label: t.readerStopSentence || "إكمال الجملة" },
              { id: "paragraph", label: t.readerStopParagraph || "إكمال الفقرة" },
              { id: "topic", label: t.readerStopTopic || "إكمال الموضوع" }
            ].map((m) => /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                disabled: !hasSentences || extracting,
                onClick: () => intelligentAudioEngine.setCompletionStopMode(m.id),
                className: `px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-35 ${snap.completionStopMode === m.id ? "bg-amber-400 text-slate-950 border-amber-300" : "bg-white/10 hover:bg-white/20 border-white/10 text-slate-200"}`,
                children: m.label
              },
              m.id
            ))
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1 flex-wrap", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-[10px] text-slate-400 font-bold ml-1", children: t.readerQuickJumpLabel || "انتقال سريع:" }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                disabled: !hasSentences,
                onClick: () => intelligentAudioEngine.jumpToSegmentType("quran", 1),
                className: `inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-35 ${currentSentence?.segmentType === "quran" ? "bg-emerald-500/25 border-emerald-400/50 text-emerald-200" : "bg-white/10 hover:bg-emerald-500/20 border-white/10 text-emerald-300"}`,
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(Volume2, { className: "w-3 h-3 text-emerald-400 shrink-0" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
                    t.readerJumpVerses || "الآيات",
                    quranCount > 0 ? ` (${quranCount})` : ""
                  ] })
                ]
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                disabled: !hasSentences,
                onClick: () => intelligentAudioEngine.jumpToSegmentType("hadith", 1),
                className: `px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-35 ${currentSentence?.segmentType === "hadith" || currentSentence?.segmentType === "dua" || currentSentence?.segmentType === "arabic_quote" ? "bg-sky-500/25 border-sky-400/50 text-sky-200" : "bg-white/10 hover:bg-sky-500/20 border-white/10 text-sky-300"}`,
                children: t.readerJumpHadith || "الأحاديث"
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                disabled: !hasSentences,
                onClick: () => intelligentAudioEngine.jumpToSegmentType("urdu", 1),
                className: `px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-35 ${currentSentence?.segmentType === "urdu_body" || currentSentence?.segmentType === "heading" ? "bg-amber-500/25 border-amber-400/50 text-amber-200" : "bg-white/10 hover:bg-amber-500/20 border-white/10 text-amber-200"}`,
                children: t.readerJumpBody || "النص"
              }
            )
          ] })
        ] })
      ] })
    }
  );
}
const IntelligentAudioPlayer$1 = React.memo(IntelligentAudioPlayer);
const READER_THEMES = {
  light: {
    id: "light",
    bg: "#F8FAFC",
    text: "#0F172A",
    toolbar: "#FFFFFF",
    border: "#E2E8F0",
    pageBg: "#FFFFFF",
    pageFilter: "none"
  },
  sepia: {
    id: "sepia",
    bg: "#F4ECD8",
    text: "#2C221E",
    toolbar: "#EFE5CD",
    border: "#DFD3B6",
    pageBg: "#FAF4E4",
    pageFilter: "sepia(0.28) contrast(0.98)"
  },
  dusk: {
    id: "dusk",
    bg: "#1A202B",
    text: "#E2E5EC",
    toolbar: "#181E29",
    border: "#2C3548",
    pageBg: "#1A202B",
    pageFilter: "invert(1) hue-rotate(180deg) contrast(0.83) brightness(0.93)"
  },
  dark: {
    id: "dark",
    bg: "#0F172A",
    text: "#F8FAFC",
    toolbar: "#11151E",
    border: "#1E293B",
    pageBg: "#12151C",
    pageFilter: "invert(1) hue-rotate(180deg) contrast(0.90) brightness(0.95)"
  }
};
function ProBookViewer({
  book,
  pdfUrl: pdfUrlProp,
  title: titleProp,
  bookId: bookIdProp,
  initialOutline,
  onProgressChange,
  initialPage = 1,
  onPageChange,
  onBack
}) {
  const t = useT();
  const bookId = book?.id || bookIdProp || "default_book";
  const pdfUrl = book?.pdf_url || book?.file_url || book?.url || pdfUrlProp || "";
  const effectiveBook = React.useMemo(
    () => book ? { ...book, id: bookId, pdf_url: pdfUrl } : {
      id: bookId,
      title: titleProp || "",
      pdf_url: pdfUrl,
      toc: initialOutline || []
    },
    [book, bookId, titleProp, pdfUrl, initialOutline]
  );
  const [pdfDoc, setPdfDoc] = reactExports.useState(null);
  const [totalPages, setTotalPages] = reactExports.useState(
    book?.pages_count || book?.page_count || 0
  );
  const [currentPage, setCurrentPage] = reactExports.useState(initialPage || 1);
  const [loading, setLoading] = reactExports.useState(true);
  const [error, setError] = reactExports.useState(null);
  const [realPdfOutline, setRealPdfOutline] = reactExports.useState(
    Array.isArray(initialOutline) && initialOutline.length > 0 ? initialOutline : []
  );
  const [readerSettings, setReaderSettings] = reactExports.useState(
    () => loadReaderSettings()
  );
  const [zoom, setZoom] = reactExports.useState(1);
  const [theme, setTheme] = reactExports.useState(() => {
    try {
      return localStorage.getItem("dau_reader_theme") || "light";
    } catch {
      return "light";
    }
  });
  const [fitMode, setFitMode] = reactExports.useState(() => {
    try {
      return localStorage.getItem("dau_reader_fitmode") || "width";
    } catch {
      return "width";
    }
  });
  const [viewMode, setViewModeState] = reactExports.useState(() => {
    try {
      return localStorage.getItem("dau_reader_viewmode") || "vertical";
    } catch {
      return "vertical";
    }
  });
  const [brightness, setBrightness] = reactExports.useState(100);
  const [isFullscreen, setIsFullscreen] = reactExports.useState(false);
  const [activePanel, setActivePanel] = reactExports.useState(null);
  const [goToInput, setGoToInput] = reactExports.useState("");
  const [isAudioOpen, setIsAudioOpen] = reactExports.useState(false);
  const [bookmarks, setBookmarks] = reactExports.useState([]);
  const [isAnnotationActive, setIsAnnotationActive] = reactExports.useState(false);
  const [annotationTool, setAnnotationTool] = reactExports.useState("pen");
  const [annotationColor, setAnnotationColor] = reactExports.useState("#EF4444");
  const [annotationStrokeWidth, setAnnotationStrokeWidth] = reactExports.useState(4);
  const [pageAnnotationCount, setPageAnnotationCount] = reactExports.useState(0);
  const [canRedoAnnot, setCanRedoAnnot] = reactExports.useState(false);
  const [annotationRevision, setAnnotationRevision] = reactExports.useState(0);
  const [activePageData, setActivePageData] = reactExports.useState(null);
  const [pageDataMap, setPageDataMap] = reactExports.useState({});
  const [isRunningOcr, setIsRunningOcr] = reactExports.useState(false);
  const [audioPlayerState, setAudioPlayerState] = reactExports.useState(
    () => intelligentAudioEngine.getSnapshot().playerState || "idle"
  );
  const [searchQuery, setSearchQuery] = reactExports.useState("");
  const [searchResults, setSearchResults] = reactExports.useState([]);
  const [isSearching, setIsSearching] = reactExports.useState(false);
  const searchAbortRef = reactExports.useRef(0);
  const [scrollTriggerPage, setScrollTriggerPage] = reactExports.useState(null);
  const viewerRootRef = reactExports.useRef(null);
  const touchStartX = reactExports.useRef(null);
  const touchStartY = reactExports.useRef(null);
  const autoContinueNextPageRef = reactExports.useRef(null);
  const pageDataMapRef = reactExports.useRef(pageDataMap);
  const isPassiveScrollRef = reactExports.useRef(false);
  const isAudioOpenRef = reactExports.useRef(isAudioOpen);
  isAudioOpenRef.current = isAudioOpen;
  reactExports.useEffect(() => {
    pageDataMapRef.current = pageDataMap;
  }, [pageDataMap]);
  const themeCfg = READER_THEMES[theme] || READER_THEMES.light;
  reactExports.useEffect(() => {
    onProgressChange?.({ currentPage, totalPages });
  }, [currentPage, totalPages, onProgressChange]);
  reactExports.useEffect(() => {
    const unsub = intelligentAudioEngine.subscribe((snap) => {
      const nextState = snap?.playerState || "idle";
      setAudioPlayerState((prev) => prev === nextState ? prev : nextState);
    });
    return () => {
      unsub?.();
      try {
        const readerSettings2 = loadReaderSettings();
        const allowBgAudio = Boolean(readerSettings2?.backgroundReadingEnabled) || localStorage.getItem("dau_reader_bg_audio") === "1";
        if (!allowBgAudio) {
          intelligentAudioEngine.pause("immediate");
        }
      } catch {
      }
    };
  }, []);
  reactExports.useEffect(() => {
    try {
      const savedBm = localStorage.getItem(`dau_bookmarks_${bookId}`);
      if (savedBm) setBookmarks(JSON.parse(savedBm));
    } catch {
    }
  }, [bookId]);
  const initPdf = reactExports.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const doc = await loadPdfDocument(pdfUrl, {
        bookId,
        title: effectiveBook?.title
      });
      setPdfDoc(doc);
      const count = doc.numPages || effectiveBook?.pages_count || effectiveBook?.page_count || 1;
      setTotalPages(count);
      const rememberPos = (() => {
        try {
          return localStorage.getItem("dau_remember_reading_pos") !== "0";
        } catch {
          return true;
        }
      })();
      const savedPos = rememberPos ? loadReadingPosition(
        bookId,
        computeFileFingerprint(effectiveBook)
      ) : null;
      const targetStartPage = initialPage && Number(initialPage) > 1 ? Number(initialPage) : savedPos?.pageNumber || Number(initialPage) || 1;
      const validInit = Math.min(Math.max(1, targetStartPage), count);
      setCurrentPage(validInit);
      setScrollTriggerPage({ page: validInit, seq: Date.now() });
      if (savedPos && Number(savedPos.pageNumber) === validInit) {
        intelligentAudioEngine.restoreSavedPosition(savedPos);
      }
      extractRealPdfOutline(doc).then((outline) => {
        if (Array.isArray(outline) && outline.length > 0) {
          setRealPdfOutline(outline);
        }
      }).catch(() => {
      });
    } catch (err) {
      setError(err?.message || t.readerLoadError || t.pdfErrOpenFailed);
    } finally {
      setLoading(false);
    }
  }, [
    pdfUrl,
    bookId,
    effectiveBook?.title,
    effectiveBook?.pages_count,
    effectiveBook?.page_count,
    initialPage,
    t.noPdf,
    t.readerLoadError
  ]);
  reactExports.useEffect(() => {
    initPdf();
  }, [initPdf]);
  const ensurePageExtracted = reactExports.useCallback(
    async (targetPageNumber = currentPage, forceOcrOrOptions = false, options = {}) => {
      if (!pdfDoc && !effectiveBook?.structured_pages) return null;
      const forceOcr = typeof forceOcrOrOptions === "boolean" ? forceOcrOrOptions : Boolean(forceOcrOrOptions?.forceOcr);
      const resolvedOptions = typeof forceOcrOrOptions === "object" && forceOcrOrOptions !== null ? forceOcrOrOptions : options;
      const isBackground = Boolean(resolvedOptions?.background);
      if (!forceOcr && pageDataMapRef.current?.[targetPageNumber]) {
        return pageDataMapRef.current[targetPageNumber];
      }
      if (!isBackground) {
        setIsRunningOcr(true);
        intelligentAudioEngine.setExtractingPage(true);
      }
      try {
        const data = await extractAndProcessPdfPage({
          pdfDoc,
          pageNumber: targetPageNumber,
          bookId,
          autoOcrEnabled: isBackground ? false : readerSettings.autoOcrNastaliq !== false,
          forceOcr,
          reciterId: readerSettings.quranReciterId || "ar.saoodshuraym",
          bookMetadata: effectiveBook
        });
        if (!isBackground && targetPageNumber === currentPage) {
          setActivePageData(data);
        }
        if (data) {
          pageDataMapRef.current = {
            ...pageDataMapRef.current || {},
            [targetPageNumber]: data
          };
          setPageDataMap((prev) => ({ ...prev, [targetPageNumber]: data }));
        }
        return data;
      } catch (e) {
        console.warn("[DAR AL TAWHID Page Processor]:", e);
        return null;
      } finally {
        if (!isBackground) {
          setIsRunningOcr(false);
          intelligentAudioEngine.setExtractingPage(false);
        }
      }
    },
    [
      pdfDoc,
      currentPage,
      bookId,
      effectiveBook,
      readerSettings.autoOcrNastaliq,
      readerSettings.quranReciterId
    ]
  );
  const currentPageRef = reactExports.useRef(currentPage);
  currentPageRef.current = currentPage;
  const updateCurrentPage = reactExports.useCallback(
    (nextPage2, shouldScrollStream = true, isPassiveScroll = false) => {
      isPassiveScrollRef.current = Boolean(isPassiveScroll);
      const maxPage = totalPages > 0 ? totalPages : 999999;
      const clamped = Math.min(Math.max(1, Number(nextPage2) || 1), maxPage);
      const prevPage2 = currentPageRef.current;
      if (shouldScrollStream) {
        setScrollTriggerPage({ page: clamped, seq: Date.now() });
      }
      if (clamped !== prevPage2) {
        currentPageRef.current = clamped;
        setCurrentPage(clamped);
        if (!isPassiveScroll) {
          const snap = intelligentAudioEngine.getSnapshot();
          if (snap.playerState === "playing" || snap.playerState === "loading") {
            if (!autoContinueNextPageRef.current) {
              autoContinueNextPageRef.current = {
                targetSentencePosition: "first",
                targetSegmentCategory: null
              };
            }
            intelligentAudioEngine.cancelCurrentAudioForPageTransition();
          }
        }
        onPageChange?.(clamped);
        saveReadingPosition(bookId, {
          bookId,
          bookTitle: effectiveBook?.title || "",
          fileVersion: computeFileFingerprint(effectiveBook),
          pageNumber: clamped
        });
      }
    },
    [totalPages, onPageChange, bookId, effectiveBook]
  );
  const goToPage = reactExports.useCallback(
    (p) => updateCurrentPage(p, true, false),
    [updateCurrentPage]
  );
  const shouldExtractCurrentPage = Boolean(
    effectiveBook?.structured_pages || isAudioOpen || audioPlayerState === "playing" || audioPlayerState === "loading" || audioPlayerState === "paused"
  );
  reactExports.useEffect(() => {
    if (!pdfDoc && !effectiveBook?.structured_pages) return;
    if (!shouldExtractCurrentPage) return;
    let cancelled = false;
    let idleTimerId = null;
    let startRafId = null;
    const isPassive = isPassiveScrollRef.current;
    const processCurrentPage = async () => {
      const cachedInMemory = pageDataMapRef.current?.[currentPage];
      const onRequestPageTurnHandler = (targetPage, opts) => {
        if (opts?.autoContinueAudio) {
          autoContinueNextPageRef.current = {
            targetSentencePosition: opts.targetSentencePosition || "first",
            targetSegmentCategory: opts.targetSegmentCategory || null
          };
        }
        goToPage(targetPage);
      };
      const onEnsurePageExtractedHandler = async (pageNum, opts = {}) => {
        return await ensurePageExtracted(pageNum || currentPage, false, opts);
      };
      if (!cachedInMemory) {
        setIsRunningOcr(true);
        intelligentAudioEngine.setContext({
          book: effectiveBook,
          pageNumber: currentPage,
          totalPages: totalPages || effectiveBook?.pages_count || effectiveBook?.page_count || 1,
          isExtractingPage: true,
          isPassiveScroll: isPassive,
          onRequestPageTurn: onRequestPageTurnHandler,
          onEnsurePageExtracted: onEnsurePageExtractedHandler
        });
      }
      try {
        const data = cachedInMemory || await extractAndProcessPdfPage({
          pdfDoc,
          pageNumber: currentPage,
          bookId,
          autoOcrEnabled: readerSettings.autoOcrNastaliq !== false,
          forceOcr: false,
          reciterId: readerSettings.quranReciterId || "ar.saoodshuraym",
          bookMetadata: effectiveBook
        });
        if (cancelled) return;
        setActivePageData(data);
        if (data && !cachedInMemory) {
          setPageDataMap((prev) => ({ ...prev, [currentPage]: data }));
        }
        const nextP = currentPage + 1;
        if (pdfDoc && nextP >= 1 && nextP <= (totalPages || 9999) && !pageDataMapRef.current?.[nextP]) {
          idleTimerId = setTimeout(() => {
            if (cancelled) return;
            extractAndProcessPdfPage({
              pdfDoc,
              pageNumber: nextP,
              bookId,
              autoOcrEnabled: false,
              forceOcr: false,
              reciterId: readerSettings.quranReciterId || "ar.saoodshuraym",
              bookMetadata: effectiveBook
            }).then((adjData) => {
              if (!cancelled && adjData) {
                setPageDataMap(
                  (prev) => prev[nextP] ? prev : { ...prev, [nextP]: adjData }
                );
              }
            }).catch(() => {
            });
          }, 550);
        }
        intelligentAudioEngine.setContext({
          book: effectiveBook,
          pageNumber: currentPage,
          totalPages: totalPages || effectiveBook?.pages_count || effectiveBook?.page_count || 1,
          pageData: data,
          isExtractingPage: false,
          isPassiveScroll: isPassive,
          onRequestPageTurn: onRequestPageTurnHandler,
          onEnsurePageExtracted: onEnsurePageExtractedHandler
        });
        if (autoContinueNextPageRef.current) {
          const navOpts = autoContinueNextPageRef.current;
          autoContinueNextPageRef.current = null;
          const sents = data?.sentences || [];
          let targetIdx = navOpts?.targetSentencePosition === "last" && sents.length > 0 ? sents.length - 1 : 0;
          if (navOpts?.targetSegmentCategory && sents.length > 0) {
            const cat = navOpts.targetSegmentCategory;
            const matchFn = (s) => {
              if (!s) return false;
              if (cat === "quran") return s.segmentType === "quran";
              if (cat === "hadith") {
                return s.segmentType === "hadith" || s.segmentType === "dua" || s.segmentType === "arabic_quote";
              }
              return s.segmentType === "urdu_body" || s.segmentType === "heading";
            };
            const foundIdx = navOpts.targetSentencePosition === "last" ? [...sents].reverse().findIndex(matchFn) : sents.findIndex(matchFn);
            if (foundIdx >= 0) {
              targetIdx = navOpts.targetSentencePosition === "last" ? sents.length - 1 - foundIdx : foundIdx;
            }
          }
          intelligentAudioEngine.playFrom({ sentenceIndex: targetIdx, wordIndex: 0 });
        }
      } catch (e) {
        console.warn("[DAR AL TAWHID Page Processor]:", e);
      } finally {
        if (!cancelled) {
          setIsRunningOcr(false);
          intelligentAudioEngine.setExtractingPage(false);
        }
      }
    };
    startRafId = requestAnimationFrame(() => {
      if (!cancelled) processCurrentPage();
    });
    return () => {
      cancelled = true;
      if (startRafId) cancelAnimationFrame(startRafId);
      if (idleTimerId) clearTimeout(idleTimerId);
    };
  }, [
    pdfDoc,
    currentPage,
    bookId,
    effectiveBook,
    totalPages,
    shouldExtractCurrentPage,
    readerSettings.autoOcrNastaliq,
    readerSettings.quranReciterId,
    ensurePageExtracted,
    goToPage
  ]);
  const handleRunOcrRefresh = reactExports.useCallback(async () => {
    if (!pdfDoc) return;
    const freshData = await ensurePageExtracted(currentPage, true);
    if (freshData) {
      intelligentAudioEngine.setContext({
        book: effectiveBook,
        pageNumber: currentPage,
        totalPages,
        pageData: freshData,
        isExtractingPage: false
      });
    }
  }, [pdfDoc, currentPage, effectiveBook, totalPages, ensurePageExtracted]);
  const syncAnnotationMeta = reactExports.useCallback(() => {
    const list = loadPageAnnotations(bookId, currentPage);
    setPageAnnotationCount(list.length);
    setCanRedoAnnot(canRedoPageAnnotation(bookId, currentPage));
  }, [bookId, currentPage]);
  reactExports.useEffect(() => {
    syncAnnotationMeta();
  }, [syncAnnotationMeta, isAnnotationActive, annotationRevision]);
  const nextPage = reactExports.useCallback(() => {
    const step = viewMode === "spread" ? 2 : 1;
    const maxPage = totalPages > 0 ? totalPages : currentPage + step;
    const clamped = Math.min(maxPage, currentPage + step);
    updateCurrentPage(clamped, true, false);
  }, [viewMode, totalPages, currentPage, updateCurrentPage]);
  const prevPage = reactExports.useCallback(() => {
    const step = viewMode === "spread" ? 2 : 1;
    const clamped = Math.max(1, currentPage - step);
    updateCurrentPage(clamped, true, false);
  }, [viewMode, currentPage, updateCurrentPage]);
  const handleUpdateReaderSettings = reactExports.useCallback((partial) => {
    const updated = saveReaderSettings(partial);
    setReaderSettings(updated);
    if (partial.defaultSpeed) {
      intelligentAudioEngine.setPlaybackRate(partial.defaultSpeed);
    }
    if (partial.volume !== void 0) {
      intelligentAudioEngine.setVolume(partial.volume);
    }
  }, []);
  const handleChangeTheme = (newTheme) => {
    setTheme(newTheme);
    try {
      localStorage.setItem("dau_reader_theme", newTheme);
    } catch {
    }
  };
  const handleSelectFitMode = (newFit) => {
    setFitMode(newFit);
    setZoom(1);
    try {
      localStorage.setItem("dau_reader_fitmode", newFit);
    } catch {
    }
  };
  const handleSelectViewMode = reactExports.useCallback(
    (nextMode) => {
      const resolved = nextMode === "single" ? "single" : "vertical";
      setViewModeState(resolved);
      try {
        localStorage.setItem("dau_reader_viewmode", resolved);
      } catch {
      }
      setScrollTriggerPage({ page: currentPage, seq: Date.now() });
    },
    [currentPage]
  );
  const isCurrentBookmarked = bookmarks.some(
    (b) => (typeof b === "number" ? b : b.page) === currentPage
  );
  const toggleBookmark = reactExports.useCallback(() => {
    setBookmarks((prev) => {
      const exists = prev.some(
        (b) => (typeof b === "number" ? b : b.page) === currentPageRef.current
      );
      let updated;
      if (exists) {
        updated = prev.filter(
          (b) => (typeof b === "number" ? b : b.page) !== currentPageRef.current
        );
      } else {
        updated = [
          ...prev,
          {
            page: currentPageRef.current,
            label: `${t.pageNo || "ص"} ${currentPageRef.current}`,
            timestamp: Date.now()
          }
        ].sort((a, b) => (a.page || a) - (b.page || b));
      }
      try {
        localStorage.setItem(`dau_bookmarks_${bookId}`, JSON.stringify(updated));
      } catch {
      }
      return updated;
    });
  }, [bookId, t.pageNo]);
  const removeBookmark = reactExports.useCallback(
    (page) => {
      setBookmarks((prev) => {
        const updated = prev.filter(
          (b) => (typeof b === "number" ? b : b.page) !== page
        );
        try {
          localStorage.setItem(`dau_bookmarks_${bookId}`, JSON.stringify(updated));
        } catch {
        }
        return updated;
      });
    },
    [bookId]
  );
  const toggleFullscreen = reactExports.useCallback(() => {
    const el = viewerRootRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {
      });
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {
      });
      setIsFullscreen(false);
    }
  }, []);
  const handleUndoAnnotation = reactExports.useCallback(() => {
    if (undoPageAnnotation(bookId, currentPageRef.current)) {
      setAnnotationRevision((r) => r + 1);
      syncAnnotationMeta();
    }
  }, [bookId, syncAnnotationMeta]);
  const handleRedoAnnotation = reactExports.useCallback(() => {
    if (redoPageAnnotation(bookId, currentPageRef.current)) {
      setAnnotationRevision((r) => r + 1);
      syncAnnotationMeta();
    }
  }, [bookId, syncAnnotationMeta]);
  const handleClearPageAnnotations = reactExports.useCallback(() => {
    if (clearPageAnnotations(bookId, currentPageRef.current)) {
      setAnnotationRevision((r) => r + 1);
      syncAnnotationMeta();
    }
  }, [bookId, syncAnnotationMeta]);
  const handleSearchChange = async (q) => {
    setSearchQuery(q);
    const trimmed = q.trim();
    if (!trimmed || !pdfDoc || trimmed.length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }
    const runId = ++searchAbortRef.current;
    setIsSearching(true);
    const matches = [];
    const maxPagesToScan = Math.min(totalPages, 250);
    for (let p = 1; p <= maxPagesToScan; p++) {
      if (searchAbortRef.current !== runId) return;
      const text = await extractPageText(pdfDoc, p);
      if (text && text.toLowerCase().includes(trimmed.toLowerCase())) {
        const idx = text.toLowerCase().indexOf(trimmed.toLowerCase());
        const start = Math.max(0, idx - 35);
        const end = Math.min(text.length, idx + trimmed.length + 45);
        const snippet = (start > 0 ? "..." : "") + text.slice(start, end) + (end < text.length ? "..." : "");
        matches.push({ page: p, snippet });
        if (matches.length >= 40) break;
      }
    }
    if (searchAbortRef.current === runId) {
      setSearchResults(matches);
      setIsSearching(false);
    }
  };
  reactExports.useEffect(() => {
    const onKeyDown = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT")
        return;
      if (e.key === "ArrowLeft") nextPage();
      else if (e.key === "ArrowRight") prevPage();
      else if (e.key === "+" || e.key === "=")
        setZoom((z) => Math.min(2.5, +(z + 0.15).toFixed(2)));
      else if (e.key === "-")
        setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [nextPage, prevPage]);
  const handleTouchStart = (e) => {
    if (isAnnotationActive && annotationTool !== "pan" || viewMode === "vertical" || zoom > 1.15 || e.touches.length !== 1)
      return;
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };
  const handleTouchEnd = (e) => {
    if (isAnnotationActive && annotationTool !== "pan" || viewMode === "vertical" || touchStartX.current === null || e.changedTouches.length !== 1)
      return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    const dy = e.changedTouches[0].clientY - touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      if (dx > 0) nextPage();
      else prevPage();
    } else if (Math.abs(dy) > 70 && Math.abs(dy) > Math.abs(dx) * 1.35) {
      if (dy < 0) nextPage();
      else prevPage();
    }
  };
  const togglePanel = reactExports.useCallback((panelName) => {
    setActivePanel((prev) => prev === panelName ? null : panelName);
  }, []);
  const handleVisiblePageChange = reactExports.useCallback(
    (p) => updateCurrentPage(p, false, true),
    [updateCurrentPage]
  );
  const handleToggleViewMode = reactExports.useCallback(() => {
    handleSelectViewMode(viewMode === "vertical" ? "single" : "vertical");
  }, [viewMode, handleSelectViewMode]);
  const handleToggleAnnotation = reactExports.useCallback(() => {
    setIsAnnotationActive((v) => !v);
  }, []);
  const handleCloseAnnotation = reactExports.useCallback(() => {
    setIsAnnotationActive(false);
  }, []);
  const handleToggleAudioOpen = reactExports.useCallback(() => {
    const next = !isAudioOpenRef.current;
    setIsAudioOpen(next);
    const snap = intelligentAudioEngine.getSnapshot();
    if (!next) {
      if (snap.playerState === "playing" || snap.playerState === "loading") {
        intelligentAudioEngine.pause("immediate");
      }
      return;
    }
    const hasCachedPage = Boolean(pageDataMapRef.current?.[currentPageRef.current]);
    if (snap.playerState !== "playing") {
      if (hasCachedPage) {
        requestAnimationFrame(() => {
          const latestSnap = intelligentAudioEngine.getSnapshot();
          if (isAudioOpenRef.current && latestSnap.playerState !== "playing") {
            intelligentAudioEngine.playFrom({
              sentenceIndex: latestSnap.sentenceIndex || 0,
              wordIndex: latestSnap.wordIndex || 0
            });
          }
        });
      } else {
        autoContinueNextPageRef.current = {
          targetSentencePosition: "first",
          targetSegmentCategory: null
        };
      }
    }
  }, []);
  const handleCloseAudio = reactExports.useCallback(() => {
    intelligentAudioEngine.pause("immediate");
    setIsAudioOpen(false);
  }, []);
  const handleAudioPlay = reactExports.useCallback((opts) => {
    intelligentAudioEngine.playFrom(opts);
  }, []);
  const handleAudioPause = reactExports.useCallback(() => {
    intelligentAudioEngine.pause("immediate");
  }, []);
  const handleAudioStop = reactExports.useCallback(() => {
    intelligentAudioEngine.stop();
  }, []);
  const handleAudioPrev = reactExports.useCallback(() => {
    intelligentAudioEngine.prevSentence();
  }, []);
  const handleAudioNext = reactExports.useCallback(() => {
    intelligentAudioEngine.nextSentence();
  }, []);
  const handleAudioChangeSpeed = reactExports.useCallback(
    (spd) => {
      intelligentAudioEngine.setPlaybackRate(spd);
      handleUpdateReaderSettings({ defaultSpeed: spd });
    },
    [handleUpdateReaderSettings]
  );
  const handleZoomIn = reactExports.useCallback(() => {
    setZoom((z) => Math.min(2.5, +(z + 0.15).toFixed(2)));
  }, []);
  const handleZoomOut = reactExports.useCallback(() => {
    setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)));
  }, []);
  const handleResetZoom = reactExports.useCallback(() => {
    setZoom(1);
  }, []);
  const handleOpenGoTo = reactExports.useCallback(() => {
    setGoToInput(String(currentPageRef.current));
    togglePanel("goto");
  }, [togglePanel]);
  const handleSelectWordOnPage = reactExports.useCallback(
    (sIdx, wIdx, clickedPageNum, clickedPageData) => {
      setIsAudioOpen(true);
      if (clickedPageNum && Number(clickedPageNum) !== Number(currentPageRef.current)) {
        updateCurrentPage(Number(clickedPageNum), false);
      }
      const targetData = clickedPageData || (clickedPageNum ? pageDataMapRef.current?.[clickedPageNum] : null) || activePageData;
      if (targetData) {
        setActivePageData(targetData);
        intelligentAudioEngine.setContext({
          book: effectiveBook,
          pageNumber: Number(clickedPageNum || currentPageRef.current),
          totalPages: totalPages || effectiveBook?.pages_count || effectiveBook?.page_count || 1,
          pageData: targetData,
          isExtractingPage: false,
          onRequestPageTurn: (targetPage, opts) => {
            if (opts?.autoContinueAudio) {
              autoContinueNextPageRef.current = {
                targetSentencePosition: opts.targetSentencePosition || "first",
                targetSegmentCategory: opts.targetSegmentCategory || null
              };
            }
            goToPage(targetPage);
          },
          onEnsurePageExtracted: async (pageNum) => {
            return await ensurePageExtracted(pageNum || currentPageRef.current, false);
          }
        });
      }
      intelligentAudioEngine.playFrom({
        sentenceIndex: sIdx,
        wordIndex: wIdx
      });
    },
    [
      updateCurrentPage,
      activePageData,
      effectiveBook,
      totalPages,
      goToPage,
      ensurePageExtracted
    ]
  );
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "div",
    {
      ref: viewerRootRef,
      dir: t.dir || "rtl",
      className: "fixed inset-0 flex flex-col overflow-hidden select-none z-50",
      style: {
        backgroundColor: themeCfg.bg,
        color: themeCfg.text
      },
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          TopHeaderBar,
          {
            title: effectiveBook?.title,
            themeCfg,
            currentPage,
            totalPages,
            isBookmarked: isCurrentBookmarked,
            activePanel,
            onBack,
            onTogglePanel: togglePanel,
            onToggleBookmark: toggleBookmark
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsxs(
          "div",
          {
            className: "relative flex-1 min-h-0 flex flex-col items-center justify-center overflow-hidden",
            style: {
              filter: brightness < 100 ? `brightness(${brightness}%)` : void 0
            },
            onTouchStart: handleTouchStart,
            onTouchEnd: handleTouchEnd,
            children: [
              loading ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-col items-center justify-center gap-3 p-6", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "w-9 h-9 animate-spin text-emerald-600" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs font-bold opacity-80", children: t.readerLoading || "جاري تحميل الكتاب..." })
              ] }) : error ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "max-w-sm mx-4 p-5 rounded-2xl border border-red-500/20 bg-red-500/5 text-center space-y-3", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(CircleAlert, { className: "w-10 h-10 text-red-500 mx-auto" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { className: "font-bold text-sm", children: error }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs(
                  "button",
                  {
                    type: "button",
                    onClick: initPdf,
                    className: "inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 transition-colors cursor-pointer",
                    children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsx(RotateCcw, { className: "w-3.5 h-3.5" }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.readerRetry || "إعادة المحاولة" })
                    ]
                  }
                )
              ] }) : viewMode === "vertical" ? /* @__PURE__ */ jsxRuntimeExports.jsx(
                VerticalPageStream$1,
                {
                  pdfDoc,
                  totalPages,
                  currentPage,
                  onVisiblePageChange: handleVisiblePageChange,
                  zoom,
                  fitMode,
                  theme,
                  themeCfg,
                  isAnnotationActive,
                  annotationTool,
                  annotationColor,
                  annotationStrokeWidth,
                  annotationRevision,
                  onAnnotationChange: syncAnnotationMeta,
                  bookId,
                  scrollTriggerPage,
                  activePageData,
                  pageDataMap,
                  isAudioOpen,
                  wordHighlightEnabled: readerSettings.wordHighlightEnabled !== false,
                  sentenceHighlightEnabled: readerSettings.sentenceHighlightEnabled !== false,
                  highlightColorId: readerSettings.highlightColorId || "cyan",
                  onSelectSentenceOrWord: handleSelectWordOnPage
                }
              ) : (
                /* Single Page View - Responsive across mobile, tablet, and desktop */
                /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-full h-full overflow-auto flex items-start justify-center p-1 sm:p-3", children: /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex items-center justify-center gap-3 my-auto max-w-full", children: /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "relative inline-block shadow-xl rounded-lg overflow-hidden max-w-full", children: /* @__PURE__ */ jsxRuntimeExports.jsxs(
                  PdfPageRenderer$1,
                  {
                    pdfDoc,
                    pageNumber: currentPage,
                    zoom,
                    fitMode,
                    theme,
                    themeFilter: themeCfg.pageFilter,
                    themeBg: themeCfg.pageBg,
                    children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsx(
                        SmartWordHighlightLayer$1,
                        {
                          pageData: activePageData,
                          pageNumber: currentPage,
                          isAudioOpen,
                          wordHighlightEnabled: readerSettings.wordHighlightEnabled !== false,
                          sentenceHighlightEnabled: readerSettings.sentenceHighlightEnabled !== false,
                          highlightColorId: readerSettings.highlightColorId || "cyan",
                          isAnnotationActive,
                          onSelectSentenceOrWord: handleSelectWordOnPage
                        }
                      ),
                      /* @__PURE__ */ jsxRuntimeExports.jsx(
                        PageAnnotationLayer,
                        {
                          bookId,
                          pageNumber: currentPage,
                          active: isAnnotationActive,
                          tool: annotationTool,
                          color: annotationColor,
                          size: annotationStrokeWidth,
                          theme,
                          revision: annotationRevision,
                          onAnnotationChange: syncAnnotationMeta
                        }
                      )
                    ]
                  }
                ) }) }) })
              ),
              activePanel === "toc" && /* @__PURE__ */ jsxRuntimeExports.jsx(
                TocPanel,
                {
                  show: true,
                  isRTL: true,
                  darkMode: theme === "dark" || theme === "dusk",
                  theme,
                  outline: realPdfOutline.length > 0 ? realPdfOutline : (effectiveBook?.table_of_contents || []).map((it) => ({
                    title: it.title,
                    pageNumber: it.page || it.pageNumber,
                    items: []
                  })),
                  totalPages,
                  currentPage,
                  bookmarks: bookmarks.map(
                    (b) => typeof b === "number" ? b : b.page
                  ),
                  onClose: () => setActivePanel(null),
                  onPageClick: (p) => {
                    goToPage(p);
                    setActivePanel(null);
                  },
                  onToggleBookmark: toggleBookmark,
                  onRemoveBookmark: removeBookmark
                }
              ),
              activePanel === "search" && /* @__PURE__ */ jsxRuntimeExports.jsxs(
                "div",
                {
                  dir: t.dir || "rtl",
                  className: "absolute top-2 right-2 sm:right-4 w-80 sm:w-96 max-w-[94vw] max-h-[75vh] flex flex-col rounded-2xl border shadow-2xl z-40 overflow-hidden",
                  style: {
                    backgroundColor: themeCfg.toolbar,
                    borderColor: themeCfg.border,
                    color: themeCfg.text
                  },
                  children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-3 border-b border-current/10 flex items-center justify-between gap-2", children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsx(
                        "input",
                        {
                          type: "text",
                          value: searchQuery,
                          onChange: (e) => handleSearchChange(e.target.value),
                          placeholder: t.idxSearchPlaceholder || "ابحث في الكتاب...",
                          autoFocus: true,
                          className: "flex-1 px-3 py-1.5 rounded-xl border border-emerald-600 bg-transparent text-xs font-medium focus:outline-none"
                        }
                      ),
                      /* @__PURE__ */ jsxRuntimeExports.jsx(
                        "button",
                        {
                          type: "button",
                          onClick: () => setActivePanel(null),
                          className: "p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10",
                          children: /* @__PURE__ */ jsxRuntimeExports.jsx(X, { className: "w-4 h-4" })
                        }
                      )
                    ] }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex-1 overflow-y-auto p-3 space-y-2", children: isSearching ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "text-xs opacity-70 py-4 text-center", children: t.searchingPages || "جاري البحث في صفحات الكتاب..." }) : searchResults.length > 0 ? searchResults.map((res, idx) => /* @__PURE__ */ jsxRuntimeExports.jsxs(
                      "button",
                      {
                        type: "button",
                        onClick: () => {
                          goToPage(res.page);
                          setActivePanel(null);
                        },
                        className: "w-full text-start p-2.5 rounded-xl border border-current/10 hover:border-emerald-600 transition-colors space-y-1",
                        children: [
                          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "text-[11px] font-bold text-emerald-600", children: [
                            t.pageNo || "ص",
                            " ",
                            res.page
                          ] }),
                          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "text-xs opacity-85 line-clamp-2", children: res.snippet })
                        ]
                      },
                      `sr-${idx}`
                    )) : searchQuery.trim().length >= 2 ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "text-xs opacity-60 py-4 text-center", children: t.noResults || "لا توجد نتائج" }) : /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "text-xs opacity-60 py-4 text-center", children: t.idxSearchPlaceholder || "ابحث في الكتاب..." }) })
                  ]
                }
              ),
              activePanel === "settings" && /* @__PURE__ */ jsxRuntimeExports.jsx(
                ThemeComfortPanel,
                {
                  show: true,
                  theme,
                  onSelectTheme: handleChangeTheme,
                  fitMode,
                  onSelectFitMode: handleSelectFitMode,
                  viewMode,
                  onSelectViewMode: handleSelectViewMode,
                  brightness,
                  onChangeBrightness: setBrightness,
                  onClose: () => setActivePanel(null)
                }
              ),
              activePanel === "goto" && /* @__PURE__ */ jsxRuntimeExports.jsx(
                GoToPanel,
                {
                  show: true,
                  value: goToInput,
                  setValue: setGoToInput,
                  totalPages: totalPages || 1,
                  darkMode: theme === "dark" || theme === "dusk",
                  theme,
                  onGo: () => {
                    const num = parseInt(goToInput, 10);
                    if (!isNaN(num) && num >= 1 && num <= (totalPages || 1)) {
                      goToPage(num);
                      setGoToInput("");
                      setActivePanel(null);
                    }
                  },
                  onClose: () => setActivePanel(null)
                }
              )
            ]
          }
        ),
        isAnnotationActive && /* @__PURE__ */ jsxRuntimeExports.jsx(
          AnnotationDock,
          {
            activeTool: annotationTool,
            onSelectTool: setAnnotationTool,
            activeColor: annotationColor,
            onSelectColor: setAnnotationColor,
            strokeWidth: annotationStrokeWidth,
            onChangeStrokeWidth: setAnnotationStrokeWidth,
            onUndo: handleUndoAnnotation,
            onRedo: handleRedoAnnotation,
            canRedo: canRedoAnnot,
            onClearPage: handleClearPageAnnotations,
            hasAnnotations: pageAnnotationCount > 0,
            onClose: handleCloseAnnotation
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          IntelligentAudioPlayer$1,
          {
            pageData: activePageData,
            readerSettings,
            isOpen: isAudioOpen,
            onClose: handleCloseAudio,
            onPlay: handleAudioPlay,
            onPause: handleAudioPause,
            onStop: handleAudioStop,
            onPrevSentence: handleAudioPrev,
            onNextSentence: handleAudioNext,
            onChangeSpeed: handleAudioChangeSpeed,
            onUpdateSettings: handleUpdateReaderSettings,
            onRetryExtract: handleRunOcrRefresh,
            isRunningOcr
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          BottomControlBar,
          {
            currentPage,
            totalPages,
            zoom,
            themeCfg,
            isFullscreen,
            viewMode,
            onToggleViewMode: handleToggleViewMode,
            isAudioOpen,
            onToggleAudioOpen: handleToggleAudioOpen,
            onPrevPage: prevPage,
            onNextPage: nextPage,
            onOpenGoTo: handleOpenGoTo,
            onZoomIn: handleZoomIn,
            onZoomOut: handleZoomOut,
            onResetZoom: handleResetZoom,
            onToggleFullscreen: toggleFullscreen,
            onToggleAnnotation: handleToggleAnnotation,
            isAnnotationActive,
            audioPlayerState
          }
        )
      ]
    }
  );
}
function ReadBook() {
  const { id: paramId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const id = paramId || searchParams.get("id");
  const t = useT();
  const [book, setBook] = reactExports.useState(null);
  const [loading, setLoading] = reactExports.useState(true);
  const [isWindowBlurred, setIsWindowBlurred] = reactExports.useState(false);
  reactExports.useEffect(() => {
    let active = true;
    const loadBook = async () => {
      setLoading(true);
      try {
        const b = await getBook(id);
        if (active && b) setBook(b);
      } catch {
      }
      if (active) setLoading(false);
    };
    loadBook();
    return () => {
      active = false;
    };
  }, [id]);
  reactExports.useEffect(() => {
    const nav = document.getElementById("bottom-nav");
    if (nav) nav.style.transform = "translateY(100%)";
    return () => {
      if (nav) nav.style.transform = "translateY(0)";
    };
  }, []);
  reactExports.useEffect(() => {
    const isTouchDevice = typeof window !== "undefined" && ("ontouchstart" in window || navigator.maxTouchPoints > 0);
    const handleBlur = () => {
      if (!isTouchDevice) setIsWindowBlurred(true);
    };
    const handleFocus = () => setIsWindowBlurred(false);
    const handleVisibility = () => {
      if (document.hidden) setIsWindowBlurred(true);
      else setIsWindowBlurred(false);
    };
    const handleKeyDown = (e) => {
      if (e.key === "PrintScreen" || e.keyCode === 44) {
        setIsWindowBlurred(true);
        try {
          if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText("");
          }
        } catch {
        }
        setTimeout(() => setIsWindowBlurred(false), 2e3);
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        e.stopPropagation();
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        e.stopPropagation();
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && ["3", "4", "5"].includes(e.key)) {
        setIsWindowBlurred(true);
        setTimeout(() => setIsWindowBlurred(false), 1500);
      }
    };
    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, []);
  if (loading) {
    return /* @__PURE__ */ jsxRuntimeExports.jsx(PageLogoLoader, {});
  }
  if (!book) {
    return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "text-center py-20 px-4", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(BookOpen, { className: "w-14 h-14 text-slate-400 mx-auto mb-4" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { className: "text-base font-bold mb-2", children: t.noPdf || "لم يتم العثور على الكتاب المطلوب" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx(
        Link,
        {
          to: "/books",
          className: "inline-flex items-center justify-center px-4 py-2 rounded-xl bg-[#155E75] text-white text-xs font-bold hover:bg-[#0891B2] transition-colors",
          children: t.backToLib || "العودة إلى المكتبة"
        }
      )
    ] });
  }
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "div",
    {
      "data-book-reader": true,
      className: "fixed inset-0 z-50 flex flex-col bg-[#F8FAFC] dark:bg-[#0F172A] select-none",
      onPointerDown: () => {
        if (isWindowBlurred) setIsWindowBlurred(false);
      },
      onTouchStart: () => {
        if (isWindowBlurred) setIsWindowBlurred(false);
      },
      onContextMenu: (e) => e.preventDefault(),
      onCopy: (e) => e.preventDefault(),
      onDragStart: (e) => e.preventDefault(),
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("style", { children: `
        @media print {
          body, html, [data-book-reader], #root {
            display: none !important;
            visibility: hidden !important;
          }
        }
        [data-book-reader] {
          -webkit-touch-callout: none;
          -webkit-user-select: none;
          user-select: none;
        }
      ` }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex-1 overflow-hidden relative", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            ProBookViewer,
            {
              book,
              pdfUrl: book.pdf_url || book.file_url || book.url,
              title: book.title,
              bookId: book.id,
              initialOutline: book.toc || book.table_of_contents,
              onBack: () => navigate(book?.id ? `/book/${book.id}` : "/books"),
              t
            }
          ),
          isWindowBlurred && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "absolute inset-0 z-50 bg-[#F8FAFC]/95 dark:bg-[#0F172A]/95 backdrop-blur-xl flex flex-col items-center justify-center p-6 text-center select-none pointer-events-none transition-opacity", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-12 h-12 rounded-2xl bg-[#155E75]/10 flex items-center justify-center mb-3", children: /* @__PURE__ */ jsxRuntimeExports.jsx(ShieldCheck, { className: "w-6 h-6 text-[#155E75] dark:text-[#A5F3FC]" }) }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC] max-w-sm", children: t.contentProtectedNotice || "المحتوى محمي داخل قارئ DAR AL TAWHID" })
          ] })
        ] })
      ]
    }
  );
}
export {
  ReadBook as default
};
