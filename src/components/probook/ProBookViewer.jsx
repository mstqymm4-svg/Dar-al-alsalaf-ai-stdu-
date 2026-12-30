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
  getAnnotatedPageNumbers,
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
import {
  loadReadingPosition,
  saveReadingPosition,
  computeFileFingerprint,
} from "@/lib/intelligentReader/positionManager";
import { useT, ensureReaderTranslations } from "@/lib/i18n";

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
  amoled: {
    id: "amoled",
    bg: "#000000",
    text: "#F5F5F5",
    toolbar: "#050505",
    border: "#262626",
    pageBg: "#000000",
    pageFilter: "invert(1) hue-rotate(180deg) contrast(0.96) brightness(0.92)",
  },
};

const MAX_ZOOM = 4.0;
const MIN_ZOOM = 0.6;

function normalizeSearchWithMap(input) {
  const src = String(input || "");
  let normalized = "";
  const map = [];
  let prevSpace = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    // Skip Arabic diacritics & tatweel while keeping original character offsets mapped
    if (/[\u064B-\u065F\u0670\u0640]/.test(ch)) continue;
    if (/\s/.test(ch)) {
      if (prevSpace) continue;
      normalized += " ";
      map.push(i);
      prevSpace = true;
      continue;
    }
    prevSpace = false;
    let out = ch.toLowerCase();
    if (out === "أ" || out === "إ" || out === "آ" || out === "ٱ") out = "ا";
    else if (out === "ى" || out === "ی") out = "ي";
    else if (out === "ک") out = "ك";
    else if (out === "ة" || out === "ۀ") out = "ه";
    normalized += out;
    map.push(i);
  }
  return { normalized, map };
}

function normalizeOutlineTree(items, maxPages = 0) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const result = [];
  for (const raw of items) {
    if (!raw || raw.isAuto) continue;
    let title = String(raw.title || raw.label || "");
    try {
      title = title.normalize("NFKC");
    } catch {}
    title = title
      .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
      .replace(/\u0640+/g, "")
      .replace(/[\s.·…•ـ_]{3,}/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!title) continue;
    const rawPage = raw.pageNumber ?? raw.page ?? raw.pageNum ?? raw.p;
    const parsedPage = Number(rawPage);
    let pageNumber =
      Number.isFinite(parsedPage) && parsedPage >= 1 ? Math.floor(parsedPage) : null;
    if (pageNumber && maxPages > 0 && pageNumber > maxPages) {
      pageNumber = maxPages;
    }
    const nestedSource = Array.isArray(raw.items)
      ? raw.items
      : Array.isArray(raw.children)
      ? raw.children
      : [];
    const children = normalizeOutlineTree(nestedSource, maxPages);
    if (!pageNumber && children.length > 0 && children[0]?.pageNumber) {
      pageNumber = children[0].pageNumber;
    }
    if (pageNumber || children.length > 0) {
      result.push({ title, pageNumber, items: children });
    }
  }
  return result;
}

function parseRawOutline(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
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
      "[data-viewer-ui], button, input, textarea, select, a, [role='button']"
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
  useEffect(() => {
    ensureReaderTranslations();
  }, []);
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
  const initialTotalPages = book?.pages_count || book?.page_count || 0;
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [currentPage, setCurrentPage] = useState(() => {
    const p = Math.max(1, Number(initialPage) || 1);
    return initialTotalPages > 0 ? Math.min(p, initialTotalPages) : p;
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const parsedInitialOutline = useMemo(
    () => normalizeOutlineTree(parseRawOutline(initialOutline), totalPages),
    [initialOutline, totalPages]
  );
  const [realPdfOutline, setRealPdfOutline] = useState(() =>
    normalizeOutlineTree(parseRawOutline(initialOutline))
  );

  // Display & Layout Preferences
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
  const [brightness, setBrightness] = useState(() => {
    try {
      const v = Number(localStorage.getItem("dau_reader_brightness"));
      return Number.isFinite(v) && v >= 45 && v <= 100 ? v : 100;
    } catch {
      return 100;
    }
  });
  const [warmth, setWarmth] = useState(() => {
    try {
      const v = Number(localStorage.getItem("dau_reader_warmth"));
      return Number.isFinite(v) && v >= 0 && v <= 45 ? v : 0;
    } catch {
      return 0;
    }
  });
  const [contrastBoost, setContrastBoost] = useState(() => {
    try {
      return localStorage.getItem("dau_reader_contrast") === "1";
    } catch {
      return false;
    }
  });
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Brief non-blocking feedback toast
  const [viewerToast, setViewerToast] = useState(null);
  const viewerToastTimerRef = useRef(null);
  const showViewerToast = useCallback((msg) => {
    setViewerToast(msg);
    if (viewerToastTimerRef.current) clearTimeout(viewerToastTimerRef.current);
    viewerToastTimerRef.current = setTimeout(() => {
      setViewerToast(null);
    }, 2200);
  }, []);

  // Panels & Drawers
  const [activePanel, setActivePanel] = useState(null); // null | "toc" | "search" | "settings" | "goto"
  const [goToInput, setGoToInput] = useState("");

  // Bookmarks
  const [bookmarks, setBookmarks] = useState([]);

  // Pen & Annotation System
  const [isAnnotationActive, setIsAnnotationActive] = useState(false);
  const [annotationTool, setAnnotationTool] = useState("pen");
  const [annotationColor, setAnnotationColor] = useState("#EF4444");
  const [annotationStrokeWidth, setAnnotationStrokeWidth] = useState(4);
  const [annotationOpacity, setAnnotationOpacity] = useState(1);
  const [annotationStylusOnly, setAnnotationStylusOnly] = useState(false);
  const [pageAnnotationCount, setPageAnnotationCount] = useState(0);
  const [canRedoAnnot, setCanRedoAnnot] = useState(false);
  const [annotationRevision, setAnnotationRevision] = useState(0);
  const [annotatedPages, setAnnotatedPages] = useState([]);

  // Search System
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1);
  const [isSearching, setIsSearching] = useState(false);
  const searchAbortRef = useRef(0);
  const searchDebounceRef = useRef(null);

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
  const outlineTimerRef = useRef(null);
  const activeBookIdRef = useRef(bookId);
  activeBookIdRef.current = bookId;

  useEffect(() => {
    return () => {
      if (flipTimerRef.current) clearTimeout(flipTimerRef.current);
      if (outlineTimerRef.current) clearTimeout(outlineTimerRef.current);
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
      if (viewerToastTimerRef.current) clearTimeout(viewerToastTimerRef.current);
      if (gestureRef.current.rafId) cancelAnimationFrame(gestureRef.current.rafId);
    };
  }, []);

  const isDarkTheme = theme === "dark" || theme === "dusk" || theme === "amoled";
  const baseThemeCfg = READER_THEMES[theme] || READER_THEMES.light;
  const themeCfg = useMemo(() => {
    if (!contrastBoost) return baseThemeCfg;
    const baseFilter = baseThemeCfg.pageFilter && baseThemeCfg.pageFilter !== "none"
      ? `${baseThemeCfg.pageFilter} contrast(1.12)`
      : "contrast(1.12)";
    return { ...baseThemeCfg, pageFilter: baseFilter };
  }, [baseThemeCfg, contrastBoost]);

  // Keep parent ReadBook header progress badge synchronized
  useEffect(() => {
    onProgressChange?.({ currentPage, totalPages });
  }, [currentPage, totalPages, onProgressChange]);

  // Reset book-scoped UI state cleanly when bookId changes
  useEffect(() => {
    setRealPdfOutline(normalizeOutlineTree(parseRawOutline(initialOutline)));
    ++searchAbortRef.current;
    setSearchQuery("");
    setSearchResults([]);
    setActiveSearchIndex(-1);
    setIsSearching(false);
    setActivePanel(null);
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
  const initPdf = useCallback(async (forceRetry = false) => {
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
        forceRetry: forceRetry === true,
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

      const requestedBookId = bookId;
      if (outlineTimerRef.current) clearTimeout(outlineTimerRef.current);
      outlineTimerRef.current = setTimeout(() => {
        outlineTimerRef.current = null;
        if (activeBookIdRef.current !== requestedBookId) return;
        extractRealPdfOutline(doc)
          .then((outline) => {
            if (
              activeBookIdRef.current === requestedBookId &&
              Array.isArray(outline) &&
              outline.length > 0
            ) {
              setRealPdfOutline(normalizeOutlineTree(outline, count));
            }
          })
          .catch(() => {});
      }, 150);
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

  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;

  // Persist page progress (all side effects run outside React state updaters)
  const updateCurrentPage = useCallback(
    (nextPage, shouldScrollStream = true) => {
      const maxPage = totalPages > 0 ? totalPages : 999999;
      const clamped = Math.min(Math.max(1, Number(nextPage) || 1), maxPage);
      const prevPage = currentPageRef.current;

      if (shouldScrollStream) {
        setScrollTriggerPage({ page: clamped, seq: Date.now() });
      }

      if (clamped !== prevPage) {
        currentPageRef.current = clamped;
        setCurrentPage(clamped);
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
    (p) => updateCurrentPage(p, true),
    [updateCurrentPage]
  );

  // Refresh annotation count & redo status for current page
  const syncAnnotationMeta = useCallback(() => {
    const list = loadPageAnnotations(bookId, currentPage);
    setPageAnnotationCount(list.length);
    setCanRedoAnnot(canRedoPageAnnotation(bookId, currentPage));
    setAnnotatedPages(getAnnotatedPageNumbers(bookId));
  }, [bookId, currentPage]);

  useEffect(() => {
    syncAnnotationMeta();
  }, [syncAnnotationMeta, isAnnotationActive, annotationRevision, activePanel]);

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
      updateCurrentPage(clamped, true);
    }
  }, [viewMode, totalPages, currentPage, updateCurrentPage, triggerSinglePageTransition, isBookRtl]);

  const prevPage = useCallback(() => {
    const step = viewMode === "spread" ? 2 : 1;
    const clamped = Math.max(1, currentPage - step);
    if (clamped !== currentPage) {
      triggerSinglePageTransition(isBookRtl ? -1 : 1);
      updateCurrentPage(clamped, true);
    }
  }, [viewMode, currentPage, updateCurrentPage, triggerSinglePageTransition, isBookRtl]);

  // Theme & Eye Comfort persistence
  const handleChangeTheme = useCallback((newTheme) => {
    setTheme(newTheme);
    try {
      localStorage.setItem("dau_reader_theme", newTheme);
    } catch {}
  }, []);

  const handleChangeBrightness = useCallback((val) => {
    const clamped = Math.min(100, Math.max(45, Number(val) || 100));
    setBrightness(clamped);
    try {
      localStorage.setItem("dau_reader_brightness", String(clamped));
    } catch {}
  }, []);

  const handleChangeWarmth = useCallback((val) => {
    const clamped = Math.min(45, Math.max(0, Number(val) || 0));
    setWarmth(clamped);
    try {
      localStorage.setItem("dau_reader_warmth", String(clamped));
    } catch {}
  }, []);

  const handleToggleContrastBoost = useCallback(() => {
    setContrastBoost((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("dau_reader_contrast", next ? "1" : "0");
      } catch {}
      return next;
    });
  }, []);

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
    const targetPage = currentPageRef.current;
    const exists = bookmarks.some(
      (b) => (typeof b === "number" ? b : b.page) === targetPage
    );
    const updated = exists
      ? bookmarks.filter((b) => (typeof b === "number" ? b : b.page) !== targetPage)
      : [
          ...bookmarks,
          {
            page: targetPage,
            label: `${t.pageNo || "ص"} ${targetPage}`,
            timestamp: Date.now(),
          },
        ].sort((a, b) => (a.page || a) - (b.page || b));
    setBookmarks(updated);
    try {
      localStorage.setItem(`dau_bookmarks_${bookId}`, JSON.stringify(updated));
    } catch {}
    showViewerToast(
      exists
        ? (t.toastBookmarkRemoved || "تمت إزالة العلامة المرجعية من الصفحة {page}").replace("{page}", String(targetPage))
        : (t.toastBookmarkAdded || "تم حفظ الصفحة {page} في العلامات المرجعية").replace("{page}", String(targetPage))
    );
  }, [bookmarks, bookId, t.pageNo, t.toastBookmarkRemoved, t.toastBookmarkAdded, showViewerToast]);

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
      return true;
    }
    return false;
  }, [bookId, syncAnnotationMeta]);

  const handleResetComfort = useCallback(() => {
    handleChangeBrightness(100);
    handleChangeWarmth(0);
    setContrastBoost(false);
    try {
      localStorage.setItem("dau_reader_contrast", "0");
    } catch {}
  }, [handleChangeBrightness, handleChangeWarmth]);

  // In-Book Full-Text Search (debounced + immediate on Enter, multi-match per page, full normalization)
  const executeSearch = useCallback(
    async (rawQuery) => {
      const trimmed = String(rawQuery || "").trim();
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
      const MAX_TOTAL_MATCHES = 150;
      const MAX_PER_PAGE = 3;

      for (let p = 1; p <= maxPagesToScan; p++) {
        if (searchAbortRef.current !== runId) return;
        const text = await extractPageText(pdfDoc, p);
        if (text) {
          const { normalized: normText, map } = normalizeSearchWithMap(text);
          let searchFrom = 0;
          let foundOnPage = 0;
          while (foundOnPage < MAX_PER_PAGE && matches.length < MAX_TOTAL_MATCHES) {
            const idx = normText.indexOf(normNeedle, searchFrom);
            if (idx < 0) break;
            const origMatchStart = map[idx] ?? 0;
            const origMatchEnd =
              (map[Math.min(map.length - 1, idx + normNeedle.length - 1)] ??
                origMatchStart) + 1;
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
            foundOnPage++;
            searchFrom = idx + Math.max(1, normNeedle.length);
          }
          if (matches.length >= MAX_TOTAL_MATCHES) break;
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
    },
    [pdfDoc, totalPages]
  );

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
    setIsSearching(true);
    searchDebounceRef.current = setTimeout(() => {
      searchDebounceRef.current = null;
      executeSearch(q);
    }, 220);
  };

  const handleClearSearch = useCallback(() => {
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
    ++searchAbortRef.current;
    setSearchQuery("");
    setSearchResults([]);
    setActiveSearchIndex(-1);
    setIsSearching(false);
  }, []);

  const jumpToSearchResult = useCallback((idx) => {
    if (!searchResults.length) return;
    const wrapped = (idx + searchResults.length) % searchResults.length;
    setActiveSearchIndex(wrapped);
    const target = searchResults[wrapped];
    if (target?.page) {
      goToPage(target.page);
    }
  }, [searchResults, goToPage]);

  // Keyboard shortcuts (respect actual book RTL/LTR reading direction, Escape closes active panel, Undo/Redo in pen mode)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        if (activePanelRef.current) {
          activePanelRef.current = null;
          setActivePanel(null);
          return;
        }
        if (isAnnotationActiveRef.current) {
          isAnnotationActiveRef.current = false;
          setIsAnnotationActive(false);
          return;
        }
      }
      if (
        e.target.tagName === "INPUT" ||
        e.target.tagName === "TEXTAREA" ||
        e.target.tagName === "SELECT"
      )
        return;
      if ((e.ctrlKey || e.metaKey) && isAnnotationActiveRef.current) {
        const keyLower = e.key.toLowerCase();
        if (keyLower === "z" && !e.shiftKey) {
          e.preventDefault();
          handleUndoAnnotation();
          return;
        }
        if ((keyLower === "z" && e.shiftKey) || keyLower === "y") {
          e.preventDefault();
          handleRedoAnnotation();
          return;
        }
      }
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
  }, [nextPage, prevPage, isBookRtl, handleUndoAnnotation, handleRedoAnnotation]);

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

  const activePanelRef = useRef(activePanel);
  activePanelRef.current = activePanel;
  const isAnnotationActiveRef = useRef(isAnnotationActive);
  isAnnotationActiveRef.current = isAnnotationActive;

  const togglePanel = useCallback((panelName) => {
    const next = activePanelRef.current === panelName ? null : panelName;
    if (next !== null) {
      isAnnotationActiveRef.current = false;
      setIsAnnotationActive(false);
    }
    activePanelRef.current = next;
    setActivePanel(next);
  }, []);

  const handleVisiblePageChange = useCallback(
    (p) => updateCurrentPage(p, false),
    [updateCurrentPage]
  );

  const handleToggleViewMode = useCallback(() => {
    handleSelectViewMode(viewMode === "vertical" ? "single" : "vertical");
  }, [viewMode, handleSelectViewMode]);

  const handleToggleAnnotation = useCallback(() => {
    const next = !isAnnotationActiveRef.current;
    if (next) {
      activePanelRef.current = null;
      setActivePanel(null);
      setAnnotationTool((prev) => (prev === "pan" ? "pen" : prev));
    }
    isAnnotationActiveRef.current = next;
    setIsAnnotationActive(next);
  }, []);

  const handleCloseAnnotation = useCallback(() => {
    isAnnotationActiveRef.current = false;
    setIsAnnotationActive(false);
  }, []);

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

  const handleOpenGoTo = useCallback(() => {
    setGoToInput(String(currentPageRef.current));
    togglePanel("goto");
  }, [togglePanel]);

  return (
    <div
      ref={viewerRootRef}
      dir={t.dir || "rtl"}
      className="fixed inset-0 flex flex-col overflow-hidden select-none z-[60]"
      style={{
        backgroundColor: themeCfg.bg,
        color: themeCfg.text,
      }}
    >
      {/* 1. Clean Top Viewer Bar */}
      <TopHeaderBar
        title={effectiveBook?.title}
        themeCfg={themeCfg}
        isDarkTheme={isDarkTheme}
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
        {/* Warm Blue-Light Eye Comfort Overlay */}
        {warmth > 0 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[55]"
            style={{
              backgroundColor: `rgba(255, 168, 76, ${Math.min(0.28, (warmth / 45) * 0.28).toFixed(3)})`,
              mixBlendMode: "multiply",
            }}
          />
        )}

        {/* Brief Action Feedback Toast */}
        {viewerToast && (
          <div
            role="status"
            data-viewer-ui="true"
            className="pointer-events-none fixed top-[calc(4.5rem+env(safe-area-inset-top,0px))] left-1/2 -translate-x-1/2 z-[110] px-4 py-2 rounded-xl border shadow-lg text-xs font-bold whitespace-nowrap"
            style={{
              backgroundColor: themeCfg.toolbar,
              borderColor: themeCfg.border,
              color: themeCfg.text,
            }}
          >
            {viewerToast}
          </div>
        )}
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-3 p-6">
            <Loader2 className="w-9 h-9 animate-spin text-primary" />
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
              onClick={() => initPdf(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer"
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
            annotationOpacity={annotationOpacity}
            annotationStylusOnly={annotationStylusOnly}
            annotationRevision={annotationRevision}
            onAnnotationChange={syncAnnotationMeta}
            onLinkNavigate={goToPage}
            bookId={bookId}
            scrollTriggerPage={scrollTriggerPage}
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
                  onLinkNavigate={goToPage}
                  disableLinks={isAnnotationActive}
                >
                  <PageAnnotationLayer
                    bookId={bookId}
                    pageNumber={currentPage}
                    active={isAnnotationActive}
                    tool={annotationTool}
                    color={annotationColor}
                    size={annotationStrokeWidth}
                    opacity={annotationOpacity}
                    stylusOnly={annotationStylusOnly}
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
            darkMode={isDarkTheme}
            theme={theme}
            outline={
              realPdfOutline.length > 0
                ? realPdfOutline
                : parsedInitialOutline.length > 0
                ? parsedInitialOutline
                : normalizeOutlineTree(
                    parseRawOutline(effectiveBook?.table_of_contents || effectiveBook?.toc),
                    totalPages
                  )
            }
            totalPages={totalPages}
            currentPage={currentPage}
            bookmarks={bookmarks.map((b) =>
              typeof b === "number" ? b : b.page
            )}
            annotatedPages={annotatedPages}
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
          <>
            <div
              data-viewer-ui="true"
              onClick={() => setActivePanel(null)}
              className="absolute inset-0 z-[80] bg-black/15"
            />
            <div
              dir={t.dir || "rtl"}
              data-viewer-ui="true"
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="absolute top-2 end-2 sm:end-4 w-80 sm:w-96 max-w-[calc(100vw-16px)] max-h-[75vh] flex flex-col rounded-2xl border shadow-2xl z-[85] overflow-hidden"
              style={{
                backgroundColor: themeCfg.toolbar,
                borderColor: themeCfg.border,
                color: themeCfg.text,
              }}
            >
              <div className="p-3 border-b border-current/10 flex items-center justify-between gap-2">
                <div className="relative flex-1 flex items-center">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        if (searchDebounceRef.current) {
                          clearTimeout(searchDebounceRef.current);
                          searchDebounceRef.current = null;
                          executeSearch(searchQuery);
                        } else if (searchResults.length > 0) {
                          jumpToSearchResult(
                            e.shiftKey ? activeSearchIndex - 1 : activeSearchIndex + 1
                          );
                        } else {
                          executeSearch(searchQuery);
                        }
                      }
                    }}
                    placeholder={t.idxSearchPlaceholder || "ابحث في الكتاب..."}
                    autoFocus
                    className="w-full ps-3 pe-8 py-1.5 rounded-xl border border-primary bg-transparent text-xs font-medium focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={handleClearSearch}
                      aria-label={t.clearBtn || "مسح"}
                      className="absolute end-1.5 w-6 h-6 rounded-lg flex items-center justify-center opacity-60 hover:opacity-100 hover:bg-current/10 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActivePanel(null)}
                  aria-label={t.close || "إغلاق"}
                  className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer touch-manipulation shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {searchResults.length > 0 && (
                <div className="px-3 py-1.5 border-b border-current/10 flex items-center justify-between text-[11px]">
                  <span className="font-bold opacity-80 tabular-nums">
                    {activeSearchIndex >= 0 ? activeSearchIndex + 1 : 0} / {searchResults.length}
                    {isSearching ? " ..." : ""}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => jumpToSearchResult(activeSearchIndex - 1)}
                      className="p-1 rounded-lg hover:bg-current/10 cursor-pointer"
                      title={t.tbPrev || "السابق"}
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => jumpToSearchResult(activeSearchIndex + 1)}
                      className="p-1 rounded-lg hover:bg-current/10 cursor-pointer"
                      title={t.tbNext || "التالي"}
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {isSearching && searchResults.length === 0 ? (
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
                        ? "border-primary bg-primary/10"
                        : "border-current/10 hover:border-primary"
                    }`}
                  >
                    <div className="text-[11px] font-bold text-primary dark:text-cyan-400">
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
          </>
        )}

        {activePanel === "settings" && (
          <ThemeComfortPanel
            show={true}
            theme={theme}
            onSelectTheme={handleChangeTheme}
            fitMode={fitMode}
            onSelectFitMode={handleSelectFitMode}
            brightness={brightness}
            onChangeBrightness={handleChangeBrightness}
            warmth={warmth}
            onChangeWarmth={handleChangeWarmth}
            contrastBoost={contrastBoost}
            onToggleContrastBoost={handleToggleContrastBoost}
            onResetComfort={handleResetComfort}
            onClose={() => setActivePanel(null)}
          />
        )}

        {activePanel === "goto" && (
          <GoToPanel
            show={true}
            value={goToInput}
            setValue={setGoToInput}
            totalPages={totalPages || 1}
            darkMode={isDarkTheme}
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

        {/* 3. Vertical Left-Side Pen / Annotation Rail */}
        {isAnnotationActive && (
          <AnnotationDock
            themeCfg={themeCfg}
            isDarkTheme={isDarkTheme}
            activeTool={annotationTool}
            onSelectTool={setAnnotationTool}
            activeColor={annotationColor}
            onSelectColor={setAnnotationColor}
            strokeWidth={annotationStrokeWidth}
            onChangeStrokeWidth={setAnnotationStrokeWidth}
            opacity={annotationOpacity}
            onChangeOpacity={setAnnotationOpacity}
            stylusOnly={annotationStylusOnly}
            onToggleStylusOnly={() => setAnnotationStylusOnly((v) => !v)}
            onUndo={handleUndoAnnotation}
            onRedo={handleRedoAnnotation}
            canRedo={canRedoAnnot}
            onClearPage={() => {
              if (handleClearPageAnnotations()) {
                showViewerToast(t.toastAnnotationsCleared || "تم مسح رسومات هذه الصفحة");
              }
            }}
            hasAnnotations={pageAnnotationCount > 0}
            onClose={handleCloseAnnotation}
          />
        )}
      </div>

      {/* 4. Clean Bottom Viewer Bar */}
      <BottomControlBar
        currentPage={currentPage}
        totalPages={totalPages}
        zoom={zoom}
        themeCfg={themeCfg}
        isFullscreen={isFullscreen}
        viewMode={viewMode}
        onToggleViewMode={handleToggleViewMode}
        onPrevPage={prevPage}
        onNextPage={nextPage}
        onOpenGoTo={handleOpenGoTo}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onResetZoom={handleResetZoom}
        onToggleFullscreen={toggleFullscreen}
        onToggleAnnotation={handleToggleAnnotation}
        isAnnotationActive={isAnnotationActive}
      />
    </div>
  );
}