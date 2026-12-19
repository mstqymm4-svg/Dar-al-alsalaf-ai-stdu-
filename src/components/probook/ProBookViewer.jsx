import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Loader2, AlertCircle, RotateCcw, X, ChevronUp, ChevronDown } from "lucide-react";
import {
  loadPdfDocument,
  extractPageText,
  extractRealPdfOutline,
} from "@/lib/pdfLoader";
import PdfPageRenderer from "./PdfPageRenderer";
import PageAnnotationLayer, {
  loadPageAnnotations,
  undoPageAnnotation,
  redoPageAnnotation,
  canRedoPageAnnotation,
  clearPageAnnotations,
} from "./PageAnnotationLayer";
import VerticalPageStream from "./VerticalPageStream";
import {
  TopHeaderBar,
  BottomControlBar,
  AnnotationDock,
} from "./ViewerToolbar";
import {
  TocPanel,
  ThemeComfortPanel,
  GoToPanel,
} from "./ViewerPanels";
import SmartWordHighlightLayer from "./SmartWordHighlightLayer";
import IntelligentAudioPlayer from "./IntelligentAudioPlayer";
import { extractAndProcessPdfPage } from "@/lib/intelligentReader/textProcessor";
import { intelligentAudioEngine } from "@/lib/intelligentReader/audioEngine";
import {
  loadReaderSettings,
  saveReaderSettings,
} from "@/lib/intelligentReader/readerSettings";
import {
  loadReadingPosition,
  saveReadingPosition,
  computeFileFingerprint,
} from "@/lib/intelligentReader/positionManager";
import { useT } from "@/lib/i18n";

const READER_THEMES = {
  light: {
    id: "light",
    bg: "#F8FAFC",
    text: "#0F172A",
    toolbar: "#FFFFFF",
    border: "#E2E8F0",
    pageBg: "#FFFFFF",
    pageFilter: "none",
  },
  sepia: {
    id: "sepia",
    bg: "#F4ECD8",
    text: "#2C221E",
    toolbar: "#EFE5CD",
    border: "#DFD3B6",
    pageBg: "#FAF4E4",
    pageFilter: "sepia(0.28) contrast(0.98)",
  },
  dusk: {
    id: "dusk",
    bg: "#1A202B",
    text: "#E2E5EC",
    toolbar: "#181E29",
    border: "#2C3548",
    pageBg: "#1A202B",
    pageFilter: "invert(1) hue-rotate(180deg) contrast(0.83) brightness(0.93)",
  },
  dark: {
    id: "dark",
    bg: "#0F172A",
    text: "#F8FAFC",
    toolbar: "#11151E",
    border: "#1E293B",
    pageBg: "#12151C",
    pageFilter: "invert(1) hue-rotate(180deg) contrast(0.90) brightness(0.95)",
  },
};

const MAX_ZOOM = 4.0;
const MIN_ZOOM = 0.6;

function normalizeSearchWithMap(input) {
  const src = String(input || "");
  let normalized = "";
  const map = [];
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    // Skip Arabic diacritics & tatweel while keeping original character offsets mapped
    if (/[\u064B-\u065F\u0670\u0640]/.test(ch)) continue;
    let out = ch.toLowerCase();
    if (out === "أ" || out === "إ" || out === "آ" || out === "ٱ") out = "ا";
    else if (out === "ى") out = "ي";
    else if (out === "ة") out = "ه";
    normalized += out;
    map.push(i);
  }
  return { normalized, map };
}

function detectBookIsRtl(book, fallbackDir) {
  const lang = String(book?.language || book?.lang || "").trim().toLowerCase();
  if (/^(ar|ur|fa|ps|sd|he)/.test(lang)) return true;
  if (/^(en|fr|es|de|tr|id|ms|ru|zh)/.test(lang)) return false;
  const title = String(book?.title || "");
  if (/[\u0600-\u06FF\u0750-\u077F]/.test(title)) return true;
  if (/[a-zA-Z]{3,}/.test(title) && !/[\u0600-\u06FF]/.test(title)) return false;
  return (fallbackDir || "rtl") !== "ltr";
}

function isInteractiveViewerTarget(target) {
  if (!target || typeof target.closest !== "function") return false;
  return Boolean(
    target.closest(
      "[data-viewer-ui], button, input, textarea, select, a, [role='button'], [data-word-id]"
    )
  );
}

export default function ProBookViewer({
  book,
  pdfUrl: pdfUrlProp,
  title: titleProp,
  bookId: bookIdProp,
  initialOutline,
  onProgressChange,
  initialPage = 1,
  onPageChange,
  onBack,
}) {
  const t = useT();
  const bookId = book?.id || bookIdProp || "default_book";
  const pdfUrl =
    book?.pdf_url ||
    book?.file_url ||
    book?.url ||
    pdfUrlProp ||
    "";

  const effectiveBook = React.useMemo(
    () =>
      book
        ? { ...book, id: bookId, pdf_url: pdfUrl }
        : {
            id: bookId,
            title: titleProp || "",
            pdf_url: pdfUrl,
            toc: initialOutline || [],
          },
    [book, bookId, titleProp, pdfUrl, initialOutline]
  );

  const isBookRtl = useMemo(
    () => detectBookIsRtl(effectiveBook, t.dir),
    [effectiveBook, t.dir]
  );

  // PDF Document state
  const [pdfDoc, setPdfDoc] = useState(null);
  const [totalPages, setTotalPages] = useState(
    book?.pages_count || book?.page_count || 0
  );
  const [currentPage, setCurrentPage] = useState(initialPage || 1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [realPdfOutline, setRealPdfOutline] = useState(
    Array.isArray(initialOutline) && initialOutline.length > 0
      ? initialOutline
      : []
  );

  // Display & Layout Preferences
  const [readerSettings, setReaderSettings] = useState(() =>
    loadReaderSettings()
  );
  const [zoom, setZoom] = useState(1.0);
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem("dau_reader_theme") || "light";
    } catch {
      return "light";
    }
  });
  const [fitMode, setFitMode] = useState(() => {
    try {
      return localStorage.getItem("dau_reader_fitmode") || "width";
    } catch {
      return "width";
    }
  });
  const [viewMode, setViewModeState] = useState(() => {
    try {
      return localStorage.getItem("dau_reader_viewmode") || "vertical";
    } catch {
      return "vertical";
    }
  });
  const [brightness, setBrightness] = useState(100);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Panels & Drawers
  const [activePanel, setActivePanel] = useState(null); // null | "toc" | "search" | "settings" | "goto"
  const [goToInput, setGoToInput] = useState("");
  // Smart Reader bar is CLOSED by default — opens ONLY when user clicks the single Smart Reader button!
  const [isAudioOpen, setIsAudioOpen] = useState(false);

  // Bookmarks
  const [bookmarks, setBookmarks] = useState([]);

  // Pen & Annotation System
  const [isAnnotationActive, setIsAnnotationActive] = useState(false);
  const [annotationTool, setAnnotationTool] = useState("pen");
  const [annotationColor, setAnnotationColor] = useState("#EF4444");
  const [annotationStrokeWidth, setAnnotationStrokeWidth] = useState(4);
  const [pageAnnotationCount, setPageAnnotationCount] = useState(0);
  const [canRedoAnnot, setCanRedoAnnot] = useState(false);
  const [annotationRevision, setAnnotationRevision] = useState(0);

  // Intelligent Reader Page Extraction & Coarse Audio State (word ticks stay local in child overlays!)
  const [activePageData, setActivePageData] = useState(null);
  const [pageDataMap, setPageDataMap] = useState({});
  const [isRunningOcr, setIsRunningOcr] = useState(false);
  const [audioPlayerState, setAudioPlayerState] = useState(
    () => intelligentAudioEngine.getSnapshot().playerState || "idle"
  );

  // Search System
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1);
  const [isSearching, setIsSearching] = useState(false);
  const searchAbortRef = useRef(0);
  const searchDebounceRef = useRef(null);

  const putBoundedPageData = useCallback((pageNum, data) => {
    if (!data) return;
    setPageDataMap((prev) => {
      const next = { ...prev };
      delete next[pageNum];
      next[pageNum] = data;
      const keys = Object.keys(next);
      const MAX_CACHED_PAGE_DATA = 15;
      if (keys.length > MAX_CACHED_PAGE_DATA) {
        for (const k of keys.slice(0, keys.length - MAX_CACHED_PAGE_DATA)) {
          delete next[k];
        }
      }
      pageDataMapRef.current = next;
      return next;
    });
  }, []);

  const [scrollTriggerPage, setScrollTriggerPage] = useState(null);
  const [pageTransitionDir, setPageTransitionDir] = useState(0); // -1 | 0 | 1
  const viewerRootRef = useRef(null);
  const singlePageFrameRef = useRef(null);
  const viewportContentRef = useRef(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef({ x: 0, y: 0 });
  const gestureRef = useRef({
    pinching: false,
    panning: false,
    swiping: false,
    startDist: 0,
    startZoom: 1,
    liveZoom: 1,
    startPanX: 0,
    startPanY: 0,
    startX: 0,
    startY: 0,
    startTime: 0,
    lastTapTime: 0,
    lastTapX: 0,
    lastTapY: 0,
    rafId: null,
  });
  const flipLockRef = useRef(false);
  const flipTimerRef = useRef(null);
  const autoContinueNextPageRef = useRef(null);
  const pageDataMapRef = useRef(pageDataMap);
  const isPassiveScrollRef = useRef(false);
  const isAudioOpenRef = useRef(isAudioOpen);
  isAudioOpenRef.current = isAudioOpen;

  useEffect(() => {
    pageDataMapRef.current = pageDataMap;
  }, [pageDataMap]);

  useEffect(() => {
    return () => {
      if (flipTimerRef.current) clearTimeout(flipTimerRef.current);
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
      if (gestureRef.current.rafId) cancelAnimationFrame(gestureRef.current.rafId);
    };
  }, []);

  const themeCfg = READER_THEMES[theme] || READER_THEMES.light;

  // Keep parent ReadBook header progress badge synchronized
  useEffect(() => {
    onProgressChange?.({ currentPage, totalPages });
  }, [currentPage, totalPages, onProgressChange]);

  // Subscribe ONLY to coarse playerState transitions (never re-render ProBookViewer on word ticks!)
  useEffect(() => {
    const unsub = intelligentAudioEngine.subscribe((snap) => {
      const nextState = snap?.playerState || "idle";
      setAudioPlayerState((prev) => (prev === nextState ? prev : nextState));
    });
    return () => {
      unsub?.();
      try {
        const readerSettings = loadReaderSettings();
        const allowBgAudio =
          Boolean(readerSettings?.backgroundReadingEnabled) ||
          localStorage.getItem("dau_reader_bg_audio") === "1";
        if (!allowBgAudio) {
          intelligentAudioEngine.pause("immediate");
        }
      } catch {}
    };
  }, []);

  // Reset book-scoped UI state cleanly when bookId changes
  useEffect(() => {
    setRealPdfOutline(
      Array.isArray(initialOutline) && initialOutline.length > 0
        ? initialOutline
        : []
    );
    setActivePageData(null);
    setPageDataMap({});
    pageDataMapRef.current = {};
    ++searchAbortRef.current;
    setSearchQuery("");
    setSearchResults([]);
    setActiveSearchIndex(-1);
    setIsSearching(false);
    setIsAnnotationActive(false);
    setZoom(1.0);
    panRef.current = { x: 0, y: 0 };
    if (singlePageFrameRef.current) {
      singlePageFrameRef.current.style.transform = "";
    }
    try {
      const savedBm = localStorage.getItem(`dau_bookmarks_${bookId}`);
      if (savedBm) {
        const parsed = JSON.parse(savedBm);
        setBookmarks(Array.isArray(parsed) ? parsed : []);
      } else {
        setBookmarks([]);
      }
    } catch {
      setBookmarks([]);
    }
  }, [bookId]);

  // Load PDF Document
  const initPdf = useCallback(async () => {
    if (!pdfUrl && !bookId) {
      setError(t.noPdf || "لا يتوفر رابط ملف PDF لهذا الكتاب.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const doc = await loadPdfDocument(pdfUrl, {
        bookId,
        title: effectiveBook?.title,
      });
      setPdfDoc(doc);
      const count =
        doc.numPages ||
        effectiveBook?.pages_count ||
        effectiveBook?.page_count ||
        1;
      setTotalPages(count);
      const rememberPos = (() => {
        try {
          return localStorage.getItem("dau_remember_reading_pos") !== "0";
        } catch {
          return true;
        }
      })();
      const savedPos = rememberPos ? loadReadingPosition(bookId) : null;
      const targetStartPage =
        initialPage && Number(initialPage) > 1
          ? Number(initialPage)
          : savedPos?.pageNumber || Number(initialPage) || 1;
      const validInit = Math.min(Math.max(1, targetStartPage), count);
      currentPageRef.current = validInit;
      setCurrentPage(validInit);
      setScrollTriggerPage({ page: validInit, seq: Date.now() });

      if (savedPos && Number(savedPos.pageNumber) === validInit) {
        intelligentAudioEngine.restoreSavedPosition(savedPos);
      }

      extractRealPdfOutline(doc)
        .then((outline) => {
          if (Array.isArray(outline) && outline.length > 0) {
            setRealPdfOutline(outline);
          }
        })
        .catch(() => {});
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
    t.readerLoadError,
  ]);

  useEffect(() => {
    initPdf();
  }, [initPdf]);

  // Helper to run/ensure page extraction (with automatic OCR when needed, or silent background pre-extraction for next page)
  const ensurePageExtracted = useCallback(
    async (targetPageNumber = currentPage, forceOcrOrOptions = false, options = {}) => {
      if (!pdfDoc && !effectiveBook?.structured_pages) return null;
      const forceOcr =
        typeof forceOcrOrOptions === "boolean"
          ? forceOcrOrOptions
          : Boolean(forceOcrOrOptions?.forceOcr);
      const resolvedOptions =
        typeof forceOcrOrOptions === "object" && forceOcrOrOptions !== null
          ? forceOcrOrOptions
          : options;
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
          autoOcrEnabled: isBackground
            ? false
            : readerSettings.autoOcrNastaliq !== false,
          forceOcr,
          reciterId: readerSettings.quranReciterId || "ar.saoodshuraym",
          bookMetadata: effectiveBook,
        });
        if (!isBackground && targetPageNumber === currentPage) {
          setActivePageData(data);
        }
        if (data) {
          putBoundedPageData(targetPageNumber, data);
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
      readerSettings.quranReciterId,
    ]
  );

  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;

  // Persist page progress (all side effects run outside React state updaters)
  const updateCurrentPage = useCallback(
    (nextPage, shouldScrollStream = true, isPassiveScroll = false) => {
      isPassiveScrollRef.current = Boolean(isPassiveScroll);
      const maxPage = totalPages > 0 ? totalPages : 999999;
      const clamped = Math.min(Math.max(1, Number(nextPage) || 1), maxPage);
      const prevPage = currentPageRef.current;

      if (shouldScrollStream) {
        setScrollTriggerPage({ page: clamped, seq: Date.now() });
      }

      if (clamped !== prevPage) {
        currentPageRef.current = clamped;
        setCurrentPage(clamped);

        // If this is an explicit user page turn (Next/Prev/GoTo/TOC) while audio is playing or loading,
        // cancel stale audio from the old page immediately and continue from sentence 0 of the new page.
        if (!isPassiveScroll) {
          const snap = intelligentAudioEngine.getSnapshot();
          if (snap.playerState === "playing" || snap.playerState === "loading") {
            if (!autoContinueNextPageRef.current) {
              autoContinueNextPageRef.current = {
                targetSentencePosition: "first",
                targetSegmentCategory: null,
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
          pageNumber: clamped,
        });
      }
    },
    [totalPages, onPageChange, bookId, effectiveBook]
  );

  const goToPage = useCallback(
    (p) => updateCurrentPage(p, true, false),
    [updateCurrentPage]
  );

  const shouldExtractCurrentPage = Boolean(
    effectiveBook?.structured_pages ||
      isAudioOpen ||
      audioPlayerState === "playing" ||
      audioPlayerState === "loading" ||
      audioPlayerState === "paused"
  );

  // Extract & process current page text when Smart Reader is opened or active
  useEffect(() => {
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
            targetSegmentCategory: opts.targetSegmentCategory || null,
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
          totalPages:
            totalPages ||
            effectiveBook?.pages_count ||
            effectiveBook?.page_count ||
            1,
          isExtractingPage: true,
          isPassiveScroll: isPassive,
          onRequestPageTurn: onRequestPageTurnHandler,
          onEnsurePageExtracted: onEnsurePageExtractedHandler,
        });
      }

      try {
        const data =
          cachedInMemory ||
          (await extractAndProcessPdfPage({
            pdfDoc,
            pageNumber: currentPage,
            bookId,
            autoOcrEnabled: readerSettings.autoOcrNastaliq !== false,
            forceOcr: false,
            reciterId: readerSettings.quranReciterId || "ar.saoodshuraym",
            bookMetadata: effectiveBook,
          }));
        if (cancelled) return;
        setActivePageData(data);
        if (data && !cachedInMemory) {
          putBoundedPageData(currentPage, data);
        }

        // Defer background-extraction of next page (currentPage + 1) so the main thread stays 60fps responsive
        const nextP = currentPage + 1;
        if (
          pdfDoc &&
          nextP >= 1 &&
          nextP <= (totalPages || 9999) &&
          !pageDataMapRef.current?.[nextP]
        ) {
          idleTimerId = setTimeout(() => {
            if (cancelled) return;
            extractAndProcessPdfPage({
              pdfDoc,
              pageNumber: nextP,
              bookId,
              autoOcrEnabled: false,
              forceOcr: false,
              reciterId: readerSettings.quranReciterId || "ar.saoodshuraym",
              bookMetadata: effectiveBook,
            })
              .then((adjData) => {
                if (!cancelled && adjData) {
                  putBoundedPageData(nextP, adjData);
                }
              })
              .catch(() => {});
          }, 550);
        }

        intelligentAudioEngine.setContext({
          book: effectiveBook,
          pageNumber: currentPage,
          totalPages:
            totalPages ||
            effectiveBook?.pages_count ||
            effectiveBook?.page_count ||
            1,
          pageData: data,
          isExtractingPage: false,
          isPassiveScroll: isPassive,
          onRequestPageTurn: onRequestPageTurnHandler,
          onEnsurePageExtracted: onEnsurePageExtractedHandler,
        });

        if (autoContinueNextPageRef.current) {
          const navOpts = autoContinueNextPageRef.current;
          autoContinueNextPageRef.current = null;
          const sents = data?.sentences || [];
          let targetIdx =
            navOpts?.targetSentencePosition === "last" && sents.length > 0
              ? sents.length - 1
              : 0;
          if (navOpts?.targetSegmentCategory && sents.length > 0) {
            const cat = navOpts.targetSegmentCategory;
            const matchFn = (s) => {
              if (!s) return false;
              if (cat === "quran") return s.segmentType === "quran";
              if (cat === "hadith") {
                return (
                  s.segmentType === "hadith" ||
                  s.segmentType === "dua" ||
                  s.segmentType === "arabic_quote"
                );
              }
              return s.segmentType === "urdu_body" || s.segmentType === "heading";
            };
            const foundIdx =
              navOpts.targetSentencePosition === "last"
                ? [...sents].reverse().findIndex(matchFn)
                : sents.findIndex(matchFn);
            if (foundIdx >= 0) {
              targetIdx =
                navOpts.targetSentencePosition === "last"
                  ? sents.length - 1 - foundIdx
                  : foundIdx;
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

    // Yield one animation frame so opening the reader bar paints instantaneously without click freeze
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
    goToPage,
  ]);

  // Manual trigger to re-run OCR on current page
  const handleRunOcrRefresh = useCallback(async () => {
    if (!pdfDoc) return;
    const freshData = await ensurePageExtracted(currentPage, true);
    if (freshData) {
      intelligentAudioEngine.setContext({
        book: effectiveBook,
        pageNumber: currentPage,
        totalPages,
        pageData: freshData,
        isExtractingPage: false,
      });
    }
  }, [pdfDoc, currentPage, effectiveBook, totalPages, ensurePageExtracted]);

  // Refresh annotation count & redo status for current page
  const syncAnnotationMeta = useCallback(() => {
    const list = loadPageAnnotations(bookId, currentPage);
    setPageAnnotationCount(list.length);
    setCanRedoAnnot(canRedoPageAnnotation(bookId, currentPage));
  }, [bookId, currentPage]);

  useEffect(() => {
    syncAnnotationMeta();
  }, [syncAnnotationMeta, isAnnotationActive, annotationRevision]);

  const triggerSinglePageTransition = useCallback((dir) => {
    if (viewMode !== "single") return;
    setPageTransitionDir(dir);
    flipLockRef.current = true;
    if (flipTimerRef.current) clearTimeout(flipTimerRef.current);
    flipTimerRef.current = setTimeout(() => {
      setPageTransitionDir(0);
      flipLockRef.current = false;
    }, 220);
  }, [viewMode]);

  const nextPage = useCallback(() => {
    const step = viewMode === "spread" ? 2 : 1;
    const maxPage = totalPages > 0 ? totalPages : currentPage + step;
    const clamped = Math.min(maxPage, currentPage + step);
    if (clamped !== currentPage) {
      triggerSinglePageTransition(isBookRtl ? 1 : -1);
      updateCurrentPage(clamped, true, false);
    }
  }, [viewMode, totalPages, currentPage, updateCurrentPage, triggerSinglePageTransition, isBookRtl]);

  const prevPage = useCallback(() => {
    const step = viewMode === "spread" ? 2 : 1;
    const clamped = Math.max(1, currentPage - step);
    if (clamped !== currentPage) {
      triggerSinglePageTransition(isBookRtl ? -1 : 1);
      updateCurrentPage(clamped, true, false);
    }
  }, [viewMode, currentPage, updateCurrentPage, triggerSinglePageTransition, isBookRtl]);

  const handleUpdateReaderSettings = useCallback((partial) => {
    const updated = saveReaderSettings(partial);
    setReaderSettings(updated);
    if (partial.defaultSpeed) {
      intelligentAudioEngine.setPlaybackRate(partial.defaultSpeed);
    }
    if (partial.volume !== undefined) {
      intelligentAudioEngine.setVolume(partial.volume);
    }
  }, []);

  // Theme & FitMode persistence
  const handleChangeTheme = (newTheme) => {
    setTheme(newTheme);
    try {
      localStorage.setItem("dau_reader_theme", newTheme);
    } catch {}
  };

  const handleSelectFitMode = (newFit) => {
    setFitMode(newFit);
    setZoom(1.0);
    try {
      localStorage.setItem("dau_reader_fitmode", newFit);
    } catch {}
  };

  const handleSelectViewMode = useCallback(
    (nextMode) => {
      const resolved = nextMode === "single" ? "single" : "vertical";
      setViewModeState(resolved);
      try {
        localStorage.setItem("dau_reader_viewmode", resolved);
      } catch {}
      setScrollTriggerPage({ page: currentPage, seq: Date.now() });
    },
    [currentPage]
  );

  // Bookmarks management
  const isCurrentBookmarked = bookmarks.some(
    (b) => (typeof b === "number" ? b : b.page) === currentPage
  );

  const toggleBookmark = useCallback(() => {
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
            timestamp: Date.now(),
          },
        ].sort((a, b) => (a.page || a) - (b.page || b));
      }
      try {
        localStorage.setItem(`dau_bookmarks_${bookId}`, JSON.stringify(updated));
      } catch {}
      return updated;
    });
  }, [bookId, t.pageNo]);

  const removeBookmark = useCallback(
    (page) => {
      setBookmarks((prev) => {
        const updated = prev.filter(
          (b) => (typeof b === "number" ? b : b.page) !== page
        );
        try {
          localStorage.setItem(`dau_bookmarks_${bookId}`, JSON.stringify(updated));
        } catch {}
        return updated;
      });
    },
    [bookId]
  );

  // Fullscreen toggle with webkit fallback and fullscreenchange sync
  useEffect(() => {
    const syncFs = () => {
      setIsFullscreen(
        Boolean(document.fullscreenElement || document.webkitFullscreenElement)
      );
    };
    document.addEventListener("fullscreenchange", syncFs);
    document.addEventListener("webkitfullscreenchange", syncFs);
    return () => {
      document.removeEventListener("fullscreenchange", syncFs);
      document.removeEventListener("webkitfullscreenchange", syncFs);
    };
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = viewerRootRef.current;
    if (!el) return;
    const activeFs = document.fullscreenElement || document.webkitFullscreenElement;
    if (!activeFs) {
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      Promise.resolve(req?.call(el)).catch(() => {});
    } else {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      Promise.resolve(exit?.call(document)).catch(() => {});
    }
  }, []);

  // Undo, Redo & Clear annotations on current page
  const handleUndoAnnotation = useCallback(() => {
    if (undoPageAnnotation(bookId, currentPageRef.current)) {
      setAnnotationRevision((r) => r + 1);
      syncAnnotationMeta();
    }
  }, [bookId, syncAnnotationMeta]);

  const handleRedoAnnotation = useCallback(() => {
    if (redoPageAnnotation(bookId, currentPageRef.current)) {
      setAnnotationRevision((r) => r + 1);
      syncAnnotationMeta();
    }
  }, [bookId, syncAnnotationMeta]);

  const handleClearPageAnnotations = useCallback(() => {
    if (clearPageAnnotations(bookId, currentPageRef.current)) {
      setAnnotationRevision((r) => r + 1);
      syncAnnotationMeta();
    }
  }, [bookId, syncAnnotationMeta]);

  // In-Book Full-Text Search (debounced + progressive batches + full Arabic/English normalization with offset mapping)
  const handleSearchChange = (q) => {
    setSearchQuery(q);
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
    const trimmed = q.trim();
    if (!trimmed || !pdfDoc || trimmed.length < 2) {
      ++searchAbortRef.current;
      setSearchResults([]);
      setActiveSearchIndex(-1);
      setIsSearching(false);
      return;
    }

    const runId = ++searchAbortRef.current;
    setIsSearching(true);
    setActiveSearchIndex(-1);

    searchDebounceRef.current = setTimeout(async () => {
      const { normalized: normNeedle } = normalizeSearchWithMap(trimmed);
      if (!normNeedle) {
        if (searchAbortRef.current === runId) {
          setSearchResults([]);
          setIsSearching(false);
        }
        return;
      }

      const matches = [];
      const maxPagesToScan = totalPages || pdfDoc?.numPages || 0;

      for (let p = 1; p <= maxPagesToScan; p++) {
        if (searchAbortRef.current !== runId) return;
        const text = await extractPageText(pdfDoc, p);
        if (text) {
          const { normalized: normText, map } = normalizeSearchWithMap(text);
          const idx = normText.indexOf(normNeedle);
          if (idx >= 0) {
            const origMatchStart = map[idx] ?? 0;
            const origMatchEnd = (map[Math.min(map.length - 1, idx + normNeedle.length - 1)] ?? origMatchStart) + 1;
            const start = Math.max(0, origMatchStart - 35);
            const end = Math.min(text.length, origMatchEnd + 45);
            const prefix = start > 0 ? "..." : "";
            const suffix = end < text.length ? "..." : "";
            matches.push({
              page: p,
              before: prefix + text.slice(start, origMatchStart),
              match: text.slice(origMatchStart, origMatchEnd),
              after: text.slice(origMatchEnd, end) + suffix,
              snippet: prefix + text.slice(start, end) + suffix,
            });
            if (matches.length >= 120) break;
          }
        }
        // Stream intermediate matches & yield main thread every 12 pages
        if (p % 12 === 0) {
          if (searchAbortRef.current !== runId) return;
          if (matches.length > 0) setSearchResults([...matches]);
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      if (searchAbortRef.current === runId) {
        setSearchResults(matches);
        setActiveSearchIndex(matches.length > 0 ? 0 : -1);
        setIsSearching(false);
      }
    }, 240);
  };

  const jumpToSearchResult = useCallback((idx) => {
    if (!searchResults.length) return;
    const wrapped = (idx + searchResults.length) % searchResults.length;
    setActiveSearchIndex(wrapped);
    const target = searchResults[wrapped];
    if (target?.page) {
      goToPage(target.page);
    }
  }, [searchResults, goToPage]);

  // Keyboard shortcuts (respect actual book RTL/LTR reading direction)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (
        e.target.tagName === "INPUT" ||
        e.target.tagName === "TEXTAREA" ||
        e.target.tagName === "SELECT"
      )
        return;
      if (e.key === "ArrowLeft") {
        if (isBookRtl) nextPage();
        else prevPage();
      } else if (e.key === "ArrowRight") {
        if (isBookRtl) prevPage();
        else nextPage();
      } else if (e.key === "+" || e.key === "=") {
        setZoom((z) => Math.min(MAX_ZOOM, +(z + 0.2).toFixed(2)));
      } else if (e.key === "-") {
        setZoom((z) => {
          const next = Math.max(MIN_ZOOM, +(z - 0.2).toFixed(2));
          if (next <= 1.02) panRef.current = { x: 0, y: 0 };
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [nextPage, prevPage, isBookRtl]);

  // rAF helper to apply smooth CSS transform during pinch / pan without re-rendering PDF canvas
  const applyLiveTransform = useCallback((scaleFactor, tx, ty) => {
    const el = singlePageFrameRef.current;
    if (!el) return;
    if (gestureRef.current.rafId) cancelAnimationFrame(gestureRef.current.rafId);
    gestureRef.current.rafId = requestAnimationFrame(() => {
      gestureRef.current.rafId = null;
      if (!singlePageFrameRef.current) return;
      if (scaleFactor === 1 && tx === 0 && ty === 0) {
        singlePageFrameRef.current.style.transform = "";
      } else {
        singlePageFrameRef.current.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scaleFactor})`;
      }
    });
  }, []);

  const hasActiveTextSelection = () => {
    try {
      const sel = window.getSelection?.();
      return Boolean(sel && sel.toString().trim().length > 0);
    } catch {
      return false;
    }
  };

  // Touch gestures: Pinch-to-Zoom (up to 400%), Pan while zoomed, Double-Tap to 200%, Horizontal Swipe Flip
  const handleTouchStart = (e) => {
    if (isAnnotationActive && annotationTool !== "pan") return;
    if (isInteractiveViewerTarget(e.target)) return;

    const g = gestureRef.current;
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      g.pinching = true;
      g.swiping = false;
      g.panning = false;
      g.startDist = Math.hypot(dx, dy) || 1;
      g.startZoom = zoomRef.current;
      g.liveZoom = zoomRef.current;
      g.startPanX = panRef.current.x;
      g.startPanY = panRef.current.y;
      return;
    }

    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    const now = Date.now();

    // Double-tap toggle between 100% and 200% zoom in single-page mode
    if (
      viewMode === "single" &&
      now - g.lastTapTime < 280 &&
      Math.hypot(touch.clientX - g.lastTapX, touch.clientY - g.lastTapY) < 32
    ) {
      g.lastTapTime = 0;
      const targetZoom = zoomRef.current > 1.35 ? 1.0 : 2.0;
      setZoom(targetZoom);
      panRef.current = { x: 0, y: 0 };
      applyLiveTransform(1, 0, 0);
      return;
    }
    g.lastTapTime = now;
    g.lastTapX = touch.clientX;
    g.lastTapY = touch.clientY;

    if (viewMode === "vertical") return;

    g.startX = touch.clientX;
    g.startY = touch.clientY;
    g.startTime = now;
    if (zoomRef.current > 1.08) {
      g.panning = true;
      g.swiping = false;
      g.startPanX = panRef.current.x;
      g.startPanY = panRef.current.y;
    } else {
      g.swiping = !flipLockRef.current && !hasActiveTextSelection();
      g.panning = false;
    }
  };

  const handleTouchMove = (e) => {
    const g = gestureRef.current;
    if (g.pinching && e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy) || 1;
      const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, g.startZoom * (dist / g.startDist)));
      g.liveZoom = nextZoom;
      const ratio = nextZoom / g.startZoom;
      applyLiveTransform(ratio, panRef.current.x, panRef.current.y);
      return;
    }
    if (g.panning && e.touches.length === 1 && viewMode === "single") {
      const tx = g.startPanX + (e.touches[0].clientX - g.startX);
      const ty = g.startPanY + (e.touches[0].clientY - g.startY);
      panRef.current = { x: tx, y: ty };
      applyLiveTransform(1, tx, ty);
    }
  };

  const handleTouchEnd = (e) => {
    const g = gestureRef.current;
    if (g.pinching) {
      if (e.touches.length < 2) {
        g.pinching = false;
        const committed = Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, g.liveZoom)) * 20) / 20;
        setZoom(committed);
        if (committed <= 1.05) {
          panRef.current = { x: 0, y: 0 };
        }
        applyLiveTransform(1, panRef.current.x, panRef.current.y);
      }
      return;
    }

    if (g.panning) {
      g.panning = false;
      return;
    }

    if (
      !g.swiping ||
      viewMode === "vertical" ||
      (isAnnotationActive && annotationTool !== "pan") ||
      e.changedTouches.length !== 1
    ) {
      g.swiping = false;
      return;
    }

    g.swiping = false;
    const dx = e.changedTouches[0].clientX - g.startX;
    const dy = e.changedTouches[0].clientY - g.startY;
    const elapsed = Math.max(16, Date.now() - g.startTime);
    const velocityX = Math.abs(dx) / elapsed;
    const isHorizontalSwipe =
      Math.abs(dx) > Math.abs(dy) * 1.25 &&
      (Math.abs(dx) >= 50 || (Math.abs(dx) >= 28 && velocityX >= 0.35));

    if (isHorizontalSwipe && !flipLockRef.current && !hasActiveTextSelection()) {
      // RTL book: swipe right (dx > 0) flips to NEXT page; LTR book: swipe right flips to PREV page
      if (isBookRtl) {
        if (dx > 0) nextPage();
        else prevPage();
      } else {
        if (dx < 0) nextPage();
        else prevPage();
      }
    }
  };

  // Mouse drag horizontal flip support in single-page mode (desktop)
  const handleMouseDown = (e) => {
    if (e.button !== 0 || viewMode !== "single" || zoomRef.current > 1.08) return;
    if (isAnnotationActive && annotationTool !== "pan") return;
    if (isInteractiveViewerTarget(e.target) || flipLockRef.current) return;
    const g = gestureRef.current;
    g.swiping = true;
    g.startX = e.clientX;
    g.startY = e.clientY;
    g.startTime = Date.now();
  };

  const handleMouseUp = (e) => {
    const g = gestureRef.current;
    if (!g.swiping || viewMode !== "single") return;
    g.swiping = false;
    if (hasActiveTextSelection() || flipLockRef.current) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    const elapsed = Math.max(16, Date.now() - g.startTime);
    const velocityX = Math.abs(dx) / elapsed;
    const isHorizontalDrag =
      Math.abs(dx) > Math.abs(dy) * 1.3 &&
      (Math.abs(dx) >= 65 || (Math.abs(dx) >= 34 && velocityX >= 0.4));
    if (isHorizontalDrag) {
      if (isBookRtl) {
        if (dx > 0) nextPage();
        else prevPage();
      } else {
        if (dx < 0) nextPage();
        else prevPage();
      }
    }
  };

  const togglePanel = useCallback((panelName) => {
    setActivePanel((prev) => (prev === panelName ? null : panelName));
  }, []);

  const handleVisiblePageChange = useCallback(
    (p) => updateCurrentPage(p, false, true),
    [updateCurrentPage]
  );

  const handleToggleViewMode = useCallback(() => {
    handleSelectViewMode(viewMode === "vertical" ? "single" : "vertical");
  }, [viewMode, handleSelectViewMode]);

  const handleToggleAnnotation = useCallback(() => {
    setIsAnnotationActive((v) => !v);
  }, []);

  const handleCloseAnnotation = useCallback(() => {
    setIsAnnotationActive(false);
  }, []);

  const handleToggleAudioOpen = useCallback(() => {
    const next = !isAudioOpenRef.current;
    setIsAudioOpen(next);
    const snap = intelligentAudioEngine.getSnapshot();
    if (!next) {
      if (snap.playerState === "playing" || snap.playerState === "loading") {
        intelligentAudioEngine.pause("immediate");
      }
      return;
    }
    // Defer playback start by one animation frame so the bar opens instantly with zero UI freeze
    const hasCachedPage = Boolean(pageDataMapRef.current?.[currentPageRef.current]);
    if (snap.playerState !== "playing") {
      if (hasCachedPage) {
        requestAnimationFrame(() => {
          const latestSnap = intelligentAudioEngine.getSnapshot();
          if (isAudioOpenRef.current && latestSnap.playerState !== "playing") {
            intelligentAudioEngine.playFrom({
              sentenceIndex: latestSnap.sentenceIndex || 0,
              wordIndex: latestSnap.wordIndex || 0,
            });
          }
        });
      } else {
        autoContinueNextPageRef.current = {
          targetSentencePosition: "first",
          targetSegmentCategory: null,
        };
      }
    }
  }, []);

  const handleCloseAudio = useCallback(() => {
    intelligentAudioEngine.pause("immediate");
    setIsAudioOpen(false);
  }, []);

  const handleAudioPlay = useCallback((opts) => {
    intelligentAudioEngine.playFrom(opts);
  }, []);

  const handleAudioPause = useCallback(() => {
    intelligentAudioEngine.pause("immediate");
  }, []);

  const handleAudioStop = useCallback(() => {
    intelligentAudioEngine.stop();
  }, []);

  const handleAudioPrev = useCallback(() => {
    intelligentAudioEngine.prevSentence();
  }, []);

  const handleAudioNext = useCallback(() => {
    intelligentAudioEngine.nextSentence();
  }, []);

  const handleAudioChangeSpeed = useCallback(
    (spd) => {
      intelligentAudioEngine.setPlaybackRate(spd);
      handleUpdateReaderSettings({ defaultSpeed: spd });
    },
    [handleUpdateReaderSettings]
  );

  const handleZoomIn = useCallback(() => {
    setZoom((z) => Math.min(MAX_ZOOM, +(z + 0.2).toFixed(2)));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom((z) => {
      const next = Math.max(MIN_ZOOM, +(z - 0.2).toFixed(2));
      if (next <= 1.05) {
        panRef.current = { x: 0, y: 0 };
        applyLiveTransform(1, 0, 0);
      }
      return next;
    });
  }, [applyLiveTransform]);

  const handleResetZoom = useCallback(() => {
    setZoom(1.0);
    panRef.current = { x: 0, y: 0 };
    applyLiveTransform(1, 0, 0);
  }, [applyLiveTransform]);

  const handleFitPage = useCallback(() => {
    setFitMode("page");
    setZoom(1.0);
    panRef.current = { x: 0, y: 0 };
    applyLiveTransform(1, 0, 0);
    try {
      localStorage.setItem("dau_reader_fitmode", "page");
    } catch {}
  }, [applyLiveTransform]);

  const handleOpenGoTo = useCallback(() => {
    setGoToInput(String(currentPageRef.current));
    togglePanel("goto");
  }, [togglePanel]);

  const handleSelectWordOnPage = useCallback(
    (sIdx, wIdx, clickedPageNum, clickedPageData) => {
      setIsAudioOpen(true);
      if (clickedPageNum && Number(clickedPageNum) !== Number(currentPageRef.current)) {
        updateCurrentPage(Number(clickedPageNum), false);
      }
      const targetData =
        clickedPageData ||
        (clickedPageNum ? pageDataMapRef.current?.[clickedPageNum] : null) ||
        activePageData;
      if (targetData) {
        setActivePageData(targetData);
        intelligentAudioEngine.setContext({
          book: effectiveBook,
          pageNumber: Number(clickedPageNum || currentPageRef.current),
          totalPages:
            totalPages ||
            effectiveBook?.pages_count ||
            effectiveBook?.page_count ||
            1,
          pageData: targetData,
          isExtractingPage: false,
          onRequestPageTurn: (targetPage, opts) => {
            if (opts?.autoContinueAudio) {
              autoContinueNextPageRef.current = {
                targetSentencePosition: opts.targetSentencePosition || "first",
                targetSegmentCategory: opts.targetSegmentCategory || null,
              };
            }
            goToPage(targetPage);
          },
          onEnsurePageExtracted: async (pageNum) => {
            return await ensurePageExtracted(pageNum || currentPageRef.current, false);
          },
        });
      }
      intelligentAudioEngine.playFrom({
        sentenceIndex: sIdx,
        wordIndex: wIdx,
      });
    },
    [
      updateCurrentPage,
      activePageData,
      effectiveBook,
      totalPages,
      goToPage,
      ensurePageExtracted,
    ]
  );

  return (
    <div
      ref={viewerRootRef}
      dir={t.dir || "rtl"}
      className="fixed inset-0 flex flex-col overflow-hidden select-none z-50"
      style={{
        backgroundColor: themeCfg.bg,
        color: themeCfg.text,
      }}
    >
      {/* 1. Clean Top Viewer Bar */}
      <TopHeaderBar
        title={effectiveBook?.title}
        themeCfg={themeCfg}
        currentPage={currentPage}
        totalPages={totalPages}
        isBookmarked={isCurrentBookmarked}
        activePanel={activePanel}
        onBack={onBack}
        onTogglePanel={togglePanel}
        onToggleBookmark={toggleBookmark}
      />

      {/* 2. Main Book Viewport (Largest element on screen, responsive across all devices) */}
      <div
        ref={viewportContentRef}
        className="relative flex-1 min-h-0 flex flex-col items-center justify-center overflow-hidden"
        style={{
          filter: brightness < 100 ? `brightness(${brightness}%)` : undefined,
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
      >
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-3 p-6">
            <Loader2 className="w-9 h-9 animate-spin text-emerald-600" />
            <p className="text-xs font-bold opacity-80">
              {t.readerLoading || "جاري تحميل الكتاب..."}
            </p>
          </div>
        ) : error ? (
          <div className="max-w-sm mx-4 p-5 rounded-2xl border border-red-500/20 bg-red-500/5 text-center space-y-3">
            <AlertCircle className="w-10 h-10 text-red-500 mx-auto" />
            <h2 className="font-bold text-sm">{error}</h2>
            <button
              type="button"
              onClick={initPdf}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t.readerRetry || "إعادة المحاولة"}</span>
            </button>
          </div>
        ) : viewMode === "vertical" ? (
          <VerticalPageStream
            pdfDoc={pdfDoc}
            totalPages={totalPages}
            currentPage={currentPage}
            onVisiblePageChange={handleVisiblePageChange}
            zoom={zoom}
            fitMode={fitMode}
            theme={theme}
            themeCfg={themeCfg}
            isAnnotationActive={isAnnotationActive}
            annotationTool={annotationTool}
            annotationColor={annotationColor}
            annotationStrokeWidth={annotationStrokeWidth}
            annotationRevision={annotationRevision}
            onAnnotationChange={syncAnnotationMeta}
            bookId={bookId}
            scrollTriggerPage={scrollTriggerPage}
            activePageData={activePageData}
            pageDataMap={pageDataMap}
            isAudioOpen={isAudioOpen}
            wordHighlightEnabled={readerSettings.wordHighlightEnabled !== false}
            sentenceHighlightEnabled={
              readerSettings.sentenceHighlightEnabled !== false
            }
            highlightColorId={readerSettings.highlightColorId || "cyan"}
            onSelectSentenceOrWord={handleSelectWordOnPage}
          />
        ) : (
          /* Single Page View - Responsive across mobile, tablet, and desktop */
          <div className="w-full h-full overflow-auto flex items-start justify-center p-1 sm:p-3">
            <div
              ref={singlePageFrameRef}
              className="flex items-center justify-center gap-3 my-auto max-w-full origin-center"
              style={{
                transform:
                  pageTransitionDir !== 0
                    ? `translate3d(${pageTransitionDir * 22}px, 0, 0)`
                    : undefined,
                opacity: pageTransitionDir !== 0 ? 0.85 : 1,
                transition: "transform 200ms ease-out, opacity 180ms ease-out",
                willChange: "transform",
              }}
            >
              <div className="relative inline-block shadow-xl rounded-lg overflow-hidden max-w-full">
                <PdfPageRenderer
                  pdfDoc={pdfDoc}
                  pageNumber={currentPage}
                  zoom={zoom}
                  fitMode={fitMode}
                  theme={theme}
                  themeFilter={themeCfg.pageFilter}
                  themeBg={themeCfg.pageBg}
                >
                  <SmartWordHighlightLayer
                    pageData={activePageData}
                    pageNumber={currentPage}
                    isAudioOpen={isAudioOpen}
                    wordHighlightEnabled={
                      readerSettings.wordHighlightEnabled !== false
                    }
                    sentenceHighlightEnabled={
                      readerSettings.sentenceHighlightEnabled !== false
                    }
                    highlightColorId={
                      readerSettings.highlightColorId || "cyan"
                    }
                    isAnnotationActive={isAnnotationActive}
                    onSelectSentenceOrWord={handleSelectWordOnPage}
                  />
                  <PageAnnotationLayer
                    bookId={bookId}
                    pageNumber={currentPage}
                    active={isAnnotationActive}
                    tool={annotationTool}
                    color={annotationColor}
                    size={annotationStrokeWidth}
                    theme={theme}
                    revision={annotationRevision}
                    onAnnotationChange={syncAnnotationMeta}
                  />
                </PdfPageRenderer>
              </div>
            </div>
          </div>
        )}

        {/* Popovers & Drawers */}
        {activePanel === "toc" && (
          <TocPanel
            show={true}
            isRTL={isBookRtl}
            darkMode={theme === "dark" || theme === "dusk"}
            theme={theme}
            outline={
              realPdfOutline.length > 0
                ? realPdfOutline
                : (effectiveBook?.table_of_contents || []).map((it) => ({
                    title: it.title,
                    pageNumber: it.page || it.pageNumber,
                    items: [],
                  }))
            }
            totalPages={totalPages}
            currentPage={currentPage}
            bookmarks={bookmarks.map((b) =>
              typeof b === "number" ? b : b.page
            )}
            onClose={() => setActivePanel(null)}
            onPageClick={(p) => {
              goToPage(p);
              setActivePanel(null);
            }}
            onToggleBookmark={toggleBookmark}
            onRemoveBookmark={removeBookmark}
          />
        )}

        {activePanel === "search" && (
          <div
            dir={t.dir || "rtl"}
            data-viewer-ui="true"
            className="absolute top-2 right-2 sm:right-4 w-80 sm:w-96 max-w-[94vw] max-h-[75vh] flex flex-col rounded-2xl border shadow-2xl z-40 overflow-hidden"
            style={{
              backgroundColor: themeCfg.toolbar,
              borderColor: themeCfg.border,
              color: themeCfg.text,
            }}
          >
            <div className="p-3 border-b border-current/10 flex items-center justify-between gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && searchResults.length > 0) {
                    jumpToSearchResult(
                      e.shiftKey ? activeSearchIndex - 1 : activeSearchIndex + 1
                    );
                  }
                }}
                placeholder={t.idxSearchPlaceholder || "ابحث في الكتاب..."}
                autoFocus
                className="flex-1 px-3 py-1.5 rounded-xl border border-emerald-600 bg-transparent text-xs font-medium focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setActivePanel(null)}
                className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {searchResults.length > 0 && (
              <div className="px-3 py-1.5 border-b border-current/10 flex items-center justify-between text-[11px]">
                <span className="font-bold opacity-80 tabular-nums">
                  {activeSearchIndex >= 0 ? activeSearchIndex + 1 : 0} / {searchResults.length}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => jumpToSearchResult(activeSearchIndex - 1)}
                    className="p-1 rounded-lg hover:bg-current/10"
                    title={t.tbPrev || "السابق"}
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToSearchResult(activeSearchIndex + 1)}
                    className="p-1 rounded-lg hover:bg-current/10"
                    title={t.tbNext || "التالي"}
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {isSearching ? (
                <div className="text-xs opacity-70 py-4 text-center">
                  {t.searchingPages || "جاري البحث في صفحات الكتاب..."}
                </div>
              ) : searchResults.length > 0 ? (
                searchResults.map((res, idx) => (
                  <button
                    key={`sr-${res.page}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveSearchIndex(idx);
                      goToPage(res.page);
                      setActivePanel(null);
                    }}
                    className={`w-full text-start p-2.5 rounded-xl border transition-colors space-y-1 ${
                      idx === activeSearchIndex
                        ? "border-emerald-600 bg-emerald-600/10"
                        : "border-current/10 hover:border-emerald-600"
                    }`}
                  >
                    <div className="text-[11px] font-bold text-emerald-600">
                      {t.pageNo || "ص"} {res.page}
                    </div>
                    <div className="text-xs opacity-85 line-clamp-2">
                      {res.match ? (
                        <>
                          {res.before}
                          <mark className="bg-amber-300/60 dark:bg-amber-500/40 text-inherit rounded px-0.5 font-bold">
                            {res.match}
                          </mark>
                          {res.after}
                        </>
                      ) : (
                        res.snippet
                      )}
                    </div>
                  </button>
                ))
              ) : searchQuery.trim().length >= 2 ? (
                <div className="text-xs opacity-60 py-4 text-center">
                  {t.noResults || "لا توجد نتائج"}
                </div>
              ) : (
                <div className="text-xs opacity-60 py-4 text-center">
                  {t.idxSearchPlaceholder || "ابحث في الكتاب..."}
                </div>
              )}
            </div>
          </div>
        )}

        {activePanel === "settings" && (
          <ThemeComfortPanel
            show={true}
            theme={theme}
            onSelectTheme={handleChangeTheme}
            fitMode={fitMode}
            onSelectFitMode={handleSelectFitMode}
            viewMode={viewMode}
            onSelectViewMode={handleSelectViewMode}
            brightness={brightness}
            onChangeBrightness={setBrightness}
            onClose={() => setActivePanel(null)}
          />
        )}

        {activePanel === "goto" && (
          <GoToPanel
            show={true}
            value={goToInput}
            setValue={setGoToInput}
            totalPages={totalPages || 1}
            darkMode={theme === "dark" || theme === "dusk"}
            theme={theme}
            onGo={() => {
              const num = parseInt(goToInput, 10);
              if (!isNaN(num) && num >= 1 && num <= (totalPages || 1)) {
                goToPage(num);
                setGoToInput("");
                setActivePanel(null);
              }
            }}
            onClose={() => setActivePanel(null)}
          />
        )}

      </div>

      {/* 3. Docked Pen / Annotation Bar (Stacks cleanly above Reader Bar & Bottom Bar with ZERO overlap) */}
      {isAnnotationActive && (
        <AnnotationDock
          activeTool={annotationTool}
          onSelectTool={setAnnotationTool}
          activeColor={annotationColor}
          onSelectColor={setAnnotationColor}
          strokeWidth={annotationStrokeWidth}
          onChangeStrokeWidth={setAnnotationStrokeWidth}
          onUndo={handleUndoAnnotation}
          onRedo={handleRedoAnnotation}
          canRedo={canRedoAnnot}
          onClearPage={handleClearPageAnnotations}
          hasAnnotations={pageAnnotationCount > 0}
          onClose={handleCloseAnnotation}
        />
      )}

      {/* 4. Docked Smart Audio Reader Bar */}
      <IntelligentAudioPlayer
        pageData={activePageData}
        readerSettings={readerSettings}
        isOpen={isAudioOpen}
        onClose={handleCloseAudio}
        onPlay={handleAudioPlay}
        onPause={handleAudioPause}
        onStop={handleAudioStop}
        onPrevSentence={handleAudioPrev}
        onNextSentence={handleAudioNext}
        onChangeSpeed={handleAudioChangeSpeed}
        onUpdateSettings={handleUpdateReaderSettings}
        onRetryExtract={handleRunOcrRefresh}
        isRunningOcr={isRunningOcr}
      />

      {/* 5. Clean Bottom Viewer Bar */}
      <BottomControlBar
        currentPage={currentPage}
        totalPages={totalPages}
        zoom={zoom}
        themeCfg={themeCfg}
        isFullscreen={isFullscreen}
        viewMode={viewMode}
        onToggleViewMode={handleToggleViewMode}
        isAudioOpen={isAudioOpen}
        onToggleAudioOpen={handleToggleAudioOpen}
        onPrevPage={prevPage}
        onNextPage={nextPage}
        onOpenGoTo={handleOpenGoTo}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onResetZoom={handleResetZoom}
        onFitPage={handleFitPage}
        onToggleFullscreen={toggleFullscreen}
        onToggleAnnotation={handleToggleAnnotation}
        isAnnotationActive={isAnnotationActive}
        audioPlayerState={audioPlayerState}
      />
    </div>
  );
}