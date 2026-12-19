import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Play,
  Pause,
  Square,
  SkipBack,
  SkipForward,
  RefreshCw,
  Volume2,
  X,
  Loader2,
  AlertCircle,
  SlidersHorizontal,
  Clock,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { intelligentAudioEngine } from "@/lib/intelligentReader/audioEngine";
import {
  loadReaderSettings,
  saveReaderSettings,
  PLAYBACK_SPEEDS,
} from "@/lib/intelligentReader/readerSettings";
import { useT } from "@/lib/i18n";

const SEGMENT_BADGE_MAP = {
  quran: {
    key: "readerSegQuran",
    fallback: "تلاوة قرآنية • الشيخ سعود الشريم",
    cls: "bg-emerald-500/20 text-emerald-300 border-emerald-500/35",
  },
  hadith: {
    key: "readerSegHadith",
    fallback: "حديث نبوي شريف",
    cls: "bg-sky-500/20 text-sky-300 border-sky-500/35",
  },
  dua: {
    key: "readerSegDua",
    fallback: "دعاء مأثور",
    cls: "bg-indigo-500/20 text-indigo-300 border-indigo-500/35",
  },
  arabic_quote: {
    key: "readerSegArabic",
    fallback: "نص عربي",
    cls: "bg-teal-500/20 text-teal-300 border-teal-500/35",
  },
  heading: {
    key: "readerSegHeading",
    fallback: "عنوان",
    cls: "bg-amber-500/20 text-amber-300 border-amber-500/35",
  },
  urdu_body: {
    key: "readerSegUrdu",
    fallback: "نص أردي",
    cls: "bg-amber-500/20 text-amber-300 border-amber-500/35",
  },
  english_body: {
    key: "readerSegEnglish",
    fallback: "نص إنجليزي • English",
    cls: "bg-blue-500/20 text-blue-300 border-blue-500/35",
  },
};

/**
 * DAR AL TAWHID — Compact, Docked Smart Audio Reader Bar
 * - Subscribes directly to intelligentAudioEngine (no parent re-render storm)
 * - Uses local scrollTop auto-centering (never fights PDF viewport scroll)
 * - Stacks cleanly with Pen Bar and Viewer Bottom Bar with zero overlap
 */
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
  onUpdateSettings,
}) {
  const t = useT() || {};
  const [snap, setSnap] = useState(() => intelligentAudioEngine.getSnapshot());
  const [settings, setSettings] = useState(
    () => readerSettingsProp || loadReaderSettings()
  );
  const [showOptions, setShowOptions] = useState(false);
  const [showDiacritizedLayer, setShowDiacritizedLayer] = useState(false);
  const sentenceScrollRef = useRef(null);
  const activeWordRef = useRef(null);

  // Subscribe ONLY while open so closing the bar incurs zero overhead
  useEffect(() => {
    if (!isOpen) return undefined;
    setSnap(intelligentAudioEngine.getSnapshot());
    return intelligentAudioEngine.subscribe((newSnap) => {
      setSnap(newSnap);
    });
  }, [isOpen]);

  useEffect(() => {
    if (readerSettingsProp) {
      setSettings(readerSettingsProp);
    }
  }, [readerSettingsProp]);

  useEffect(() => {
    const onSettingsChanged = (e) => {
      if (e.detail) setSettings(e.detail);
    };
    window.addEventListener("dat:reader-settings-changed", onSettingsChanged);
    return () =>
      window.removeEventListener(
        "dat:reader-settings-changed",
        onSettingsChanged
      );
  }, []);

  // Safe local-only scroll inside the sentence preview box (NEVER scrolls parent PDF viewport!)
  useEffect(() => {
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

  const sentences = useMemo(
    () => pageData?.sentences || intelligentAudioEngine.pageData?.sentences || [],
    [pageData]
  );

  const quranCount = useMemo(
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

  const currentSentence =
    snap.currentSentence || sentences[snap.sentenceIndex] || null;
  const totalSentenceCount =
    sentences.length ||
    snap.totalSentencesOnPage ||
    (currentSentence ? 1 : 0);
  const isPlaying = snap.playerState === "playing";
  const isPaused = snap.playerState === "paused";
  const isBuffering = snap.playerState === "loading" || extracting;
  const isError = snap.playerState === "error";
  const hasSentences = totalSentenceCount > 0 || Boolean(currentSentence);

  const isEnglishSentence =
    currentSentence?.language === "en" ||
    currentSentence?.segmentType === "english_body";
  const isUrduSentence =
    !isEnglishSentence &&
    (currentSentence?.language === "ur" ||
      (currentSentence?.segmentType === "urdu_body" &&
        currentSentence?.language !== "ar"));

  const activeSpeed =
    settings.defaultSpeed || settings.playbackSpeed || snap.playbackRate || 1;

  const cycleSpeed = () => {
    const idx = PLAYBACK_SPEEDS.indexOf(Number(activeSpeed));
    const nextSpeed =
      idx >= 0 && idx < PLAYBACK_SPEEDS.length - 1
        ? PLAYBACK_SPEEDS[idx + 1]
        : PLAYBACK_SPEEDS[0];
    updateSpeed(nextSpeed);
  };

  const segmentBadge =
    SEGMENT_BADGE_MAP[currentSentence?.segmentType] ||
    (isEnglishSentence
      ? SEGMENT_BADGE_MAP.english_body
      : isUrduSentence
      ? SEGMENT_BADGE_MAP.urdu_body
      : SEGMENT_BADGE_MAP.arabic_quote);

  const diacritizedPreviewText =
    currentSentence?.arabicDiacritizedText ||
    currentSentence?.diacritizationLayer?.diacritizedText ||
    currentSentence?.urduPronunciationText ||
    currentSentence?.linguisticProcessedText ||
    currentSentence?.originalText ||
    "";

  const diacritizedTokens = diacritizedPreviewText
    ? diacritizedPreviewText.split(/\s+/).filter(Boolean)
    : [];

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
      wordIndex: snap.wordIndex || 0,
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
    snap.completionStopMode === "sentence" ||
      snap.completionStopMode === "paragraph" ||
      snap.completionStopMode === "topic"
  );

  return (
    <div
      dir="rtl"
      data-viewer-ui="true"
      className="w-full shrink-0 z-30 border-t border-slate-700/80 bg-[#111827] text-white select-none"
    >
      <div className="max-w-5xl mx-auto px-2.5 sm:px-4 py-2 space-y-1.5">
        {/* Row 1: Compact Sentence Status & Live Word Preview */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            {extracting ? (
              <div className="flex items-center gap-2 text-xs text-amber-300 font-medium py-0.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span className="truncate">
                  {t.smartReaderExtracting || "جاري استخراج النص ومعالجته..."}
                </span>
              </div>
            ) : isError ? (
              <div className="flex items-center justify-between gap-2 text-xs text-rose-200 bg-rose-500/15 border border-rose-500/30 rounded-lg px-2.5 py-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
                  <span className="truncate">
                    {snap.errorMessage ||
                      t.smartReaderAudioError ||
                      "تعذر تشغيل الصوت، يرجى المحاولة مرة أخرى"}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {(snap.errorCode === "TEXT_EXTRACTION_FAILED" ||
                    snap.errorCode === "INVALID_TEXT" ||
                    snap.errorCode === "OCR_FAILED") &&
                    handleReExtract && (
                      <button
                        type="button"
                        onClick={handleReExtract}
                        className="px-2 py-0.5 rounded bg-amber-500/25 hover:bg-amber-500/40 text-amber-200 font-bold text-[11px] cursor-pointer"
                      >
                        OCR
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() =>
                      intelligentAudioEngine.playFrom({
                        sentenceIndex: snap.sentenceIndex || 0,
                        wordIndex: snap.wordIndex || 0,
                      })
                    }
                    className="px-2 py-0.5 rounded bg-rose-500/30 hover:bg-rose-500/45 text-white font-bold text-[11px] cursor-pointer"
                  >
                    {t.readerRetry || "إعادة"}
                  </button>
                </div>
              </div>
            ) : currentSentence ? (
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold ${segmentBadge.cls}`}
                  >
                    {t[segmentBadge.key] || segmentBadge.fallback}
                  </span>

                  <button
                    type="button"
                    onClick={() => setShowDiacritizedLayer((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold transition-colors cursor-pointer ${
                      showDiacritizedLayer
                        ? "bg-violet-500/25 border-violet-400/50 text-violet-200"
                        : "bg-white/5 hover:bg-white/10 border-white/15 text-slate-300"
                    }`}
                    title={
                      t.readerToggleLayerTip ||
                      "التبديل بين النص الأصلي للكتاب وطبقة التشكيل والمعالجة اللغوية المستقلة"
                    }
                  >
                    <span>
                      {showDiacritizedLayer
                        ? t.readerDiacritizedLayer || "طبقة التشكيل والنطق المستقلة"
                        : t.readerOriginalTextLayer || "النص الأصلي"}
                    </span>
                  </button>

                  {currentSentence.quranUnverifiedNotice && (
                    <span
                      className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-bold"
                      title={
                        t.readerUnverifiedQuranBadge ||
                        "نص غير متحقق كمصحف (يُقرأ كنص عادي)"
                      }
                    >
                      {t.readerUnverifiedQuranBadge ||
                        "نص غير متحقق كمصحف (يُقرأ كنص عادي)"}
                    </span>
                  )}

                  {Number(currentSentence.uncertainWordCount || 0) > 0 && (
                    <span
                      className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-bold"
                      title={
                        t.readerUncertainWordTip ||
                        "كلمة غير مؤكدة في الاستخراج — لم يتم تخمينها"
                      }
                    >
                      {(
                        t.readerUncertainWordsBadge || "كلمات غير مؤكدة: {count}"
                      ).replace("{count}", String(currentSentence.uncertainWordCount))}
                    </span>
                  )}

                  {currentSentence.continuesToNextPage && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-cyan-500/20 border border-cyan-500/35 text-cyan-300 text-[10px] font-bold">
                      {t.readerContinuesNextPage || "متصل بالصفحة التالية"}
                    </span>
                  )}

                  {hasActiveCompletionMode && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/35 text-amber-300 text-[10px] font-bold">
                      <Clock className="w-3 h-3" />
                      <span>
                        {snap.completionStopMode === "sentence"
                          ? t.readerStoppingSentence || "توقف بعد الجملة"
                          : snap.completionStopMode === "paragraph"
                          ? t.readerStoppingParagraph || "توقف بعد الفقرة"
                          : t.readerStoppingTopic || "توقف بعد الموضوع"}
                      </span>
                    </span>
                  )}
                </div>

                {/* Local-scrolling active sentence preview (Original Layer vs Independent Diacritized Layer) */}
                <div
                  ref={sentenceScrollRef}
                  dir={isEnglishSentence ? "ltr" : "rtl"}
                  className={`relative text-xs sm:text-sm text-slate-100 ${
                    isUrduSentence ? "leading-[2.05]" : "leading-relaxed"
                  } max-h-14 sm:max-h-16 overflow-y-auto pr-0.5`}
                  style={{
                    fontFamily: isEnglishSentence
                      ? "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
                      : isUrduSentence
                      ? "'Noto Nastaliq Urdu', 'Jameel Noori Nastaleeq', 'Urdu Typesetting', 'Amiri', serif"
                      : "'Amiri', 'Traditional Arabic', serif",
                  }}
                >
                  {(currentSentence.words || []).length > 0
                    ? currentSentence.words.map((wObj, idx) => {
                        const resolvedIdx =
                          typeof wObj?.wordIndex === "number"
                            ? wObj.wordIndex
                            : idx;
                        const origWordText =
                          typeof wObj === "string"
                            ? wObj
                            : wObj.text || wObj.word || "";
                        const wordText =
                          showDiacritizedLayer &&
                          diacritizedTokens.length === currentSentence.words.length
                            ? diacritizedTokens[idx]
                            : showDiacritizedLayer && wObj?.spokenForm
                            ? wObj.spokenForm
                            : origWordText;
                        const isActiveWord =
                          resolvedIdx === snap.wordIndex &&
                          (isPlaying || isPaused);
                        const isUncertainWord = Boolean(wObj?.isUncertain);
                        return (
                          <span
                            key={wObj?.wordId || idx}
                            data-word-id={wObj?.wordId}
                            data-word-index={resolvedIdx}
                            data-uncertain={isUncertainWord ? "true" : "false"}
                            ref={isActiveWord ? activeWordRef : null}
                            onClick={() =>
                              intelligentAudioEngine.playFrom({
                                sentenceIndex: snap.sentenceIndex,
                                wordIndex: resolvedIdx,
                              })
                            }
                            title={
                              isUncertainWord
                                ? t.readerUncertainWordTip ||
                                  "كلمة غير مؤكدة في الاستخراج — لم يتم تخمينها"
                                : undefined
                            }
                            className={`inline-block mx-0.5 px-1 py-0.2 rounded cursor-pointer transition-colors ${
                              isActiveWord
                                ? "bg-amber-400 text-slate-950 font-bold"
                                : isUncertainWord
                                ? "border-b-2 border-dashed border-amber-400/80 text-amber-200 hover:bg-white/10"
                                : showDiacritizedLayer
                                ? "text-violet-200 hover:bg-white/10"
                                : "hover:bg-white/10"
                            }`}
                          >
                            {wordText}
                          </span>
                        );
                      })
                    : showDiacritizedLayer
                    ? diacritizedPreviewText
                    : currentSentence.originalText || currentSentence.text}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 text-xs text-slate-300 py-0.5">
                <span className="truncate">
                  {t.smartReaderNoText || "اضغط تشغيل لبدء القراءة الصوتية لهذه الصفحة"}
                </span>
                {handleReExtract && (
                  <button
                    type="button"
                    onClick={handleReExtract}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 font-bold text-[11px] shrink-0 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{t.readerExtractBtn || "استخراج"}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Counter & Close */}
          <div className="flex items-center gap-1.5 shrink-0">
            {hasSentences && (
              <span className="px-2 py-0.5 rounded-md bg-white/10 text-[10px] font-bold text-amber-300 tabular-nums">
                {(snap.sentenceIndex || 0) + 1} / {totalSentenceCount}
              </span>
            )}
            {onClose && (
              <button
                type="button"
                onClick={() => {
                  intelligentAudioEngine.pause("immediate");
                  onClose();
                }}
                className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer"
                title={t.smartReaderClose || "إغلاق شريط القارئ"}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Clean Transport + Speed + Re-OCR + Collapsible Options */}
        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/10">
          {/* Primary Playback Controls */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handlePrev}
              disabled={!hasSentences}
              className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-slate-200 disabled:opacity-35 transition-colors cursor-pointer"
              title={t.smartReaderPrev || "الجملة السابقة"}
            >
              <SkipForward className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleTogglePlay}
              disabled={extracting}
              className="h-8 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-xs disabled:opacity-40 transition-colors active:scale-95 cursor-pointer"
              title={
                isPlaying
                  ? t.smartReaderPause || "إيقاف مؤقت"
                  : t.smartReaderPlay || "تشغيل القراءة"
              }
            >
              {isBuffering ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" />
              )}
              <span>
                {isPlaying
                  ? t.smartReaderPause || "إيقاف"
                  : isPaused
                  ? t.readerResume || "متابعة"
                  : t.smartReaderPlay || "تشغيل"}
              </span>
            </button>

            <button
              type="button"
              onClick={handleStop}
              disabled={!isPlaying && !isPaused && !isBuffering}
              className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-slate-200 disabled:opacity-30 transition-colors cursor-pointer"
              title={t.readerStopFull || "إيقاف كامل"}
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>

            <button
              type="button"
              onClick={handleNext}
              disabled={!hasSentences}
              className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-slate-200 disabled:opacity-35 transition-colors cursor-pointer"
              title={t.smartReaderNext || "الجملة التالية"}
            >
              <SkipBack className="w-4 h-4" />
            </button>
          </div>

          {/* Secondary Utility Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={cycleSpeed}
              title={t.readerSpeedTip || "سرعة القراءة"}
              className="h-7 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/10 text-amber-300 font-bold text-[11px] transition-colors cursor-pointer tabular-nums"
            >
              {activeSpeed}x
            </button>

            {handleReExtract && (
              <button
                type="button"
                onClick={handleReExtract}
                disabled={extracting}
                title={t.smartReaderRetry || "إعادة استخراج النص (OCR)"}
                className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 disabled:opacity-40 transition-colors cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${extracting ? "animate-spin" : ""}`}
                />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowOptions((v) => !v)}
              className={`h-7 px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                showOptions || hasActiveCompletionMode
                  ? "bg-emerald-600/25 border-emerald-500/50 text-emerald-200"
                  : "bg-white/10 hover:bg-white/20 border-white/10 text-slate-200"
              }`}
              title={t.readerOptionsTip || "خيارات الإكمال والانتقال السريع"}
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span className="hidden xs:inline sm:inline">
                {t.readerOptionsBtn || "خيارات"}
              </span>
              {showOptions ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronUp className="w-3 h-3" />
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Options Drawer: Completion Stop Modes & Quick Category Jump */}
        {showOptions && (
          <div className="pt-1.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
            {/* Linguistic Completion Stop Modes */}
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-[10px] text-slate-400 font-bold ml-1">
                {t.readerStopAfterLabel || "التوقف عند:"}
              </span>
              {[
                { id: "sentence", label: t.readerStopSentence || "إكمال الجملة" },
                { id: "paragraph", label: t.readerStopParagraph || "إكمال الفقرة" },
                { id: "topic", label: t.readerStopTopic || "إكمال الموضوع" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={!hasSentences || extracting}
                  onClick={() =>
                    intelligentAudioEngine.setCompletionStopMode(m.id)
                  }
                  className={`px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-35 ${
                    snap.completionStopMode === m.id
                      ? "bg-amber-400 text-slate-950 border-amber-300"
                      : "bg-white/10 hover:bg-white/20 border-white/10 text-slate-200"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Quick Category Jump */}
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-[10px] text-slate-400 font-bold ml-1">
                {t.readerQuickJumpLabel || "انتقال سريع:"}
              </span>
              <button
                type="button"
                disabled={!hasSentences}
                onClick={() =>
                  intelligentAudioEngine.jumpToSegmentType("quran", 1)
                }
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-35 ${
                  currentSentence?.segmentType === "quran"
                    ? "bg-emerald-500/25 border-emerald-400/50 text-emerald-200"
                    : "bg-white/10 hover:bg-emerald-500/20 border-white/10 text-emerald-300"
                }`}
              >
                <Volume2 className="w-3 h-3 text-emerald-400 shrink-0" />
                <span>
                  {t.readerJumpVerses || "الآيات"}
                  {quranCount > 0 ? ` (${quranCount})` : ""}
                </span>
              </button>

              <button
                type="button"
                disabled={!hasSentences}
                onClick={() =>
                  intelligentAudioEngine.jumpToSegmentType("hadith", 1)
                }
                className={`px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-35 ${
                  currentSentence?.segmentType === "hadith" ||
                  currentSentence?.segmentType === "dua" ||
                  currentSentence?.segmentType === "arabic_quote"
                    ? "bg-sky-500/25 border-sky-400/50 text-sky-200"
                    : "bg-white/10 hover:bg-sky-500/20 border-white/10 text-sky-300"
                }`}
              >
                {t.readerJumpHadith || "الأحاديث"}
              </button>

              <button
                type="button"
                disabled={!hasSentences}
                onClick={() =>
                  intelligentAudioEngine.jumpToSegmentType("urdu", 1)
                }
                className={`px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-35 ${
                  currentSentence?.segmentType === "urdu_body" ||
                  currentSentence?.segmentType === "heading"
                    ? "bg-amber-500/25 border-amber-400/50 text-amber-200"
                    : "bg-white/10 hover:bg-amber-500/20 border-white/10 text-amber-200"
                }`}
              >
                {t.readerJumpBody || "النص"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default React.memo(IntelligentAudioPlayer);
