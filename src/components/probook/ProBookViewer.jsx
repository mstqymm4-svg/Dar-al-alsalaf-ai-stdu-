import React, { useState, useEffect, useCallback, useRef } from "react";
import { Loader2, AlertCircle, RotateCcw, X } from "lucide-react";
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
      return next;
    });
  }, []);

  const [scrollTriggerPage, setScrollTriggerPage] = useState(null);
  const viewerRootRef = useRef(null);
  const touchStartX = useRef(null);
  const touchStartY = useRef(null);
  const autoContinueNextPageRef = useRef(null);
  const pageDataMapRef = useRef(pageDataMap);
  const isPassiveScrollRef = useRef(false);
  const isAudioOpenRef = useRef(isAudioOpen);
  isAudioOpenRef.current = isAudioOpen;

  useEffect(() => {
    pageDataMapRef.current = pageDataMap;
  }, [pageDataMap]);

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

  // Load saved bookmarks
  useEffect(() => {
    try {
      const savedBm = localStorage.getItem(`dau_bookmarks_${bookId}`);
      if (savedBm) setBookmarks(JSON.parse(savedBm));
    } catch {}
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
      const savedPos = rememberPos
        ? loadReadingPosition(
            bookId,
            computeFileFingerprint(effectiveBook)
          )
        : null;
      const targetStartPage =
        initialPage && Number(initialPage) > 1
          ? Number(initialPage)
          : savedPos?.pageNumber || Number(initialPage) || 1;
      const validInit = Math.min(Math.max(1, targetStartPage), count);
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
          pageDataMapRef.current = {
            ...(pageDataMapRef.current || {}),
            [targetPageNumber]: data,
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

  const nextPage = useCallback(() => {
    const step = viewMode === "spread" ? 2 : 1;
    const maxPage = totalPages > 0 ? totalPages : currentPage + step;
    const clamped = Math.min(maxPage, currentPage + step);
    updateCurrentPage(clamped, true, false);
  }, [viewMode, totalPages, currentPage, updateCurrentPage]);

  const prevPage = useCallback(() => {
    const step = viewMode === "spread" ? 2 : 1;
    const clamped = Math.max(1, currentPage - step);
    updateCurrentPage(clamped, true, false);
  }, [viewMode, currentPage, updateCurrentPage]);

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

  // Fullscreen toggle
  const toggleFullscreen = useCallback(() => {
    const el = viewerRootRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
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

  // In-Book Full-Text Search (debounced + progressive batches + Arabic diacritic normalization)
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
      setIsSearching(false);
      return;
    }

    const runId = ++searchAbortRef.current;
    setIsSearching(true);

    searchDebounceRef.current = setTimeout(async () => {
      const stripDiacritics = (s) =>
        String(s || "")
          .toLowerCase()
          .replace(/[\u064B-\u065F\u0670]/g, "")
          .replace(/[أإآٱ]/g, "ا");
      const normNeedle = stripDiacritics(trimmed);
      const matches = [];
      const maxPagesToScan = Math.min(totalPages, 250);

      for (let p = 1; p <= maxPagesToScan; p++) {
        if (searchAbortRef.current !== runId) return;
        const text = await extractPageText(pdfDoc, p);
        if (text) {
          const normText = stripDiacritics(text);
          const idx = normText.indexOf(normNeedle);
          if (idx >= 0) {
            const start = Math.max(0, idx - 35);
            const end = Math.min(text.length, idx + trimmed.length + 45);
            const snippet =
              (start > 0 ? "..." : "") +
              text.slice(start, end) +
              (end < text.length ? "..." : "");
            matches.push({ page: p, snippet });
            if (matches.length >= 40) break;
          }
        }
        // Stream intermediate matches & yield main thread every 15 pages
        if (p % 15 === 0) {
          if (searchAbortRef.current !== runId) return;
          if (matches.length > 0) setSearchResults([...matches]);
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      if (searchAbortRef.current === runId) {
        setSearchResults(matches);
        setIsSearching(false);
      }
    }, 260);
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e) => {
      if (
        e.target.tagName === "INPUT" ||
        e.target.tagName === "TEXTAREA" ||
        e.target.tagName === "SELECT"
      )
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

  // Touch swipe navigation for single page mode
  const handleTouchStart = (e) => {
    if (
      (isAnnotationActive && annotationTool !== "pan") ||
      viewMode === "vertical" ||
      zoom > 1.15 ||
      e.touches.length !== 1
    )
      return;
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e) => {
    if (
      (isAnnotationActive && annotationTool !== "pan") ||
      viewMode === "vertical" ||
      touchStartX.current === null ||
      e.changedTouches.length !== 1
    )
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
    setZoom((z) => Math.min(2.5, +(z + 0.15).toFixed(2)));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)));
  }, []);

  const handleResetZoom = useCallback(() => {
    setZoom(1.0);
  }, []);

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
        className="relative flex-1 min-h-0 flex flex-col items-center justify-center overflow-hidden"
        style={{
          filter: brightness < 100 ? `brightness(${brightness}%)` : undefined,
        }}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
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
            <div className="flex items-center justify-center gap-3 my-auto max-w-full">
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
            isRTL={true}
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
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {isSearching ? (
                <div className="text-xs opacity-70 py-4 text-center">
                  {t.searchingPages || "جاري البحث في صفحات الكتاب..."}
                </div>
              ) : searchResults.length > 0 ? (
                searchResults.map((res, idx) => (
                  <button
                    key={`sr-${idx}`}
                    type="button"
                    onClick={() => {
                      goToPage(res.page);
                      setActivePanel(null);
                    }}
                    className="w-full text-start p-2.5 rounded-xl border border-current/10 hover:border-emerald-600 transition-colors space-y-1"
                  >
                    <div className="text-[11px] font-bold text-emerald-600">
                      {t.pageNo || "ص"} {res.page}
                    </div>
                    <div className="text-xs opacity-85 line-clamp-2">
                      {res.snippet}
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
        onToggleFullscreen={toggleFullscreen}
        onToggleAnnotation={handleToggleAnnotation}
        isAnnotationActive={isAnnotationActive}
        audioPlayerState={audioPlayerState}
      />
    </div>
  );
}