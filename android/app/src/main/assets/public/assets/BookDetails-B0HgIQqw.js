const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/pdfLoader-BhR6WryN.js","assets/vendor-pdf-O0qT2I8z.js","assets/index-CeqlJ7fh.js","assets/vendor-motion-Twd3POF1.js","assets/vendor-icons-DzZG1Lhe.js","assets/vendor-firebase-eDa9uAq2.js","assets/index-CC_ZZmHZ.css"])))=>i.map(i=>d[i]);
import { u as useNavigate, a as useParams, b as useT, c as useOnlineStatus, g as getBook, d as base44, i as isPdfDownloaded, _ as __vitePreload, e as getAccountEmail, f as getFavoriteIds, L as Link, S as SmartImage, h as catLabel, B as Button, t as toggleFavorite, j as toast, k as downloadBookPdf, l as addDownloadedBookId } from "./index-CeqlJ7fh.js";
import { j as jsxRuntimeExports, m as motion } from "./vendor-motion-Twd3POF1.js";
import { a as reactExports, B as BookOpen, a5 as WifiOff, O as ArrowRight, H as Heart, U as User, e as Star, ai as FileText, f as BookMarked, aj as Download, a6 as CircleCheckBig } from "./vendor-icons-DzZG1Lhe.js";
import "./vendor-firebase-eDa9uAq2.js";
function MobileHeader({ title = "", onBack = void 0 }) {
  useNavigate();
  return /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "md:hidden safe-area-top -mt-2 mb-2" });
}
function BookDetails() {
  const { id } = useParams();
  const t = useT();
  const [book, setBook] = reactExports.useState(null);
  const [isFavorite, setIsFavorite] = reactExports.useState(false);
  const [loading, setLoading] = reactExports.useState(true);
  const [user, setUser] = reactExports.useState(null);
  const [pdfDownloaded, setPdfDownloaded] = reactExports.useState(false);
  const [downloading, setDownloading] = reactExports.useState(false);
  const [downloadProgress, setDownloadProgress] = reactExports.useState(0);
  const { isOnline } = useOnlineStatus();
  reactExports.useEffect(() => {
    let active = true;
    loadBook(() => active);
    return () => {
      active = false;
    };
  }, [id]);
  const loadBook = async (isActive = () => true) => {
    const [b, u] = await Promise.all([
      getBook(id),
      base44.auth.me().catch(() => null)
    ]);
    if (!isActive()) return;
    if (b) setBook(b);
    setUser(u);
    setLoading(false);
    if (b?.pdf_url) {
      isPdfDownloaded(b.pdf_url).then((downloaded) => {
        if (isActive()) setPdfDownloaded(downloaded);
      }).catch(() => {
      });
      __vitePreload(async () => {
        const { prefetchPdf } = await import("./pdfLoader-BhR6WryN.js");
        return { prefetchPdf };
      }, true ? __vite__mapDeps([0,1,2,3,4,5,6]) : void 0).then(({ prefetchPdf }) => prefetchPdf(b.pdf_url, { bookId: b.id, title: b.title })).catch(() => {
      });
    }
    const favEmail = getAccountEmail(u) || "guest@local";
    getFavoriteIds(favEmail).then((favIds) => {
      if (isActive()) setIsFavorite(favIds.includes(id));
    }).catch(() => {
    });
  };
  const handleToggleFavorite = async () => {
    const favEmail = getAccountEmail(user) || "guest@local";
    const added = await toggleFavorite(id, favEmail);
    setIsFavorite(Boolean(added));
    toast.success(added ? t.addFav || "تمت الإضافة إلى المفضلة ✓" : t.removeFav || "تمت الإزالة من المفضلة");
  };
  const handleDownload = async () => {
    if (!book?.pdf_url) return;
    setDownloading(true);
    setDownloadProgress(0);
    try {
      await downloadBookPdf(book, (p) => {
        if (p.percent !== void 0) setDownloadProgress(p.percent);
      });
      setPdfDownloaded(true);
      addDownloadedBookId(getAccountEmail(user), book.id);
      toast.success(t.downloadDone);
    } catch (e) {
      toast.error(t.downloadFailed);
    }
    setDownloading(false);
  };
  if (loading) {
    return /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8", children: /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid md:grid-cols-3 gap-8", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "md:col-span-1", children: /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "aspect-[3/4] rounded-2xl bg-muted animate-pulse" }) }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "md:col-span-2 space-y-4", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "h-6 w-24 bg-muted rounded-full animate-pulse" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "h-8 w-3/4 bg-muted rounded animate-pulse" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "h-4 w-1/3 bg-muted rounded animate-pulse" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "h-24 w-full bg-muted rounded-xl animate-pulse" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "h-12 w-full bg-muted rounded-xl animate-pulse" })
      ] })
    ] }) });
  }
  if (!book) {
    return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "text-center py-20 px-4", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(BookOpen, { className: "w-16 h-16 text-muted-foreground/30 mx-auto mb-4" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { className: "text-lg font-bold mb-2", children: t.bookNotFound }),
      /* @__PURE__ */ jsxRuntimeExports.jsx(Link, { to: "/books", className: "text-primary text-sm hover:underline", children: t.backToLib })
    ] });
  }
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsx(MobileHeader, { title: book?.title }),
    !isOnline && /* @__PURE__ */ jsxRuntimeExports.jsxs(
      motion.div,
      {
        initial: { opacity: 0, y: -10 },
        animate: { opacity: 1, y: 0 },
        className: "flex items-center gap-2 px-4 py-2.5 rounded-xl bg-orange-500/10 border border-orange-500/30 text-orange-700 dark:text-orange-400 text-xs font-bold mb-4",
        children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(WifiOff, { className: "w-4 h-4" }),
          t.offlineMode
        ]
      }
    ),
    /* @__PURE__ */ jsxRuntimeExports.jsxs(Link, { to: "/books", className: "hidden md:inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground mb-8 transition-colors", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(ArrowRight, { className: "w-4 h-4" }),
      t.backToLib
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs(
      motion.div,
      {
        initial: { opacity: 0, y: 20 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.5 },
        className: "grid md:grid-cols-3 gap-8",
        children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "md:col-span-1", children: /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "aspect-[3/4] max-w-[230px] sm:max-w-[260px] md:max-w-none mx-auto md:mx-0 rounded-2xl overflow-hidden bg-gradient-to-br from-primary/15 to-primary/5 border border-border flex items-center justify-center shadow-lg shadow-primary/10", children: book.cover_image ? /* @__PURE__ */ jsxRuntimeExports.jsx(SmartImage, { src: book.cover_image, alt: book.title, className: "w-full h-full object-cover", fallback: () => /* @__PURE__ */ jsxRuntimeExports.jsx(BookOpen, { className: "w-16 h-16 text-primary/30" }) }) : /* @__PURE__ */ jsxRuntimeExports.jsx(BookOpen, { className: "w-16 h-16 text-primary/30" }) }) }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "md:col-span-2 min-w-0", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-start justify-between gap-3 sm:gap-4 mb-4", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0 flex-1", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-primary/10 font-semibold mb-3 text-[hsl(var(--primary))]", children: catLabel(book.category, t.langCode) }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("h1", { className: "text-xl sm:text-2xl md:text-3xl font-black text-foreground leading-tight break-words", children: book.title })
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex items-center gap-2 shrink-0", children: /* @__PURE__ */ jsxRuntimeExports.jsx(
                "button",
                {
                  type: "button",
                  onClick: handleToggleFavorite,
                  title: isFavorite ? t.removeFav : t.addFav,
                  "aria-label": isFavorite ? t.removeFav : t.addFav,
                  className: `shrink-0 w-11 h-11 rounded-xl border flex items-center justify-center hover:bg-muted active:scale-95 transition-all ${isFavorite ? "border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30" : "border-border hover:border-primary/30"}`,
                  children: /* @__PURE__ */ jsxRuntimeExports.jsx(Heart, { className: `w-5 h-5 transition-all ${isFavorite ? "fill-red-500 text-red-500 scale-110" : "text-muted-foreground"}` })
                }
              ) })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2 text-muted-foreground mb-6", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(User, { className: "w-4 h-4 opacity-100 text-[hsl(var(--primary))]" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-sm font-medium", children: book.author })
            ] }),
            book.rating > 0 && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2 mb-6", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex gap-0.5", children: [...Array(5)].map(
                (_, i) => /* @__PURE__ */ jsxRuntimeExports.jsx(Star, { className: `w-4 h-4 ${i < Math.round(book.rating) ? "fill-accent text-accent" : "text-border"}` }, i)
              ) }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "text-sm text-muted-foreground", children: [
                book.rating,
                " / 5"
              ] })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-2 gap-3 mb-6", children: book.pages_count > 0 && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-4 rounded-xl bg-muted/50 border border-border hover:border-primary/20 transition-colors", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(FileText, { className: "w-4 h-4 mb-1" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-lg font-bold text-[hsl(var(--primary))]", children: book.pages_count }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-[hsl(var(--popover-foreground))]", children: t.pages })
            ] }) }),
            book.description && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mb-8", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { className: "text-sm font-bold text-foreground mb-3", children: t.aboutBook }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm text-muted-foreground leading-relaxed whitespace-pre-line", children: book.description })
            ] }),
            book.pdf_url && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "space-y-2", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(
                Link,
                {
                  to: `/read/${book.id}`,
                  className: "block",
                  onClick: () => {
                    __vitePreload(async () => {
                      const { prefetchPdf } = await import("./pdfLoader-BhR6WryN.js");
                      return { prefetchPdf };
                    }, true ? __vite__mapDeps([0,1,2,3,4,5,6]) : void 0).then(({ prefetchPdf }) => prefetchPdf(book.pdf_url, { bookId: book.id, title: book.title })).catch(() => {
                    });
                  },
                  children: /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { className: "w-full gap-2 h-12 text-sm font-bold shadow-lg shadow-primary/20 hover:shadow-xl hover:shadow-primary/30 transition-shadow rounded-[4px_24px_4px_24px]", children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx(BookMarked, { className: "w-4 h-4" }),
                    t.readBook
                  ] })
                }
              ),
              isOnline && !pdfDownloaded && !downloading && /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { variant: "outline", onClick: handleDownload, className: "w-full gap-2 h-10 rounded-xl text-sm hover:border-primary/30 bg-[hsl(var(--foreground))] text-[hsl(var(--background))]", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(Download, { className: "w-4 h-4" }),
                t.downloadOffline
              ] }),
              downloading && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "w-full px-4 py-3 rounded-xl border border-primary/20 bg-primary/5", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between text-xs mb-2", children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-muted-foreground", children: t.downloading }),
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "font-bold text-primary", children: [
                    downloadProgress,
                    "%"
                  ] })
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "h-2 rounded-full bg-muted overflow-hidden", children: /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "h-full bg-gradient-to-l from-primary to-primary/80 rounded-full transition-all", style: { width: `${downloadProgress}%` } }) })
              ] }),
              pdfDownloaded && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2 px-4 py-2.5 rounded-xl bg-green-500/5 border border-green-500/20 text-green-700 dark:text-green-400 text-xs font-bold", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(CircleCheckBig, { className: "w-4 h-4" }),
                t.availableOffline
              ] })
            ] })
          ] })
        ]
      }
    )
  ] });
}
export {
  BookDetails as default
};
