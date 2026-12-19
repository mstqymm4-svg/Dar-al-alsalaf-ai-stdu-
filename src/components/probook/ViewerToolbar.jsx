import React, { useState } from "react";
import {
  ArrowRight,
  Search,
  Bookmark,
  BookmarkCheck,
  ZoomIn,
  ZoomOut,
  ChevronRight,
  ChevronLeft,
  Maximize2,
  Minimize2,
  Sun,
  EyeOff,
  Eye,
  BookMarked,
  PenTool,
  Highlighter,
  Eraser,
  Type,
  Undo2,
  Redo2,
  Trash2,
  MousePointer,
  X,
  Volume2,
  Sparkles,
  ScrollText,
  FileText,
} from "lucide-react";
import { useT } from "@/lib/i18n";

const PEN_COLORS = [
  { id: "red", value: "#EF4444", key: "colorRed", fallback: "أحمر" },
  { id: "amber", value: "#F59E0B", key: "colorAmber", fallback: "ذهبي" },
  { id: "emerald", value: "#10B981", key: "colorEmerald", fallback: "أخضر" },
  { id: "blue", value: "#3B82F6", key: "colorBlue", fallback: "أزرق" },
  { id: "purple", value: "#8B5CF6", key: "colorPurple", fallback: "بنفسجي" },
  { id: "pink", value: "#EC4899", key: "colorPink", fallback: "وردي" },
  { id: "cyan", value: "#06B6D4", key: "colorCyan", fallback: "سماوي" },
  { id: "ink", value: "#1E293B", key: "colorInk", fallback: "حبر داكن" },
];

const PEN_STROKE_WIDTHS = [
  { width: 2, key: "sizeFine", fallback: "رفيع", dot: 5 },
  { width: 4, key: "sizeMedium", fallback: "متوسط", dot: 8 },
  { width: 7, key: "sizeBold", fallback: "عريض", dot: 11 },
  { width: 12, key: "sizeXBold", fallback: "سميك جداً", dot: 14 },
];

/**
 * Top Header Bar — Clean, single-purpose book header (Back, TOC, Title, Search, Bookmark, Theme)
 */
const TopHeaderBarInner = function TopHeaderBar({
  title,
  themeCfg,
  currentPage,
  totalPages,
  isBookmarked,
  activePanel,
  onBack,
  onTogglePanel,
  onToggleBookmark,
}) {
  const t = useT() || {};

  const progressPct =
    totalPages > 0
      ? Math.min(100, Math.round((currentPage / totalPages) * 100))
      : 0;

  return (
    <header
      className="shrink-0 z-30 border-b select-none"
      style={{
        backgroundColor: themeCfg?.toolbar || "#FFFFFF",
        borderColor: themeCfg?.border || "#E2E8F0",
        color: themeCfg?.text || "#0F172A",
      }}
    >
      <div className="max-w-7xl mx-auto px-2 sm:px-4 h-12 flex items-center justify-between gap-2">
        {/* RTL Start: Back + TOC + Book Title */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xl border border-current/15 hover:bg-current/5 text-xs font-bold transition-colors active:scale-95 shrink-0 cursor-pointer"
            title={t.backToLib || "رجوع"}
          >
            <ArrowRight className="w-4 h-4" />
            <span className="hidden sm:inline">{t.backBtn || "رجوع"}</span>
          </button>

          <button
            type="button"
            onClick={() => onTogglePanel?.("toc")}
            className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-xl border text-xs font-bold transition-colors shrink-0 cursor-pointer ${
              activePanel === "toc"
                ? "bg-emerald-600 text-white border-emerald-600"
                : "bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-700 dark:text-emerald-400 border-emerald-600/20"
            }`}
            title={t.idxTitle || "الفهرس"}
          >
            <BookMarked className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{t.idxTitle || "الفهرس"}</span>
          </button>

          <h1 className="text-xs sm:text-sm font-bold truncate leading-tight">
            {title}
          </h1>
        </div>

        {/* RTL End: Search, Bookmark, Eye Comfort / Theme */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onTogglePanel?.("search")}
            className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              activePanel === "search"
                ? "bg-emerald-600 text-white"
                : "hover:bg-current/10"
            }`}
            title={t.tbSearch || "بحث في الكتاب"}
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleBookmark}
            className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              isBookmarked
                ? "bg-amber-500/20 text-amber-500 border border-amber-500/30"
                : "hover:bg-current/10"
            }`}
            title={t.tbBookmark || "علامة مرجعية"}
          >
            {isBookmarked ? (
              <BookmarkCheck className="w-4 h-4 fill-amber-500 text-amber-500" />
            ) : (
              <Bookmark className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onTogglePanel?.("settings")}
            className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              activePanel === "settings"
                ? "bg-emerald-600 text-white"
                : "hover:bg-current/10 text-amber-500"
            }`}
            title={t.tbTheme || "المظهر وراحة العين"}
          >
            <Sun className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Slim Reading Progress Bar */}
      <div className="h-[2px] w-full bg-current/10 overflow-hidden">
        <div
          className="h-full bg-emerald-600 transition-[width] duration-200"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </header>
  );
};

export const TopHeaderBar = React.memo(TopHeaderBarInner);

/**
 * Docked Pen, Highlighter & Notes Bar — Stacks cleanly above Audio Bar & Bottom Bar (ZERO overlap!)
 */
const AnnotationDockInner = function AnnotationDock({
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
  onClose,
}) {
  const t = useT() || {};
  if (!isOpen) return null;

  const tools = [
    {
      id: "pan",
      icon: MousePointer,
      label: t.penPan || "تحريك",
      tip: t.penPanTip || "تحريك وتصفح الصفحات",
    },
    {
      id: "pen",
      icon: PenTool,
      label: t.penDraw || "قلم",
      tip: t.penDrawTip || "قلم كتابة حر",
    },
    {
      id: "highlighter",
      icon: Highlighter,
      label: t.penHighlight || "تظليل",
      tip: t.penHighlightTip || "قلم تظليل شفاف",
    },
    {
      id: "text",
      icon: Type,
      label: t.penText || "ملاحظة",
      tip: t.penTextTip || "إضافة ملاحظة نصية على الصفحة",
    },
    {
      id: "eraser",
      icon: Eraser,
      label: t.penEraser || "ممحاة",
      tip: t.penEraserTip || "ممحاة (مرّر فوق الرسم لمسحه)",
    },
    {
      id: "laser",
      icon: Sparkles,
      label: t.penLaser || "ليزر",
      tip: t.penLaserTip || "مؤشر ليزر يختفي تلقائياً",
    },
  ];

  const showColors = activeTool !== "pan" && activeTool !== "eraser";
  const showWidths = activeTool !== "pan" && activeTool !== "text";

  return (
    <div
      dir="rtl"
      className="w-full shrink-0 z-30 border-t border-slate-700/80 bg-[#0F172A] text-white select-none"
    >
      <div className="max-w-6xl mx-auto px-2 sm:px-4 py-1.5 flex items-center justify-start sm:justify-center gap-2 overflow-x-auto no-scrollbar">
        {/* 1. Pen Tools */}
        <div className="flex items-center gap-0.5 bg-white/5 p-0.5 rounded-xl border border-white/10 shrink-0">
          {tools.map((tool) => {
            const Icon = tool.icon;
            const active = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onSelectTool?.(tool.id)}
                title={tool.tip}
                className={`inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer shrink-0 ${
                  active
                    ? "bg-emerald-600 text-white shadow-xs"
                    : "hover:bg-white/10 text-slate-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden md:inline">{tool.label}</span>
              </button>
            );
          })}
        </div>

        {/* 2. Color Swatches */}
        {showColors && (
          <div className="flex items-center gap-1.5 px-2 h-8 bg-white/5 rounded-xl border border-white/10 shrink-0">
            {PEN_COLORS.map((c) => {
              const selected =
                String(activeColor || "").toLowerCase() ===
                c.value.toLowerCase();
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectColor?.(c.value)}
                  title={t[c.key] || c.fallback}
                  className={`w-4 h-4 sm:w-5 sm:h-5 rounded-full transition-transform cursor-pointer shrink-0 ${
                    selected
                      ? "scale-120 ring-2 ring-white ring-offset-1 ring-offset-slate-900"
                      : "opacity-80 hover:opacity-100 hover:scale-110"
                  }`}
                  style={{ backgroundColor: c.value }}
                />
              );
            })}
          </div>
        )}

        {/* 3. Stroke Widths */}
        {showWidths && (
          <div className="flex items-center gap-0.5 bg-white/5 p-0.5 rounded-xl border border-white/10 shrink-0">
            {PEN_STROKE_WIDTHS.map((sw) => {
              const selected = Number(strokeWidth) === sw.width;
              return (
                <button
                  key={sw.width}
                  type="button"
                  onClick={() => onChangeStrokeWidth?.(sw.width)}
                  title={t[sw.key] || sw.fallback}
                  className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                    selected
                      ? "bg-emerald-500/25 ring-1 ring-emerald-400"
                      : "hover:bg-white/10"
                  }`}
                >
                  <span
                    className="rounded-full"
                    style={{
                      width: `${sw.dot}px`,
                      height: `${sw.dot}px`,
                      backgroundColor:
                        activeTool === "eraser"
                          ? "#FB7185"
                          : activeColor || "#10B981",
                    }}
                  />
                </button>
              );
            })}
          </div>
        )}

        {/* 4. Undo / Redo / Clear / Close */}
        <div className="flex items-center gap-1 border-r border-white/15 pr-2 shrink-0">
          <button
            type="button"
            onClick={onUndo}
            disabled={!hasAnnotations}
            title={t.penUndo || "تراجع"}
            className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title={t.penRedo || "إعادة"}
            className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClearPage}
            disabled={!hasAnnotations}
            title={t.penClearPage || "مسح رسومات هذه الصفحة"}
            className="w-7 h-7 rounded-lg hover:bg-rose-500/20 text-rose-400 flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title={t.penClose || "إغلاق شريط القلم"}
            className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

export const AnnotationDock = React.memo(AnnotationDockInner);

/**
 * Clean, Uncluttered Bottom Control Bar — Fits comfortably across mobile, tablet, and desktop
 * without duplicating TopHeaderBar controls.
 */
const BottomControlBarInner = function BottomControlBar({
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
  onFitPage,
  onToggleFullscreen,
  onToggleAnnotation,
  isAnnotationActive = false,
  audioPlayerState = "idle",
}) {
  const t = useT() || {};
  const [isHidden, setIsHidden] = useState(false);

  const isAudioPlaying = audioPlayerState === "playing";

  if (isHidden) {
    return (
      <button
        type="button"
        onClick={() => setIsHidden(false)}
        className="fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] left-3 z-40 px-3 py-1.5 rounded-full border shadow-lg flex items-center gap-1.5 text-xs font-bold transition-transform hover:scale-105 active:scale-95 cursor-pointer"
        style={{
          backgroundColor: themeCfg?.toolbar || "#FFFFFF",
          borderColor: themeCfg?.border || "#E2E8F0",
          color: themeCfg?.text || "#0F172A",
        }}
        title={t.tbShow || "إظهار شريط العارض"}
      >
        <Eye className="w-3.5 h-3.5 text-emerald-600" />
        <span className="tabular-nums">
          {currentPage} / {totalPages || 1}
        </span>
      </button>
    );
  }

  return (
    <footer
      dir="rtl"
      data-viewer-ui="true"
      className="shrink-0 z-30 border-t px-2 sm:px-4 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] select-none"
      style={{
        backgroundColor: themeCfg?.toolbar || "#FFFFFF",
        borderColor: themeCfg?.border || "#E2E8F0",
        color: themeCfg?.text || "#0F172A",
      }}
    >
      <div className="max-w-5xl mx-auto flex items-center justify-between gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar">
        {/* 1. Page Navigation */}
        <div className="flex items-center gap-0.5 bg-current/5 p-0.5 rounded-xl shrink-0">
          <button
            type="button"
            onClick={onPrevPage}
            disabled={currentPage <= 1}
            className="w-8 h-8 rounded-lg hover:bg-current/10 flex items-center justify-center disabled:opacity-30 transition-colors active:scale-95 cursor-pointer"
            title={t.tbPrev || "الصفحة السابقة"}
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onOpenGoTo}
            className="h-8 px-2.5 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-700 dark:text-emerald-300 border border-emerald-600/25 text-xs font-bold tabular-nums transition-colors min-w-[64px] text-center cursor-pointer"
            title={t.tbGoTo || "الانتقال إلى صفحة"}
          >
            {currentPage} <span className="opacity-50">/</span>{" "}
            {totalPages || 1}
          </button>

          <button
            type="button"
            onClick={onNextPage}
            disabled={totalPages > 0 && currentPage >= totalPages}
            className="w-8 h-8 rounded-lg hover:bg-current/10 flex items-center justify-center disabled:opacity-30 transition-colors active:scale-95 cursor-pointer"
            title={t.tbNext || "الصفحة التالية"}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>

        {/* 2. View Mode + Zoom */}
        <div className="flex items-center gap-1 shrink-0">
          {onToggleViewMode && (
            <button
              type="button"
              onClick={onToggleViewMode}
              className="h-8 px-2 rounded-xl bg-current/5 hover:bg-current/10 border border-current/10 flex items-center justify-center gap-1 text-xs font-bold transition-colors cursor-pointer"
              title={
                viewMode === "vertical"
                  ? t.viewModeScroll || "تمرير عمودي"
                  : t.viewModeSingle || "صفحة مفردة"
              }
            >
              {viewMode === "vertical" ? (
                <ScrollText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              )}
              <span className="hidden md:inline text-[11px]">
                {viewMode === "vertical"
                  ? t.viewModeScroll || "تمرير عمودي"
                  : t.viewModeSingle || "صفحة مفردة"}
              </span>
            </button>
          )}

          <div className="flex items-center gap-0.5 bg-current/5 p-0.5 rounded-xl">
            <button
              type="button"
              onClick={onZoomOut}
              disabled={zoom <= 0.6}
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg hover:bg-current/10 flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer"
              title={t.tbZoomOut || "تصغير"}
            >
              <ZoomOut className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>

            <button
              type="button"
              onClick={onResetZoom}
              className="px-1.5 h-7 rounded-lg hover:bg-current/10 text-[11px] font-bold tabular-nums min-w-[40px] text-center transition-colors cursor-pointer"
              title={t.tbResetZoom || "100%"}
            >
              {Math.round(zoom * 100)}%
            </button>

            <button
              type="button"
              onClick={onZoomIn}
              disabled={zoom >= 4}
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg hover:bg-current/10 flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer"
              title={t.tbZoomIn || "تكبير"}
            >
              <ZoomIn className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>

            {onFitPage && (
              <button
                type="button"
                onClick={onFitPage}
                className="px-1.5 h-7 rounded-lg hover:bg-current/10 text-[10px] font-bold whitespace-nowrap transition-colors cursor-pointer hidden md:inline-flex items-center"
                title={t.fitPage || "ملاءمة الصفحة"}
              >
                {t.fitPage || "ملاءمة"}
              </button>
            )}
          </div>
        </div>

        {/* 3. Smart Reader & Pen Toggles + Display Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleAudioOpen}
            className={`h-8 px-2.5 sm:px-3 rounded-xl flex items-center justify-center gap-1.5 text-xs font-bold transition-colors cursor-pointer ${
              isAudioOpen || isAudioPlaying
                ? "bg-emerald-600 text-white shadow-xs"
                : "bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-700 dark:text-emerald-300 border border-emerald-600/25"
            }`}
            title={t.smartReaderTitle || "القارئ الصوتي الذكي"}
          >
            <Volume2
              className={`w-4 h-4 shrink-0 ${
                isAudioPlaying ? "animate-pulse" : ""
              }`}
            />
            <span className="text-[11px] whitespace-nowrap">
              {t.smartReaderBtn || "القارئ"}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleAnnotation}
            className={`h-8 px-2.5 rounded-xl flex items-center justify-center gap-1 text-xs font-bold transition-colors cursor-pointer ${
              isAnnotationActive
                ? "bg-amber-500 text-slate-950 shadow-xs"
                : "bg-current/5 hover:bg-current/10 border border-current/10"
            }`}
            title={t.penToolTitle || "قلم الكتابة والتظليل"}
          >
            <PenTool className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline text-[11px]">
              {t.penDraw || "القلم"}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            className="w-8 h-8 rounded-xl hover:bg-current/10 hidden sm:flex items-center justify-center transition-colors cursor-pointer"
            title={t.tbFullscreen || "ملء الشاشة"}
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsHidden(true)}
            className="w-8 h-8 rounded-xl hover:bg-current/10 flex items-center justify-center opacity-70 hover:opacity-100 transition-colors cursor-pointer"
            title={t.tbHide || "إخفاء الشريط"}
          >
            <EyeOff className="w-4 h-4" />
          </button>
        </div>
      </div>
    </footer>
  );
};

export const BottomControlBar = React.memo(BottomControlBarInner);