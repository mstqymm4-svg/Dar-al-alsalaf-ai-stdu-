import React, { useState, useEffect, useRef, useCallback } from "react";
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
  Moon,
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
  Sparkles,
  ScrollText,
  FileText,
  Underline,
  ArrowUpRight,
  Square,
  Feather,
  Shapes,
  ArrowLeftRight,
  PanelLeftClose,
  PanelRightClose,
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

const OPACITY_PRESETS = [0.3, 0.55, 0.8, 1];

/**
 * Top Header Bar — Spacious, reliable touch-first header with safe-area padding
 * (Back, TOC, Title, Search, Bookmark, Eye-Comfort & Theme)
 */
const TopHeaderBarInner = function TopHeaderBar({
  title,
  themeCfg,
  isDarkTheme = false,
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
      data-viewer-ui="true"
      className="relative shrink-0 z-[75] pointer-events-auto border-b select-none"
      style={{
        backgroundColor: themeCfg?.toolbar || "#FFFFFF",
        borderColor: themeCfg?.border || "#E2E8F0",
        color: themeCfg?.text || "#0F172A",
        paddingTop: "env(safe-area-inset-top, 0px)",
      }}
    >
      <div className="max-w-5xl mx-auto px-2 sm:px-4 py-1.5 flex items-center justify-between gap-1.5 sm:gap-2">
        {/* RTL Start: Back + TOC + Book Title */}
        <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onBack?.()}
            className="relative z-10 inline-flex items-center justify-center gap-1 h-9 min-w-[36px] px-2 sm:px-2.5 rounded-xl border border-current/15 hover:bg-current/10 active:bg-current/15 text-xs font-bold transition-colors shrink-0 cursor-pointer touch-manipulation whitespace-nowrap"
            title={t.backToLib || "رجوع"}
            aria-label={t.backToLib || "رجوع"}
          >
            <ArrowRight className="w-4 h-4 shrink-0 pointer-events-none" />
            <span className="hidden sm:inline text-[11px]">{t.backBtn || "رجوع"}</span>
          </button>

          <button
            type="button"
            onClick={() => onTogglePanel?.("toc")}
            className={`relative z-10 inline-flex items-center justify-center gap-1 h-9 min-w-[36px] px-2 sm:px-2.5 rounded-xl border text-xs font-bold transition-colors shrink-0 cursor-pointer touch-manipulation whitespace-nowrap ${
              activePanel === "toc"
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-primary/10 hover:bg-primary/20 active:bg-primary/25 text-primary dark:text-cyan-300 border-primary/25"
            }`}
            title={t.idxTitle || "الفهرس"}
            aria-label={t.idxTitle || "الفهرس"}
            aria-pressed={activePanel === "toc"}
          >
            <BookMarked className="w-4 h-4 shrink-0 pointer-events-none" />
            <span className="hidden md:inline text-[11px]">{t.idxTitle || "الفهرس"}</span>
          </button>

          <h1 className="text-xs sm:text-sm font-bold truncate leading-tight">
            {title}
          </h1>
        </div>

        {/* RTL End: Search, Bookmark, Eye Comfort / Theme (no duplicates) */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onTogglePanel?.("search")}
            className={`relative z-10 w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer touch-manipulation ${
              activePanel === "search"
                ? "bg-primary text-primary-foreground"
                : "hover:bg-current/10 active:bg-current/15"
            }`}
            title={t.tbSearch || "بحث في الكتاب"}
            aria-label={t.tbSearch || "بحث في الكتاب"}
            aria-pressed={activePanel === "search"}
          >
            <Search className="w-4 h-4 pointer-events-none" />
          </button>

          <button
            type="button"
            onClick={() => onToggleBookmark?.()}
            className={`relative z-10 w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer touch-manipulation ${
              isBookmarked
                ? "bg-amber-500/20 text-amber-500 border border-amber-500/35"
                : "hover:bg-current/10 active:bg-current/15"
            }`}
            title={t.tbBookmark || "علامة مرجعية"}
            aria-label={t.tbBookmark || "علامة مرجعية"}
            aria-pressed={isBookmarked}
          >
            {isBookmarked ? (
              <BookmarkCheck className="w-4 h-4 fill-amber-500 text-amber-500 pointer-events-none" />
            ) : (
              <Bookmark className="w-4 h-4 pointer-events-none" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onTogglePanel?.("settings")}
            className={`relative z-10 w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer touch-manipulation ${
              activePanel === "settings"
                ? "bg-primary text-primary-foreground"
                : "hover:bg-current/10 active:bg-current/15 text-primary dark:text-cyan-300"
            }`}
            title={t.tbTheme || "المظهر وراحة العين"}
            aria-label={t.tbTheme || "المظهر وراحة العين"}
            aria-pressed={activePanel === "settings"}
          >
            {isDarkTheme ? (
              <Moon className="w-4 h-4 pointer-events-none" />
            ) : (
              <Sun className="w-4 h-4 text-amber-500 pointer-events-none" />
            )}
          </button>
        </div>
      </div>

      {/* Slim Reading Progress Bar */}
      <div className="h-[2px] w-full bg-current/10 overflow-hidden">
        <div
          className="h-full bg-primary transition-[width] duration-200"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </header>
  );
};

export const TopHeaderBar = React.memo(TopHeaderBarInner);

const PEN_DOCK_POS_KEY = "dau_pen_dock_pos_v1";

function loadPenDockPos() {
  try {
    const raw = localStorage.getItem(PEN_DOCK_POS_KEY);
    if (!raw) return { side: "left", topPct: 50 };
    const parsed = JSON.parse(raw);
    return {
      side: parsed?.side === "right" ? "right" : "left",
      topPct: Number.isFinite(parsed?.topPct)
        ? Math.min(82, Math.max(18, parsed.topPct))
        : 50,
    };
  } catch {
    return { side: "left", topPct: 50 };
  }
}

function savePenDockPos(pos) {
  try {
    localStorage.setItem(
      PEN_DOCK_POS_KEY,
      JSON.stringify({ side: pos.side, topPct: pos.topPct })
    );
  } catch {}
}

/**
 * Vertical Edge-Docked Pen & Annotation Rail
 * - Opens cleanly on the left side vertically (and can be dragged or flipped to the right side)
 * - Auto-fades & passes pointer events through while writing so it never blocks a stroke
 * - 1-tap Collapse into a tiny corner pill when writing directly under the bar
 */
const AnnotationDockInner = function AnnotationDock({
  isOpen = true,
  themeCfg,
  isDarkTheme = false,
  activeTool,
  onSelectTool,
  activeColor,
  onSelectColor,
  strokeWidth = 4,
  onChangeStrokeWidth,
  opacity = 1,
  onChangeOpacity,
  stylusOnly = false,
  onToggleStylusOnly,
  onUndo,
  onRedo,
  canRedo = false,
  hasAnnotations = false,
  onClearPage,
  onClose,
}) {
  const t = useT() || {};
  const [openMenu, setOpenMenu] = useState(null); // null | "ink" | "more"
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isWritingOnPage, setIsWritingOnPage] = useState(false);
  const [dockPos, setDockPos] = useState(loadPenDockPos);
  const [dragCoords, setDragCoords] = useState(null); // { x, y } during drag

  const asideRef = useRef(null);
  const dragStateRef = useRef(null);

  useEffect(() => {
    if (!isOpen) {
      setOpenMenu(null);
      setIsCollapsed(false);
      setIsWritingOnPage(false);
      setDragCoords(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onDrawing = (e) => {
      setIsWritingOnPage(Boolean(e?.detail));
      if (e?.detail) setOpenMenu(null);
    };
    window.addEventListener("dau-annot-drawing", onDrawing);
    return () => window.removeEventListener("dau-annot-drawing", onDrawing);
  }, [isOpen]);

  useEffect(() => {
    if (!openMenu) return;
    const onKey = (e) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openMenu]);

  const flipSide = useCallback(() => {
    setDockPos((prev) => {
      const next = { ...prev, side: prev.side === "left" ? "right" : "left" };
      savePenDockPos(next);
      return next;
    });
    setOpenMenu(null);
  }, []);

  const handleGripPointerDown = useCallback((e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setOpenMenu(null);

    const asideEl = asideRef.current;
    const parentEl = asideEl?.offsetParent;
    if (!asideEl || !parentEl) return;

    const parentRect = parentEl.getBoundingClientRect();
    const railRect = asideEl.getBoundingClientRect();
    const startLeft = railRect.left - parentRect.left;
    const startTop = railRect.top - parentRect.top;

    dragStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startLeft,
      startTop,
      parentWidth: parentRect.width,
      parentHeight: parentRect.height,
      railWidth: railRect.width,
      railHeight: railRect.height,
      moved: false,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  }, []);

  const handleGripPointerMove = useCallback((e) => {
    const ds = dragStateRef.current;
    if (!ds || e.pointerId !== ds.pointerId) return;
    e.stopPropagation();
    e.preventDefault();

    const dx = e.clientX - ds.startClientX;
    const dy = e.clientY - ds.startClientY;
    if (Math.hypot(dx, dy) > 4) ds.moved = true;

    const maxX = Math.max(8, ds.parentWidth - ds.railWidth - 8);
    const maxY = Math.max(8, ds.parentHeight - ds.railHeight - 8);
    const x = Math.min(maxX, Math.max(8, ds.startLeft + dx));
    const y = Math.min(maxY, Math.max(8, ds.startTop + dy));
    setDragCoords({ x, y });
  }, []);

  const finishGripDrag = useCallback((e) => {
    const ds = dragStateRef.current;
    if (!ds) return;
    e?.stopPropagation?.();
    try {
      e?.currentTarget?.releasePointerCapture?.(ds.pointerId);
    } catch {}

    const dx = (e?.clientX ?? ds.startClientX) - ds.startClientX;
    const dy = (e?.clientY ?? ds.startClientY) - ds.startClientY;
    const maxX = Math.max(8, ds.parentWidth - ds.railWidth - 8);
    const maxY = Math.max(8, ds.parentHeight - ds.railHeight - 8);
    const finalX = Math.min(maxX, Math.max(8, ds.startLeft + dx));
    const finalY = Math.min(maxY, Math.max(8, ds.startTop + dy));

    if (ds.moved) {
      const centerX = finalX + ds.railWidth / 2;
      const centerY = finalY + ds.railHeight / 2;
      const side = centerX < ds.parentWidth / 2 ? "left" : "right";
      const topPct = Math.round(
        Math.min(82, Math.max(18, (centerY / Math.max(1, ds.parentHeight)) * 100))
      );
      const next = { side, topPct };
      setDockPos(next);
      savePenDockPos(next);
    }
    dragStateRef.current = null;
    setDragCoords(null);
  }, []);

  if (!isOpen) return null;

  const coreTools = [
    { id: "pan", icon: MousePointer, label: t.penPan || "تحريك", tip: t.penPanTip || "تحريك وتصفح الصفحات" },
    { id: "pen", icon: PenTool, label: t.penDraw || "قلم", tip: t.penDrawTip || "قلم كتابة حر" },
    { id: "highlighter", icon: Highlighter, label: t.penHighlight || "تظليل", tip: t.penHighlightTip || "قلم تظليل شفاف" },
    { id: "text", icon: Type, label: t.penText || "ملاحظة", tip: t.penTextTip || "إضافة ملاحظة نصية على الصفحة" },
    { id: "eraser", icon: Eraser, label: t.penEraser || "ممحاة", tip: t.penEraserTip || "ممحاة (مرّر فوق الرسم لمسحه)" },
  ];

  const extraTools = [
    { id: "underline", icon: Underline, label: t.toolUnderline || "تسطير", tip: t.toolUnderlineTip || "خط مستقيم تحت النص" },
    { id: "arrow", icon: ArrowUpRight, label: t.toolArrow || "سهم", tip: t.toolArrowTip || "رسم سهم توضيحي" },
    { id: "rect", icon: Square, label: t.toolRect || "إطار", tip: t.toolRectTip || "رسم مربع أو إطار" },
    { id: "laser", icon: Sparkles, label: t.penLaser || "ليزر", tip: t.penLaserTip || "مؤشر ليزر يختفي تلقائياً" },
  ];

  const activeExtraTool = extraTools.find((tool) => tool.id === activeTool) || null;
  const MoreIcon = activeExtraTool ? activeExtraTool.icon : Shapes;

  const showColors = activeTool !== "pan" && activeTool !== "eraser";
  const showWidths = activeTool !== "pan" && activeTool !== "text";
  const showOpacity =
    activeTool === "pen" ||
    activeTool === "highlighter" ||
    activeTool === "underline" ||
    activeTool === "arrow" ||
    activeTool === "rect";
  const canEditInk = showColors || showWidths || showOpacity;

  const surfaceBg = themeCfg?.toolbar || (isDarkTheme ? "#11151E" : "#FFFFFF");
  const surfaceBorder = themeCfg?.border || (isDarkTheme ? "#262C3A" : "#E2E8F0");
  const surfaceText = themeCfg?.text || (isDarkTheme ? "#F8FAFC" : "#0F172A");

  const activeWidthPreset =
    PEN_STROKE_WIDTHS.find((sw) => Number(strokeWidth) === sw.width) || PEN_STROKE_WIDTHS[1];

  const stopAllBubble = (e) => {
    e.stopPropagation();
  };

  // Collapsed compact corner pill — keeps 99.5% of the page open for edge writing
  if (isCollapsed) {
    return (
      <button
        type="button"
        data-viewer-ui="true"
        onPointerDown={stopAllBubble}
        onTouchStart={stopAllBubble}
        onMouseDown={stopAllBubble}
        onClick={(e) => {
          e.stopPropagation();
          setIsCollapsed(false);
        }}
        title={t.penExpandBar || "إظهار شريط القلم"}
        aria-label={t.penExpandBar || "إظهار شريط القلم"}
        className={`absolute top-3 ${
          dockPos.side === "right" ? "right-2.5 sm:right-3" : "left-2.5 sm:left-3"
        } z-[72] w-10 h-10 rounded-2xl border shadow-xl flex items-center justify-center transition-all duration-150 cursor-pointer touch-manipulation ${
          isWritingOnPage
            ? "opacity-15 pointer-events-none scale-95"
            : "opacity-95 hover:opacity-100 hover:scale-105"
        }`}
        style={{
          backgroundColor: surfaceBg,
          borderColor: surfaceBorder,
          color: surfaceText,
        }}
      >
        <PenTool className="w-4 h-4 text-primary dark:text-cyan-300" />
        <span
          className="absolute -top-1 -end-1 w-3 h-3 rounded-full border-2"
          style={{
            backgroundColor:
              activeTool === "eraser" ? "#FB7185" : activeColor || "#EF4444",
            borderColor: surfaceBg,
          }}
        />
      </button>
    );
  }

  const isDockedRight = dockPos.side === "right";
  const asidePositionStyle = dragCoords
    ? { left: `${dragCoords.x}px`, top: `${dragCoords.y}px` }
    : isDockedRight
    ? { right: "8px", top: `${dockPos.topPct}%`, transform: "translateY(-50%)" }
    : { left: "8px", top: `${dockPos.topPct}%`, transform: "translateY(-50%)" };

  const popoverSideClass = isDockedRight ? "right-full mr-2" : "left-full ml-2";

  return (
    <>
      {/* Full-viewport click-away dismiss layer (kept outside transformed rail) */}
      {openMenu && (
        <div
          aria-hidden="true"
          data-viewer-ui="true"
          onPointerDown={stopAllBubble}
          onTouchStart={stopAllBubble}
          onClick={(e) => {
            e.stopPropagation();
            setOpenMenu(null);
          }}
          className="fixed inset-0 z-[71]"
        />
      )}

      {/* Draggable Edge-Snapping Vertical Pen Rail */}
      <aside
        ref={asideRef}
        dir="ltr"
        data-viewer-ui="true"
        aria-label={t.penToolTitle || "أدوات القلم"}
        onPointerDown={stopAllBubble}
        onTouchStart={stopAllBubble}
        onMouseDown={stopAllBubble}
        onClick={stopAllBubble}
        style={asidePositionStyle}
        className={`absolute z-[72] select-none flex items-center ${
          dragCoords ? "" : "transition-all duration-150"
        } ${
          isWritingOnPage
            ? "opacity-15 pointer-events-none scale-95"
            : "opacity-100 pointer-events-auto"
        }`}
      >
        {/* Slim Vertical Rail */}
        <div
          className="w-[42px] sm:w-11 max-h-[calc(100vh-148px)] overflow-y-auto scrollbar-hide rounded-2xl border shadow-[0_10px_30px_rgba(0,0,0,0.22)] p-1 flex flex-col items-center gap-0.5"
          style={{
            backgroundColor: surfaceBg,
            borderColor: surfaceBorder,
            color: surfaceText,
          }}
        >
          {/* Drag Handle to reposition anywhere along Left / Right side */}
          <div
            role="slider"
            tabIndex={-1}
            aria-label={t.penDragHint || "اسحب لنقل الشريط"}
            title={t.penDragHint || "اسحب لنقل الشريط"}
            onPointerDown={handleGripPointerDown}
            onPointerMove={handleGripPointerMove}
            onPointerUp={finishGripDrag}
            onPointerCancel={finishGripDrag}
            className="w-full h-4 flex items-center justify-center cursor-grab active:cursor-grabbing touch-none opacity-45 hover:opacity-85 shrink-0"
          >
            <span className="w-5 h-1 rounded-full bg-current" />
          </div>

          {/* Core Tools */}
          {coreTools.map((tool) => {
            const Icon = tool.icon;
            const active = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => {
                  onSelectTool?.(tool.id);
                  setOpenMenu(null);
                }}
                title={tool.tip}
                aria-label={tool.label}
                aria-pressed={active}
                className={`w-[34px] h-[34px] sm:w-9 sm:h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 touch-manipulation ${
                  active
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "hover:bg-current/10 opacity-85 hover:opacity-100"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
              </button>
            );
          })}

          {/* More Tools (Underline, Arrow, Frame, Laser, Flip Side, Stylus Only, Clear) */}
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === "more" ? null : "more"))}
            title={activeExtraTool ? activeExtraTool.label : t.penMoreTools || "أدوات إضافية"}
            aria-label={t.penMoreTools || "أدوات إضافية"}
            aria-expanded={openMenu === "more"}
            aria-pressed={Boolean(activeExtraTool)}
            className={`w-[34px] h-[34px] sm:w-9 sm:h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 touch-manipulation ${
              activeExtraTool
                ? "bg-primary text-primary-foreground shadow-xs"
                : openMenu === "more"
                ? "bg-current/15"
                : "hover:bg-current/10 opacity-85 hover:opacity-100"
            }`}
          >
            <MoreIcon className="w-4 h-4 shrink-0" />
          </button>

          <div className="w-6 h-px bg-current/15 my-0.5 shrink-0" />

          {/* Ink Color, Thickness & Opacity Trigger */}
          <button
            type="button"
            onClick={() => {
              if (!canEditInk) return;
              setOpenMenu((m) => (m === "ink" ? null : "ink"));
            }}
            disabled={!canEditInk}
            title={t.penInkStyle || "اللون والسمك"}
            aria-label={t.penInkStyle || "اللون والسمك"}
            aria-expanded={openMenu === "ink"}
            className={`w-[34px] h-[34px] sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-30 touch-manipulation ${
              openMenu === "ink"
                ? "border-primary bg-primary/15"
                : "border-current/15 bg-current/[0.04] hover:bg-current/10"
            }`}
          >
            <span
              className="rounded-full shrink-0"
              style={{
                width: `${Math.max(10, Math.min(18, activeWidthPreset.dot + 4))}px`,
                height: `${Math.max(10, Math.min(18, activeWidthPreset.dot + 4))}px`,
                backgroundColor:
                  activeTool === "eraser" ? "#FB7185" : activeColor || "#EF4444",
                boxShadow:
                  "inset 0 0 0 1.5px rgba(255,255,255,0.65), 0 0 0 1px rgba(0,0,0,0.18)",
              }}
            />
          </button>

          {/* Undo */}
          <button
            type="button"
            onClick={onUndo}
            disabled={!hasAnnotations}
            title={t.penUndo || "تراجع"}
            aria-label={t.penUndo || "تراجع"}
            className="w-[34px] h-[34px] sm:w-9 sm:h-9 rounded-xl hover:bg-current/10 flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer shrink-0 touch-manipulation"
          >
            <Undo2 className="w-4 h-4" />
          </button>

          {/* Redo */}
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title={t.penRedo || "إعادة"}
            aria-label={t.penRedo || "إعادة"}
            className="w-[34px] h-[34px] sm:w-9 sm:h-9 rounded-xl hover:bg-current/10 flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer shrink-0 touch-manipulation"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <div className="w-6 h-px bg-current/15 my-0.5 shrink-0" />

          {/* Collapse to Corner Pill while writing */}
          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              setIsCollapsed(true);
            }}
            title={t.penCollapseBar || "طيّ الشريط لإتاحة الكتابة"}
            aria-label={t.penCollapseBar || "طيّ الشريط لإتاحة الكتابة"}
            className="w-[34px] h-[34px] sm:w-9 sm:h-9 rounded-xl hover:bg-current/10 opacity-80 hover:opacity-100 flex items-center justify-center transition-colors cursor-pointer shrink-0 touch-manipulation"
          >
            {isDockedRight ? (
              <PanelRightClose className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>

          {/* Close Pen Bar */}
          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              onClose?.();
            }}
            title={t.penClose || "إغلاق شريط القلم"}
            aria-label={t.penClose || "إغلاق شريط القلم"}
            className="w-[34px] h-[34px] sm:w-9 sm:h-9 rounded-xl bg-current/10 hover:bg-current/20 flex items-center justify-center transition-colors cursor-pointer shrink-0 touch-manipulation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Contextual Popover: Ink Color, Thickness & Opacity */}
        {openMenu === "ink" && canEditInk && (
          <div
            dir={t.dir || "rtl"}
            role="dialog"
            aria-label={t.penInkStyle || "اللون والسمك"}
            className={`absolute ${popoverSideClass} top-1/2 -translate-y-1/2 w-[min(256px,calc(100vw-74px))] max-h-[calc(100vh-156px)] overflow-y-auto rounded-2xl border shadow-2xl p-3 space-y-3`}
            style={{
              backgroundColor: surfaceBg,
              borderColor: surfaceBorder,
              color: surfaceText,
            }}
          >
            {showColors && (
              <div className="space-y-2">
                <div className="text-[11px] font-bold opacity-70">
                  {t.penColorLabel || "اللون"}
                </div>
                <div className="grid grid-cols-4 gap-2 place-items-center">
                  {PEN_COLORS.map((c) => {
                    const selected =
                      String(activeColor || "").toLowerCase() === c.value.toLowerCase();
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onSelectColor?.(c.value)}
                        title={t[c.key] || c.fallback}
                        aria-label={t[c.key] || c.fallback}
                        aria-pressed={selected}
                        className={`w-7 h-7 rounded-full transition-transform cursor-pointer touch-manipulation ${
                          selected
                            ? "scale-110 ring-2 ring-primary ring-offset-2"
                            : "opacity-85 hover:opacity-100 hover:scale-105"
                        }`}
                        style={{
                          backgroundColor: c.value,
                          boxShadow:
                            "inset 0 0 0 1px rgba(255,255,255,0.25), 0 0 0 1px rgba(0,0,0,0.15)",
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {showWidths && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold opacity-70">
                  {t.penThicknessLabel || "السمك"}
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {PEN_STROKE_WIDTHS.map((sw) => {
                    const selected = Number(strokeWidth) === sw.width;
                    return (
                      <button
                        key={sw.width}
                        type="button"
                        onClick={() => onChangeStrokeWidth?.(sw.width)}
                        title={t[sw.key] || sw.fallback}
                        aria-label={t[sw.key] || sw.fallback}
                        aria-pressed={selected}
                        className={`h-10 rounded-xl border flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer touch-manipulation ${
                          selected
                            ? "bg-primary/15 border-primary text-primary dark:text-cyan-300"
                            : "border-current/10 bg-current/[0.04] hover:bg-current/10"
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
                                : activeColor || "#0E7490",
                          }}
                        />
                        <span className="text-[10px] font-bold leading-none truncate max-w-full px-0.5">
                          {t[sw.key] || sw.fallback}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {showOpacity && onChangeOpacity && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold opacity-70">
                  {t.opacityLabel || "شفافية"}
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {OPACITY_PRESETS.map((op) => {
                    const selected = Math.abs(Number(opacity) - op) < 0.08;
                    return (
                      <button
                        key={op}
                        type="button"
                        onClick={() => onChangeOpacity(op)}
                        aria-pressed={selected}
                        className={`h-9 rounded-xl border text-[11px] font-bold tabular-nums transition-colors cursor-pointer touch-manipulation ${
                          selected
                            ? "bg-primary text-primary-foreground border-primary"
                            : "border-current/10 bg-current/[0.04] hover:bg-current/10 opacity-85"
                        }`}
                      >
                        {Math.round(op * 100)}%
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Contextual Popover: Extra Tools, Flip Side & Page Actions */}
        {openMenu === "more" && (
          <div
            dir={t.dir || "rtl"}
            role="dialog"
            aria-label={t.penMoreTools || "أدوات إضافية"}
            className={`absolute ${popoverSideClass} top-1/2 -translate-y-1/2 w-[min(256px,calc(100vw-74px))] max-h-[calc(100vh-156px)] overflow-y-auto rounded-2xl border shadow-2xl p-3 space-y-2.5`}
            style={{
              backgroundColor: surfaceBg,
              borderColor: surfaceBorder,
              color: surfaceText,
            }}
          >
            <div className="text-[11px] font-bold opacity-70">
              {t.penMoreTools || "أدوات إضافية"}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {extraTools.map((tool) => {
                const Icon = tool.icon;
                const active = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => {
                      onSelectTool?.(tool.id);
                      setOpenMenu(null);
                    }}
                    title={tool.tip}
                    aria-label={tool.label}
                    aria-pressed={active}
                    className={`h-11 px-2 rounded-xl border flex items-center justify-center gap-1.5 text-[11px] font-bold transition-colors cursor-pointer touch-manipulation whitespace-nowrap ${
                      active
                        ? "bg-primary text-primary-foreground border-primary"
                        : "border-current/10 bg-current/[0.04] hover:bg-current/10"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{tool.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="h-px w-full bg-current/10" />

            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={flipSide}
                className="h-10 px-3 rounded-xl border border-current/15 bg-current/[0.04] hover:bg-current/10 flex items-center justify-center gap-1.5 text-[11px] font-bold transition-colors cursor-pointer touch-manipulation whitespace-nowrap"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isDockedRight
                    ? t.penMoveLeft || "نقل لليسار"
                    : t.penMoveRight || "نقل لليمين"}
                </span>
              </button>

              {onToggleStylusOnly && (
                <button
                  type="button"
                  onClick={onToggleStylusOnly}
                  title={
                    stylusOnly
                      ? t.stylusOnlyOnTip || "وضع القلم الذكي مفعل (حماية راحة اليد)"
                      : t.stylusOnlyOffTip || "تفعيل حماية راحة اليد (قلم فقط)"
                  }
                  aria-pressed={stylusOnly}
                  className={`h-10 px-3 rounded-xl border flex items-center justify-center gap-1.5 text-[11px] font-bold transition-colors cursor-pointer touch-manipulation whitespace-nowrap ${
                    stylusOnly
                      ? "bg-amber-500/20 border-amber-500/50 text-amber-600 dark:text-amber-400"
                      : "border-current/15 bg-current/[0.04] hover:bg-current/10"
                  }`}
                >
                  <Feather className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.stylusOnlyShort || "قلم فقط"}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onClearPage?.();
                  setOpenMenu(null);
                }}
                disabled={!hasAnnotations}
                title={t.penClearPage || "مسح رسومات هذه الصفحة"}
                className="h-10 px-3 rounded-xl border border-rose-500/25 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 flex items-center justify-center gap-1.5 text-[11px] font-bold disabled:opacity-35 transition-colors cursor-pointer touch-manipulation whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>{t.penClearShort || t.clearBtn || "مسح الصفحة"}</span>
              </button>
            </div>
          </div>
        )}
      </aside>
    </>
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
  onPrevPage,
  onNextPage,
  onOpenGoTo,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onToggleFullscreen,
  onToggleAnnotation,
  isAnnotationActive = false,
}) {
  const t = useT() || {};
  const [isHidden, setIsHidden] = useState(false);

  if (isHidden) {
    return (
      <button
        type="button"
        data-viewer-ui="true"
        onClick={() => setIsHidden(false)}
        className="fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] left-3 z-[70] px-3.5 h-10 rounded-full border shadow-lg flex items-center gap-1.5 text-xs font-bold transition-transform hover:scale-105 active:scale-95 cursor-pointer touch-manipulation"
        style={{
          backgroundColor: themeCfg?.toolbar || "#FFFFFF",
          borderColor: themeCfg?.border || "#E2E8F0",
          color: themeCfg?.text || "#0F172A",
        }}
        title={t.tbShow || "إظهار شريط العارض"}
      >
        <Eye className="w-4 h-4 text-primary" />
        <span className="tabular-nums">
          {currentPage} / {totalPages || 1}
        </span>
      </button>
    );
  }

  return (
    <footer
      dir={t.dir || "rtl"}
      data-viewer-ui="true"
      className="relative shrink-0 z-[75] pointer-events-auto border-t px-2 sm:px-4 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] select-none"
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
            className="w-9 h-9 rounded-lg hover:bg-current/10 flex items-center justify-center disabled:opacity-30 transition-colors active:scale-95 cursor-pointer touch-manipulation"
            title={t.tbPrev || "الصفحة السابقة"}
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onOpenGoTo}
            className="h-9 px-3 rounded-lg bg-primary/15 hover:bg-primary/25 text-primary dark:text-cyan-300 border border-primary/25 text-xs font-bold tabular-nums transition-colors min-w-[68px] text-center cursor-pointer touch-manipulation"
            title={t.tbGoTo || "الانتقال إلى صفحة"}
          >
            {currentPage} <span className="opacity-50">/</span>{" "}
            {totalPages || 1}
          </button>

          <button
            type="button"
            onClick={onNextPage}
            disabled={totalPages > 0 && currentPage >= totalPages}
            className="w-9 h-9 rounded-lg hover:bg-current/10 flex items-center justify-center disabled:opacity-30 transition-colors active:scale-95 cursor-pointer touch-manipulation"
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
              className="h-9 px-2.5 rounded-xl bg-current/5 hover:bg-current/10 border border-current/10 flex items-center justify-center gap-1.5 text-xs font-bold transition-colors cursor-pointer touch-manipulation"
              title={
                viewMode === "vertical"
                  ? t.viewModeScroll || "تمرير عمودي"
                  : t.viewModeSingle || "صفحة مفردة"
              }
            >
              {viewMode === "vertical" ? (
                <ScrollText className="w-4 h-4 text-primary dark:text-cyan-400" />
              ) : (
                <FileText className="w-4 h-4 text-primary dark:text-cyan-400" />
              )}
              <span className="hidden md:inline text-[11px] whitespace-nowrap">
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
              className="w-8 h-9 sm:w-9 rounded-lg hover:bg-current/10 flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer touch-manipulation"
              title={t.tbZoomOut || "تصغير"}
            >
              <ZoomOut className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onResetZoom}
              className="px-1.5 h-9 rounded-lg hover:bg-current/10 text-[11px] font-bold tabular-nums min-w-[42px] text-center transition-colors cursor-pointer touch-manipulation"
              title={t.tbResetZoom || "100%"}
            >
              {Math.round(zoom * 100)}%
            </button>

            <button
              type="button"
              onClick={onZoomIn}
              disabled={zoom >= 4}
              className="w-8 h-9 sm:w-9 rounded-lg hover:bg-current/10 flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer touch-manipulation"
              title={t.tbZoomIn || "تكبير"}
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 3. Pen Toggle & Display Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleAnnotation}
            aria-pressed={isAnnotationActive}
            className={`h-9 px-3 rounded-xl flex items-center justify-center gap-1.5 text-xs font-bold transition-colors cursor-pointer touch-manipulation whitespace-nowrap ${
              isAnnotationActive
                ? "bg-amber-500 text-slate-950 shadow-xs"
                : "bg-current/5 hover:bg-current/10 border border-current/10"
            }`}
            title={t.penToolTitle || "قلم الكتابة والتظليل"}
          >
            <PenTool className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline text-[11px]">
              {t.penDraw || "القلم"}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            className="w-9 h-9 rounded-xl hover:bg-current/10 hidden sm:flex items-center justify-center transition-colors cursor-pointer touch-manipulation"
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
            className="w-9 h-9 rounded-xl hover:bg-current/10 flex items-center justify-center opacity-75 hover:opacity-100 transition-colors cursor-pointer touch-manipulation"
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