import { useState, useEffect, useMemo, useCallback, useRef, useDeferredValue } from "react";
import { Search, X, LayoutGrid, List, RotateCcw, BookOpen, Star, BookMarked, Heart } from "lucide-react";
import AISearch, { runOfflineSmartBookSearch } from "../components/AISearch";
import BookCard from "../components/BookCard";
import { SkeletonGrid } from "../components/Skeleton";
import { Input } from "@/components/ui/input";
import { MobileSelect } from "@/components/ui/mobile-select";
import { useT } from "@/lib/i18n";
import { useAuth } from "@/lib/AuthContext";
import { bookLangLabel, catLabel } from "@/lib/i18n-terms";
import { getBooks, getFavoriteIds, toggleFavorite } from "@/lib/offlineSync";
import { getAccountEmail, getDownloadedBookIds } from "@/lib/activeUser";
import { getReadBookIds } from "@/lib/activityLog";
import { useContentRefresh } from "@/hooks/useContentSync";
import PullToRefresh from "@/components/PullToRefresh";
import { forceSyncNow } from "@/lib/contentSyncEngine";
import { Link, useNavigate, useLocation } from "react-router-dom";
import SmartImage from "@/components/SmartImage";
import { toast } from "sonner";

const BOOKS_BATCH_SIZE = 24;
const bookCreatedTsCache = new WeakMap();
const getBookCreatedTs = (book) => {
  if (!book || typeof book !== "object") return 0;
  let ts = bookCreatedTsCache.get(book);
  if (ts === undefined) {
    ts = book.created_date ? Date.parse(book.created_date) || 0 : 0;
    bookCreatedTsCache.set(book, ts);
  }
  return ts;
};

export default function Books() {
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const [books, setBooks] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState("newest");
  const [activeCategory, setActiveCategory] = useState("الكل");
  const [viewMode, setViewMode] = useState("grid"); // 'grid' | 'list'
  const { user } = useAuth();
  const [preferredLanguage, setPreferredLanguage] = useState("الكل");
  const [aiResults, setAiResults] = useState(null);
  const [aiLabel, setAiLabel] = useState("");
  const [visibleCount, setVisibleCount] = useState(BOOKS_BATCH_SIZE);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const loadMoreRef = useRef(null);
  const userRef = useRef(user);
  userRef.current = user;

  const urlParams = new URLSearchParams(location.search);
  const categoryParam = urlParams.get("category");
  const activityFilter = urlParams.get("filter"); // 'read' | 'downloaded' | null

  useEffect(() => {
    if (categoryParam) setActiveCategory(categoryParam);
  }, [categoryParam]);

  useEffect(() => {
    if (user?.preferred_language && user.preferred_language !== "الكل") {
      setPreferredLanguage(user.preferred_language);
    }
    const favEmail = getAccountEmail(user) || "guest@local";
    getFavoriteIds(favEmail)
      .then((favIds) => setFavorites(favIds || []))
      .catch(() => {});
  }, [user]);

  const loadData = useCallback(async () => {
    const allBooks = await getBooks().catch(() => []);
    setBooks(allBooks || []);
    setLoading(false);
    const favEmail = getAccountEmail(userRef.current) || "guest@local";
    getFavoriteIds(favEmail)
      .then((favIds) => setFavorites(favIds || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Auto-refresh when books change in background
  useContentRefresh(["books"], loadData);

  const handleToggleFavorite = useCallback(async (bookId) => {
    const favEmail = getAccountEmail(userRef.current) || "guest@local";
    const added = await toggleFavorite(bookId, favEmail);
    setFavorites((prev) =>
      added ? [...prev, bookId] : prev.filter((id) => id !== bookId)
    );
    toast.success(added ? (t.addFav || "تمت الإضافة إلى المفضلة ✓") : (t.removeFav || "تمت الإزالة من المفضلة"));
  }, [t.addFav, t.removeFav]);

  // Extract unique categories and counts
  const categoriesWithCounts = useMemo(() => {
    const counts = {};
    for (const b of books) {
      if (b.category) {
        counts[b.category] = (counts[b.category] || 0) + 1;
      }
    }
    const list = Object.keys(counts).map((cat) => ({
      name: cat,
      count: counts[cat],
    }));
    list.sort((a, b) => b.count - a.count);
    return [{ name: "الكل", count: books.length }, ...list];
  }, [books]);

  const sortBooks = useCallback((list) => {
    const arr = [...list];
    if (sortBy === "title")
      arr.sort((a, b) =>
        String(a.title || "").localeCompare(String(b.title || ""), "ar")
      );
    else if (sortBy === "rating")
      arr.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    else if (sortBy === "oldest")
      arr.sort((a, b) => getBookCreatedTs(a) - getBookCreatedTs(b));
    else
      arr.sort((a, b) => getBookCreatedTs(b) - getBookCreatedTs(a));
    return arr;
  }, [sortBy]);

  const filteredBooks = useMemo(() => {
    if (aiResults) return aiResults;
    const readIdsSet =
      activityFilter === "read"
        ? new Set(getReadBookIds().map((e) => String(e.bookId)))
        : null;
    const downloadedIdsSet =
      activityFilter === "downloaded"
        ? new Set(getDownloadedBookIds(getAccountEmail(user)).map(String))
        : null;

    const baseFiltered = books.filter((book) => {
      if (book.status && book.status !== "published") return false;
      if (readIdsSet && !readIdsSet.has(String(book.id))) return false;
      if (downloadedIdsSet && !downloadedIdsSet.has(String(book.id))) return false;
      const matchesCategory =
        activeCategory === "الكل" || book.category === activeCategory;
      const matchesLanguage =
        preferredLanguage === "الكل" ||
        !book.language ||
        book.language === preferredLanguage;
      return matchesCategory && matchesLanguage;
    });
    if (deferredSearchQuery && deferredSearchQuery.trim()) {
      return runOfflineSmartBookSearch(baseFiltered, deferredSearchQuery);
    }
    return sortBooks(baseFiltered);
  }, [aiResults, books, activeCategory, preferredLanguage, deferredSearchQuery, sortBooks, activityFilter, user]);

  useEffect(() => {
    setVisibleCount(BOOKS_BATCH_SIZE);
  }, [activeCategory, preferredLanguage, deferredSearchQuery, sortBy, activityFilter, aiResults, viewMode]);

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || visibleCount >= filteredBooks.length) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisibleCount(filteredBooks.length);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(prev + BOOKS_BATCH_SIZE, filteredBooks.length));
        }
      },
      { rootMargin: "320px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibleCount, filteredBooks.length]);

  const visibleBooks = useMemo(
    () => filteredBooks.slice(0, visibleCount),
    [filteredBooks, visibleCount]
  );

  const favSet = useMemo(() => new Set(favorites), [favorites]);

  const resetAllFilters = () => {
    setActiveCategory("الكل");
    setSearchQuery("");
    setPreferredLanguage("الكل");
    setAiResults(null);
    setAiLabel("");
    if (activityFilter) navigate("/books", { replace: true });
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <SkeletonGrid
          count={10}
          cols="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
        />
      </div>
    );
  }

  return (
    <PullToRefresh
      onRefresh={async () => {
        await forceSyncNow();
        await loadData();
      }}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Header */}
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground mb-1">
              {t.library}
            </h1>
            <p className="text-sm text-muted-foreground">{t.librarySub}</p>
          </div>

          {/* View Mode Toggle */}
          <div className="flex items-center gap-1.5 self-start sm:self-auto bg-muted/60 p-1 rounded-xl border border-border">
            <button
              onClick={() => setViewMode("grid")}
              className={`p-2 rounded-lg transition-colors ${
                viewMode === "grid"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              title={t.gridViewTitle || "عرض الشبكة"}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode("list")}
              className={`p-2 rounded-lg transition-colors ${
                viewMode === "list"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              title={t.listViewTitle || "عرض القائمة"}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* AI Search Engine */}
        <AISearch
          books={books}
          onResults={(results, label) => {
            setAiResults(results);
            setAiLabel(label);
          }}
          onClear={() => {
            setAiResults(null);
            setAiLabel("");
          }}
        />

        {/* Search Bar with Clear Icon */}
        <div className="relative mb-4 group">
          <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-5 h-5 group-focus-within:text-primary transition-colors text-muted-foreground" />
          <Input
            placeholder={t.searchPlaceholder}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pr-11 pl-10 h-12 rounded-xl bg-card border-border text-sm focus-visible:border-primary focus-visible:ring-primary/20 transition-colors"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute left-3 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Category Horizontal Filter Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-3 mb-4 scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0">
          {categoriesWithCounts.map((cat) => {
            const isActive = activeCategory === cat.name;
            return (
              <button
                key={cat.name}
                onClick={() => setActiveCategory(cat.name)}
                className={`shrink-0 flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-medium transition-all ${
                  isActive
                    ? "bg-primary text-primary-foreground shadow-xs font-bold"
                    : "bg-card border border-border/80 text-muted-foreground hover:text-foreground hover:border-border"
                }`}
              >
                <span>{catLabel(cat.name, t.langCode)}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                    isActive
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {cat.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* AI Results Pill */}
        {aiResults && (
          <div className="mb-4 px-4 py-2.5 rounded-xl bg-accent/10 border border-accent/30 text-sm text-foreground flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-accent">✨</span>
              <span>
                {aiLabel} — {aiResults.length} {t.booksCount}
              </span>
            </div>
            <button
              onClick={() => {
                setAiResults(null);
                setAiLabel("");
              }}
              className="text-xs text-muted-foreground hover:text-foreground underline"
            >
              {t.showAll || "إلغاء"}
            </button>
          </div>
        )}

        {/* Controls / Stats Row */}
        <div className="flex flex-wrap items-center justify-between mb-5 gap-2.5">
          <p className="text-sm text-muted-foreground shrink-0 font-medium">
            {filteredBooks.length} {t.booksCount}
          </p>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
            {preferredLanguage !== "الكل" && (
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-muted-foreground">
                  {t.lang}: {bookLangLabel(preferredLanguage, t.langCode)}
                </span>
                <button
                  onClick={() => setPreferredLanguage("الكل")}
                  className="text-xs text-primary hover:underline"
                >
                  {t.showAll}
                </button>
              </div>
            )}
            <MobileSelect
              value={sortBy}
              onValueChange={setSortBy}
              placeholder={t.sortBy}
              options={[
                { value: "newest", label: t.sortNewest },
                { value: "oldest", label: t.sortOldest },
                { value: "title", label: t.sortTitle },
                { value: "rating", label: t.sortRating },
              ]}
            />
          </div>
        </div>

        {/* Books Content: Grid vs List */}
        {viewMode === "grid" ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
            {visibleBooks.map((book) => (
              <BookCard
                key={book.id}
                book={book}
                isFavorite={favSet.has(book.id)}
                onToggleFavorite={handleToggleFavorite}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            {visibleBooks.map((book) => {
              const isFav = favSet.has(book.id);
              return (
                <div
                  key={book.id}
                  className="group flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 rounded-2xl bg-card border border-border/80 hover:border-primary/40 hover:shadow-md transition-all gap-4"
                >
                  <Link
                    to={`/book/${book.id}`}
                    className="flex items-center gap-4 flex-1 min-w-0"
                  >
                    <div className="w-16 h-22 rounded-xl overflow-hidden bg-muted border border-border shrink-0 flex items-center justify-center">
                      {book.cover_image ? (
                        <SmartImage
                          src={book.cover_image}
                          alt={book.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                      ) : (
                        <BookOpen className="w-8 h-8 text-muted-foreground/30" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-primary/10 text-primary">
                          {catLabel(book.category, t.langCode)}
                        </span>
                        {book.rating > 0 && (
                          <span className="text-[11px] flex items-center gap-1 text-amber-500 font-bold">
                            <Star className="w-3 h-3 fill-amber-500" />
                            {book.rating}
                          </span>
                        )}
                      </div>
                      <h3 className="font-bold text-base text-foreground group-hover:text-primary transition-colors line-clamp-1">
                        {book.title}
                      </h3>
                      {book.author && (
                        <p className="text-xs text-muted-foreground leading-loose pb-0.5 truncate mt-0.5">
                          {book.author}
                        </p>
                      )}
                      {book.description && (
                        <p className="text-xs text-muted-foreground/80 line-clamp-2 mt-1 hidden sm:block">
                          {book.description}
                        </p>
                      )}
                    </div>
                  </Link>

                  <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(book.id)}
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors ${
                        isFav
                          ? "border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-500"
                          : "border-border hover:border-primary/40 text-muted-foreground hover:text-foreground"
                      }`}
                      title={isFav ? t.removeFav : t.addFav}
                      aria-label={isFav ? t.removeFav : t.addFav}
                    >
                      <Heart
                        className={`w-4 h-4 ${isFav ? "fill-red-500 text-red-500" : ""}`}
                      />
                    </button>
                    <button
                      onClick={() => navigate(`/read/${book.id}`)}
                      className="px-4 py-2 rounded-[4px_20px_4px_20px] bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition-colors flex items-center gap-1.5"
                    >
                      <BookMarked className="w-3.5 h-3.5" />
                      {t.readBook || "قراءة"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {visibleCount < filteredBooks.length && (
          <div ref={loadMoreRef} className="h-8 w-full" aria-hidden="true" />
        )}

        {/* Empty State with Reset Filters Button */}
        {filteredBooks.length === 0 && (
          <div className="text-center py-20 bg-card/40 rounded-3xl border border-dashed border-border/80 mt-4">
            <Search className="w-12 h-12 text-muted-foreground/30 mx-auto mb-3" />
            <h3 className="font-bold text-foreground mb-1">{t.noResults}</h3>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto mb-4">
              {t.noResultsSub}
            </p>
            <button
              onClick={resetAllFilters}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-[4px_20px_4px_20px] bg-primary/10 text-primary hover:bg-primary/20 text-xs font-bold transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t.resetFilters || "إعادة ضبط التصفية"}
            </button>
          </div>
        )}
      </div>
    </PullToRefresh>
  );
}