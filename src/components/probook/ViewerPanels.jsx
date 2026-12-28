import { useState, useMemo } from "react";
import {
  X,
  List,
  BookOpen,
  Sun,
  Moon,
  Bookmark,
  Trash2,
  Grid,
  BookmarkPlus,
  Maximize2,
  MoveHorizontal,
  FileText,
  ChevronLeft,
} from "lucide-react";
import { useT } from "@/lib/i18n";

/**
 * Explicit, 100% solid opaque reader-theme palettes so that the TOC drawer,
 * comfort panel, and Go-To dialog ALWAYS have sharp, legible contrast
 * regardless of whether the global app theme is light or dark.
 */
const PANEL_THEMES = {
  light: {
    drawerBg: "bg-[#FFFFFF] border-[#E2E8F0] text-[#0F172A]",
    headerBorder: "border-[#E2E8F0]",
    tabBarBg: "bg-[#F1F5F9] border-[#E2E8F0]",
    tabActive: "bg-[#155E75] text-white shadow-sm",
    tabInactive: "text-[#475569] hover:bg-[#E2E8F0] hover:text-[#0F172A]",
    closeBtn: "text-[#475569] hover:bg-[#E2E8F0] hover:text-[#0F172A]",
    itemActive: "bg-[#155E75] text-white font-bold shadow-sm",
    itemHover: "text-[#0F172A] hover:bg-[#F1F5F9]",
    itemDisabled: "text-[#64748B] cursor-default",
    itemIconActive: "text-white",
    itemIconIdle: "text-[#155E75]",
    badgeActive: "bg-black/20 text-white",
    badgeIdle: "bg-[#E2E8F0] text-[#334155] border border-[#CBD5E1]",
    mutedText: "text-[#475569]",
    emptyIcon: "text-[#94A3B8]",
    cardIdle: "bg-[#F8FAFC] border-[#E2E8F0] text-[#0F172A] hover:bg-[#F1F5F9]",
    cardActive: "bg-[#ECFEFF] border-[#155E75] text-[#164E63]",
    gridBtnIdle: "bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] border border-[#E2E8F0]",
    gridBtnActive: "bg-[#155E75] text-white font-bold shadow",
    gridBtnBm: "bg-[#FEF3C7] text-[#B45309] border border-[#F59E0B] font-semibold",
    addBmIdle: "border-[#155E75]/40 bg-[#ECFEFF] text-[#155E75] hover:bg-[#CFFAFE]",
    addBmActive: "border-[#F59E0B]/50 bg-[#FEF3C7] text-[#B45309]",
    inputBg: "bg-[#F1F5F9] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#64748B]",
    accentIcon: "text-[#155E75]",
    primaryBtn: "bg-[#155E75] hover:bg-[#0E4F63] text-white",
  },
  sepia: {
    drawerBg: "bg-[#F4EAD5] border-[#D8C8A8] text-[#2C1E11]",
    headerBorder: "border-[#D8C8A8]",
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
    primaryBtn: "bg-[#8B5A2B] hover:bg-[#70461F] text-[#FFFDF9]",
  },
  dusk: {
    drawerBg: "bg-[#181E29] border-[#2C3548] text-[#F1F5F9]",
    headerBorder: "border-[#2A3346]",
    tabBarBg: "bg-[#111620] border-[#2A3346]",
    tabActive: "bg-[#0E7490] text-white font-bold shadow-sm",
    tabInactive: "text-[#94A3B8] hover:bg-[#232B3B] hover:text-[#F8FAFC]",
    closeBtn: "text-[#94A3B8] hover:bg-[#232B3B] hover:text-[#F8FAFC]",
    itemActive: "bg-[#0E7490] text-white font-bold shadow-sm",
    itemHover: "text-[#E2E8F0] hover:bg-[#232B3B]",
    itemDisabled: "text-[#64748B] cursor-default",
    itemIconActive: "text-white",
    itemIconIdle: "text-[#22D3EE]",
    badgeActive: "bg-black/25 text-white font-bold",
    badgeIdle: "bg-[#232B3B] text-[#CBD5E1] border border-[#334155]",
    mutedText: "text-[#94A3B8]",
    emptyIcon: "text-[#475569]",
    cardIdle: "bg-[#1E2636] border-[#2C3548] text-[#E2E8F0] hover:bg-[#263044]",
    cardActive: "bg-[#083344] border-[#22D3EE] text-[#ECFEFF]",
    gridBtnIdle: "bg-[#1E2636] hover:bg-[#283246] text-[#E2E8F0] border border-[#2C3548]",
    gridBtnActive: "bg-[#0E7490] text-white font-bold shadow",
    gridBtnBm: "bg-[#451A03] text-[#FBBF24] border border-[#D97706] font-semibold",
    addBmIdle: "border-[#22D3EE]/40 bg-[#083344]/80 text-[#67E8F9] hover:bg-[#083344]",
    addBmActive: "border-[#F59E0B]/50 bg-[#451A03] text-[#FBBF24]",
    inputBg: "bg-[#111620] border border-[#334155] text-[#F8FAFC] placeholder:text-[#64748B]",
    accentIcon: "text-[#22D3EE]",
    primaryBtn: "bg-[#0E7490] hover:bg-[#0891B2] text-white",
  },
  dark: {
    drawerBg: "bg-[#11151E] border-[#262C3A] text-[#F3F4F6]",
    headerBorder: "border-[#222836]",
    tabBarBg: "bg-[#0B0E15] border-[#222836]",
    tabActive: "bg-[#0E7490] text-white font-bold shadow-sm",
    tabInactive: "text-[#9CA3AF] hover:bg-[#1C2230] hover:text-[#FFFFFF]",
    closeBtn: "text-[#9CA3AF] hover:bg-[#1C2230] hover:text-[#FFFFFF]",
    itemActive: "bg-[#0E7490] text-white font-bold shadow-sm",
    itemHover: "text-[#E5E7EB] hover:bg-[#1C2230]",
    itemDisabled: "text-[#6B7280] cursor-default",
    itemIconActive: "text-white",
    itemIconIdle: "text-[#22D3EE]",
    badgeActive: "bg-black/25 text-white font-bold",
    badgeIdle: "bg-[#1C2230] text-[#D1D5DB] border border-[#2E3646]",
    mutedText: "text-[#9CA3AF]",
    emptyIcon: "text-[#4B5563]",
    cardIdle: "bg-[#171C28] border-[#262C3A] text-[#E5E7EB] hover:bg-[#1F2636]",
    cardActive: "bg-[#083344] border-[#22D3EE] text-[#ECFEFF]",
    gridBtnIdle: "bg-[#171C28] hover:bg-[#22293A] text-[#E5E7EB] border border-[#262C3A]",
    gridBtnActive: "bg-[#0E7490] text-white font-bold shadow",
    gridBtnBm: "bg-[#451A03] text-[#FBBF24] border border-[#D97706] font-semibold",
    addBmIdle: "border-[#22D3EE]/40 bg-[#083344]/80 text-[#67E8F9] hover:bg-[#083344]",
    addBmActive: "border-[#F59E0B]/50 bg-[#451A03] text-[#FBBF24]",
    inputBg: "bg-[#171C28] border border-[#323A4E] text-[#FFFFFF] placeholder:text-[#6B7280]",
    accentIcon: "text-[#22D3EE]",
    primaryBtn: "bg-[#0E7490] hover:bg-[#0891B2] text-white",
  },
  amoled: {
    drawerBg: "bg-[#050505] border-[#262626] text-[#F5F5F5]",
    headerBorder: "border-[#1F1F1F]",
    tabBarBg: "bg-[#000000] border-[#1F1F1F]",
    tabActive: "bg-[#0E7490] text-white font-bold shadow-sm",
    tabInactive: "text-[#A3A3A3] hover:bg-[#171717] hover:text-[#FFFFFF]",
    closeBtn: "text-[#A3A3A3] hover:bg-[#171717] hover:text-[#FFFFFF]",
    itemActive: "bg-[#0E7490] text-white font-bold shadow-sm",
    itemHover: "text-[#E5E5E5] hover:bg-[#171717]",
    itemDisabled: "text-[#737373] cursor-default",
    itemIconActive: "text-white",
    itemIconIdle: "text-[#22D3EE]",
    badgeActive: "bg-black/25 text-white font-bold",
    badgeIdle: "bg-[#171717] text-[#D4D4D4] border border-[#2A2A2A]",
    mutedText: "text-[#A3A3A3]",
    emptyIcon: "text-[#525252]",
    cardIdle: "bg-[#0D0D0D] border-[#262626] text-[#E5E5E5] hover:bg-[#171717]",
    cardActive: "bg-[#083344] border-[#22D3EE] text-[#ECFEFF]",
    gridBtnIdle: "bg-[#0D0D0D] hover:bg-[#171717] text-[#E5E5E5] border border-[#262626]",
    gridBtnActive: "bg-[#0E7490] text-white font-bold shadow",
    gridBtnBm: "bg-[#451A03] text-[#FBBF24] border border-[#D97706] font-semibold",
    addBmIdle: "border-[#22D3EE]/40 bg-[#083344]/80 text-[#67E8F9] hover:bg-[#083344]",
    addBmActive: "border-[#F59E0B]/50 bg-[#451A03] text-[#FBBF24]",
    inputBg: "bg-[#0D0D0D] border border-[#2E2E2E] text-[#FFFFFF] placeholder:text-[#737373]",
    accentIcon: "text-[#22D3EE]",
    primaryBtn: "bg-[#0E7490] hover:bg-[#0891B2] text-white",
  },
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
  palette,
}) {
  const hasChildren = Array.isArray(item.items) && item.items.length > 0;
  const [expanded, setExpanded] = useState(depth < 1);
  const isCurrent = Boolean(item.pageNumber && item.pageNumber === currentPage);
  return (
    <div>
      <div className="flex items-center gap-0.5">
        {hasChildren ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((v) => !v);
            }}
            aria-expanded={expanded}
            className={`shrink-0 w-6 h-6 rounded-lg flex items-center justify-center transition-colors ${palette.itemHover}`}
            style={{ marginInlineStart: `${Math.max(0, depth * 10)}px` }}
            title={expanded ? "−" : "+"}
          >
            <ChevronLeft
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                expanded ? "-rotate-90" : "rotate-0 rtl:rotate-0 ltr:rotate-180"
              }`}
            />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => item.pageNumber && onSelect(item.pageNumber)}
          style={{ paddingInlineStart: hasChildren ? "6px" : `${12 + depth * 14}px` }}
          className={`flex-1 min-w-0 text-start py-2.5 pe-3 rounded-xl text-xs transition-all flex items-center justify-between gap-2 ${
            isCurrent
              ? palette.itemActive
              : item.pageNumber
              ? palette.itemHover
              : palette.itemDisabled
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <FileText
              className={`w-3.5 h-3.5 shrink-0 ${
                isCurrent ? palette.itemIconActive : palette.itemIconIdle
              }`}
            />
            <span className="truncate leading-relaxed">{item.title}</span>
          </div>
          {item.pageNumber && (
            <span
              className={`text-[10px] font-mono tabular-nums shrink-0 px-2 py-0.5 rounded-md ${
                isCurrent ? palette.badgeActive : palette.badgeIdle
              }`}
            >
              {pageLabel} {item.pageNumber}
            </span>
          )}
        </button>
      </div>
      {hasChildren && expanded && (
        <div className="mt-0.5 space-y-0.5">
          {item.items.map((child, idx) => (
            <OutlineNode
              key={`${idx}-${child.title || ""}`}
              item={child}
              currentPage={currentPage}
              onSelect={onSelect}
              depth={depth + 1}
              pageLabel={pageLabel}
              palette={palette}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Fast 3-Tab Navigator Drawer:
 *  - Tab 1: Table of Contents (الفهرس الأصلي للكتاب فقط — أو فارغ إن لم يوجد)
 *  - Tab 2: Saved Bookmarks (الإشارات المرجعية)
 *  - Tab 3: Quick Page Grid (شبكة الصفحات) — capped/windowed for zero lag on huge books
 */
export function TocPanel({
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
  onRemoveBookmark,
}) {
  const t = useT();
  const [activeTab, setActiveTab] = useState("toc");
  const isCurrentBookmarked = bookmarks.includes(currentPage);
  const palette = getPanelPalette(theme, darkMode);

  // Filter out any legacy auto-generated outline items so only real book TOC is ever shown
  const realOutline = useMemo(() => {
    if (!Array.isArray(outline)) return [];
    return outline.filter((item) => item && !item.isAuto);
  }, [outline]);

  // Windowed page grid around currentPage if book has > 200 pages
  const pageNumbers = useMemo(() => {
    if (!totalPages || totalPages <= 0) return [];
    if (totalPages <= 240) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const set = new Set([1, 2, 3, totalPages - 1, totalPages]);
    const step = Math.max(1, Math.floor(totalPages / 120));
    for (let p = 1; p <= totalPages; p += step) set.add(p);
    for (
      let p = Math.max(1, currentPage - 30);
      p <= Math.min(totalPages, currentPage + 30);
      p++
    ) {
      set.add(p);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [totalPages, currentPage]);

  if (!show) return null;

  return (
    <div
      data-viewer-ui="true"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onClick={onClose}
      className="fixed inset-0 z-[95] bg-black/55 flex"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        dir={t.dir || "rtl"}
        className={`w-80 max-w-[86vw] h-full border-e flex flex-col shadow-2xl ${
          isRTL ? "ms-0" : "me-0"
        } ${palette.drawerBg}`}
      >
        {/* Header */}
        <div
          className={`p-3.5 border-b ${palette.headerBorder} flex items-center justify-between`}
        >
          <div className="flex items-center gap-2 font-bold text-sm">
            <BookOpen className={`w-4 h-4 ${palette.accentIcon}`} />
            <span>{t.idxTitle || "فهرس الكتاب والتنقل"}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${palette.closeBtn}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Tab Switcher */}
        <div
          className={`grid grid-cols-3 gap-1 p-2 border-b ${palette.tabBarBg} text-xs font-semibold`}
        >
          <button
            type="button"
            onClick={() => setActiveTab("toc")}
            className={`py-2 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all ${
              activeTab === "toc" ? palette.tabActive : palette.tabInactive
            }`}
          >
            <List className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t.tabToc || "الفهرس"}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("bookmarks")}
            className={`py-2 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all ${
              activeTab === "bookmarks" ? palette.tabActive : palette.tabInactive
            }`}
          >
            <Bookmark className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t.tabBookmarks || "العلامات"}</span>
            {bookmarks.length > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                  activeTab === "bookmarks"
                    ? "bg-black/25 text-white"
                    : "bg-amber-500/20 text-amber-500"
                }`}
              >
                {bookmarks.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("pages")}
            className={`py-2 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all ${
              activeTab === "pages" ? palette.tabActive : palette.tabInactive
            }`}
          >
            <Grid className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t.tabPages || "الصفحات"}</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-3">
          {activeTab === "toc" && (
            <div className="space-y-1">
              {realOutline.length > 0 ? (
                realOutline.map((item, idx) => (
                  <OutlineNode
                    key={idx}
                    item={item}
                    currentPage={currentPage}
                    pageLabel={t.pageNo || "ص"}
                    palette={palette}
                    onSelect={(p) => {
                      onPageClick(p);
                      onClose();
                    }}
                  />
                ))
              ) : (
                <div className="text-center py-10 px-4 space-y-3">
                  <BookOpen className={`w-9 h-9 mx-auto ${palette.emptyIcon}`} />
                  <p className={`text-xs leading-relaxed ${palette.mutedText}`}>
                    {t.noTocFound || "لا يوجد فهرس أصلي مدمج في هذا الكتاب"}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("pages")}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${palette.primaryBtn}`}
                  >
                    {t.browsePageGrid || "فتح شبكة الصفحات"}
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === "bookmarks" && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={onToggleBookmark}
                className={`w-full py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                  isCurrentBookmarked ? palette.addBmActive : palette.addBmIdle
                }`}
              >
                <BookmarkPlus className="w-4 h-4" />
                <span>
                  {isCurrentBookmarked
                    ? `${t.removeBookmarkCurrent || "إزالة علامة الصفحة الحالية"} (${currentPage})`
                    : `${t.addBookmarkCurrent || "حفظ الصفحة الحالية كعلامة"} (${currentPage})`}
                </span>
              </button>

              {bookmarks.length === 0 ? (
                <div className="text-center py-10 px-4 space-y-2">
                  <Bookmark className={`w-8 h-8 mx-auto ${palette.emptyIcon}`} />
                  <p className={`text-xs font-medium ${palette.mutedText}`}>
                    {t.noBookmarksYet || "لا توجد إشارات مرجعية محفوظة بعد"}
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {bookmarks.map((bmPage) => {
                    const isCurrent = bmPage === currentPage;
                    return (
                      <div
                        key={bmPage}
                        className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-all ${
                          isCurrent ? palette.cardActive : palette.cardIdle
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onPageClick(bmPage);
                            onClose();
                          }}
                          className="flex-1 flex items-center gap-2.5 text-start text-xs font-semibold"
                        >
                          <Bookmark className="w-4 h-4 text-amber-500 fill-amber-500 shrink-0" />
                          <span>
                            {t.idxPage || t.pageNo || "ص"} {bmPage}
                          </span>
                          <span
                            className={`text-[10px] font-mono ms-auto ${palette.mutedText}`}
                          >
                            {totalPages
                              ? `${Math.round((bmPage / totalPages) * 100)}%`
                              : ""}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveBookmark?.(bmPage)}
                          title={t.deleteBookmark || t.delete || "حذف"}
                          className="w-7 h-7 rounded-lg hover:bg-red-500/15 text-red-500 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === "pages" && (
            <div className="grid grid-cols-4 gap-1.5">
              {pageNumbers.map((p) => {
                const isCurrent = p === currentPage;
                const isBm = bookmarks.includes(p);
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      onPageClick(p);
                      onClose();
                    }}
                    className={`relative py-2.5 rounded-lg text-xs font-mono tabular-nums transition-all ${
                      isCurrent
                        ? palette.gridBtnActive
                        : isBm
                        ? palette.gridBtnBm
                        : palette.gridBtnIdle
                    }`}
                  >
                    {p}
                    {isBm && (
                      <Bookmark className="w-2.5 h-2.5 fill-amber-500 text-amber-500 absolute top-1 right-1" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Upgraded Night Theme & Eye Comfort Panel (Solid Opaque, Anchored Under Top Header)
 */
export function ThemeComfortPanel({
  show,
  theme,
  onSelectTheme,
  viewMode = "vertical",
  onSelectViewMode,
  fitMode,
  onSelectFitMode,
  brightness = 100,
  onChangeBrightness,
  warmth = 0,
  onChangeWarmth,
  contrastBoost = false,
  onToggleContrastBoost,
  onClose,
}) {
  const t = useT();
  const isDarkTheme = theme === "dark" || theme === "dusk" || theme === "amoled";
  const palette = getPanelPalette(theme, isDarkTheme);

  const themes = [
    {
      id: "light",
      label: t.themeLightLabel || "نهاري",
      bg: "bg-white text-stone-900 border-stone-300",
      sampleBg: "#FFFFFF",
      sampleText: "#1C1917",
      icon: Sun,
    },
    {
      id: "sepia",
      label: t.themeSepiaLabel || t.themeSepia || "ورق دافئ",
      bg: "bg-[#F2E7D2] text-[#3D2E1E] border-[#D5C5A5]",
      sampleBg: "#F2E7D2",
      sampleText: "#3D2E1E",
      icon: BookOpen,
    },
    {
      id: "dusk",
      label: t.themeDuskLabel || "مسائي",
      bg: "bg-[#1A202B] text-[#E2E5EC] border-slate-600",
      sampleBg: "#1A202B",
      sampleText: "#E2E5EC",
      icon: Moon,
    },
    {
      id: "dark",
      label: t.themeDarkLabel || "ليلي",
      bg: "bg-[#12151C] text-[#EAE6DF] border-white/20",
      sampleBg: "#12151C",
      sampleText: "#EAE6DF",
      icon: Moon,
    },
    {
      id: "amoled",
      label: t.themeAmoledLabel || "أسود",
      bg: "bg-[#000000] text-[#F5F5F5] border-neutral-700",
      sampleBg: "#000000",
      sampleText: "#F5F5F5",
      icon: Moon,
    },
  ];

  const fitModes = [
    {
      id: "width",
      label: t.fitWidth || "ملائمة العرض",
      icon: MoveHorizontal,
    },
    {
      id: "page",
      label: t.fitPage || "صفحة كاملة",
      icon: Maximize2,
    },
  ];

  if (!show) return null;

  return (
    <>
      {/* Subtle tap-outside catcher */}
      <div
        data-viewer-ui="true"
        onClick={onClose}
        className="absolute inset-0 z-[80] bg-black/20"
      />
      <div
        data-viewer-ui="true"
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        dir={t.dir || "rtl"}
        className={`absolute top-2 end-2 sm:end-4 z-[85] w-[360px] max-w-[calc(100vw-16px)] max-h-[calc(100vh-120px)] overflow-y-auto border rounded-2xl shadow-2xl p-4 space-y-4 ${palette.drawerBg}`}
      >
        <div className={`flex items-center justify-between pb-2.5 border-b ${palette.headerBorder}`}>
          <span className="text-sm font-bold flex items-center gap-2">
            {isDarkTheme ? (
              <Moon className={`w-4 h-4 ${palette.accentIcon}`} />
            ) : (
              <Sun className="w-4 h-4 text-amber-500" />
            )}
            {t.readingSettingsTitle || "المظهر الليلي وراحة العين"}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close || "إغلاق"}
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer touch-manipulation ${palette.closeBtn}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 1. Theme Swatches (5 Eye-Comfort Themes incl. AMOLED) */}
        <div className="space-y-2">
          <label className={`text-xs font-bold ${palette.mutedText}`}>
            {t.paperThemeLabel || "لون الورق والإضاءة"}
          </label>
          <div className="grid grid-cols-5 gap-1.5">
            {themes.map((th) => {
              const active = theme === th.id;
              return (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => onSelectTheme(th.id)}
                  aria-pressed={active}
                  className={`min-h-[64px] py-2 px-1 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-1 cursor-pointer touch-manipulation ${
                    th.bg
                  } ${
                    active
                      ? "ring-2 ring-cyan-500 font-bold"
                      : "opacity-85 hover:opacity-100"
                  }`}
                >
                  <th.icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="text-[11px] leading-tight whitespace-nowrap">{th.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Brightness Slider + Quick Presets */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className={`font-bold ${palette.mutedText}`}>
              {t.pageBrightness || "سطوع الصفحة"}
            </span>
            <div className="flex items-center gap-1">
              {[65, 80, 100].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChangeBrightness(preset)}
                  className={`px-2 h-6 rounded-lg text-[10px] font-bold tabular-nums border transition-colors cursor-pointer touch-manipulation ${
                    Number(brightness) === preset ? palette.cardActive : palette.cardIdle
                  }`}
                >
                  {preset}%
                </button>
              ))}
              <span className="font-mono text-xs font-bold tabular-nums ms-1 min-w-[36px] text-end">
                {brightness}%
              </span>
            </div>
          </div>
          <input
            type="range"
            min={45}
            max={100}
            step={5}
            value={Math.min(100, Math.max(45, brightness))}
            onChange={(e) => onChangeBrightness(Number(e.target.value))}
            className="w-full h-2 accent-primary cursor-pointer touch-manipulation"
            aria-label={t.pageBrightness || "سطوع الصفحة"}
          />
        </div>

        {/* 3. Warmth / Blue-Light Filter */}
        {onChangeWarmth && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className={`font-bold ${palette.mutedText}`}>
                {t.warmthFilterLabel || "مرشح الإضاءة الدافئة (حماية العين)"}
              </span>
              <span className="font-mono text-xs font-bold tabular-nums text-amber-500">
                {warmth}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={45}
              step={5}
              value={Math.min(45, Math.max(0, warmth))}
              onChange={(e) => onChangeWarmth(Number(e.target.value))}
              className="w-full h-2 accent-amber-500 cursor-pointer touch-manipulation"
              aria-label={t.warmthFilterShort || "مرشح الإضاءة الدافئة"}
            />
          </div>
        )}

        {/* 4. Crisp Text Contrast Toggle */}
        {onToggleContrastBoost && (
          <button
            type="button"
            onClick={onToggleContrastBoost}
            aria-pressed={contrastBoost}
            className={`w-full min-h-[44px] px-3 py-2 rounded-xl border flex items-center justify-between text-xs font-bold transition-colors cursor-pointer touch-manipulation ${
              contrastBoost ? palette.cardActive : palette.cardIdle
            }`}
          >
            <span>{t.contrastBoostLabel || "تعزيز وضوح الحبر والنص"}</span>
            <span
              className={`px-2 py-0.5 rounded-lg text-[10px] ${
                contrastBoost ? "bg-primary text-primary-foreground" : "bg-current/10"
              }`}
            >
              {contrastBoost ? t.statusEnabled || "مفعل" : t.statusNormal || "عادي"}
            </span>
          </button>
        )}

        {/* 5. Page View Mode */}
        {onSelectViewMode && (
          <div className="space-y-1.5">
            <label className={`text-xs font-bold ${palette.mutedText}`}>
              {t.viewModeLabel || "نمط عرض الصفحات"}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: "vertical", label: t.viewModeScroll || "تمرير عمودي" },
                { id: "single", label: t.viewModeSingle || "صفحة مفردة" },
              ].map((vm) => {
                const active = viewMode === vm.id;
                return (
                  <button
                    key={vm.id}
                    type="button"
                    onClick={() => onSelectViewMode(vm.id)}
                    aria-pressed={active}
                    className={`min-h-[40px] py-2 px-3 rounded-xl border text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer touch-manipulation whitespace-nowrap ${
                      active ? palette.cardActive + " font-bold" : palette.cardIdle
                    }`}
                  >
                    <span>{vm.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 6. Page Fit Mode */}
        <div className="space-y-1.5">
          <label className={`text-xs font-bold ${palette.mutedText}`}>
            {t.fitModeLabel || "مقاس الصفحة"}
          </label>
          <div className="grid grid-cols-2 gap-2">
            {fitModes.map((fm) => {
              const active = fitMode === fm.id;
              return (
                <button
                  key={fm.id}
                  type="button"
                  onClick={() => onSelectFitMode(fm.id)}
                  aria-pressed={active}
                  className={`min-h-[40px] py-2 px-3 rounded-xl border text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer touch-manipulation whitespace-nowrap ${
                    active ? palette.cardActive + " font-bold" : palette.cardIdle
                  }`}
                >
                  <fm.icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{fm.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * Floating "Go to page" dialog (100% Solid Opaque).
 */
export function GoToPanel({
  show,
  value,
  setValue,
  totalPages,
  onGo,
  onClose,
  darkMode = false,
  theme,
}) {
  const t = useT();
  const palette = getPanelPalette(theme, darkMode);
  if (!show) return null;
  return (
    <>
      <div
        data-viewer-ui="true"
        onClick={onClose}
        className="absolute inset-0 z-[80]"
      />
      <div
        data-viewer-ui="true"
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        dir={t.dir || "rtl"}
        className={`absolute bottom-4 left-1/2 -translate-x-1/2 z-[85] border rounded-2xl shadow-2xl p-3 flex items-center gap-2 ${palette.drawerBg}`}
      >
        <span className={`text-xs font-bold whitespace-nowrap ${palette.mutedText}`}>
          {t.goToPageTitle || "انتقال إلى صفحة:"}
        </span>
        <input
          autoFocus
          type="number"
          min={1}
          max={totalPages}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onGo()}
          placeholder={`1 - ${totalPages}`}
          className={`w-20 h-10 rounded-xl px-2.5 text-xs text-center font-mono focus:outline-none focus:ring-2 focus:ring-cyan-500/50 ${palette.inputBg}`}
        />
        <button
          type="button"
          onClick={onGo}
          className={`h-10 px-4 rounded-xl text-xs font-bold transition-colors cursor-pointer touch-manipulation ${palette.primaryBtn}`}
        >
          {t.goBtn || t.goToBtn || "انتقال"}
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.close || "إغلاق"}
          className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer touch-manipulation ${palette.closeBtn}`}
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </>
  );
}