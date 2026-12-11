import { j as jsxRuntimeExports } from "./vendor-motion-Twd3POF1.js";
import { a as reactExports, P as Plus, B as BookOpen, t as Pencil, u as Trash2, o as Upload } from "./vendor-icons-DzZG1Lhe.js";
import { d as base44, B as Button, h as catLabel, a0 as Label, a1 as Input, a2 as Select, a3 as SelectTrigger, a4 as SelectValue, a5 as SelectContent, a6 as SelectItem, a7 as Textarea, a8 as bookLangLabel, a9 as Switch, j as toast } from "./index-CeqlJ7fh.js";
import { P as PageLogoLoader } from "./PageLogoLoader-C5Bfhtrj.js";
import { u as useDevT, D as Dialog, a as DialogContent, b as DialogHeader, c as DialogTitle } from "./i18n-dev-Cnw_WiHx.js";
import { inspectPdfFileForBook } from "./pdfLoader-BhR6WryN.js";
import "./vendor-firebase-eDa9uAq2.js";
import "./vendor-pdf-O0qT2I8z.js";
const categoryOptions = [
  "القرآن وعلومه",
  "الحديث الشريف",
  "الفقه الإسلامي",
  "السيرة النبوية",
  "العقيدة",
  "التزكية والرقائق",
  "التاريخ الإسلامي",
  "أخرى"
];
const languageOptions = ["العربية", "الإنجليزية", "الفرنسية", "الأوردو", "أخرى"];
const emptyBook = {
  title: "",
  author: "",
  category: "القرآن وعلومه",
  description: "",
  cover_image: "",
  pages_count: "",
  language: "اورد",
  pdf_url: "",
  toc: [],
  is_featured: false,
  rating: 0
};
function Admin() {
  const dt = useDevT();
  const [books, setBooks] = reactExports.useState([]);
  const [loading, setLoading] = reactExports.useState(true);
  const [dialogOpen, setDialogOpen] = reactExports.useState(false);
  const [editingBook, setEditingBook] = reactExports.useState(null);
  const [form, setForm] = reactExports.useState(emptyBook);
  const [saving, setSaving] = reactExports.useState(false);
  const [uploadingCover, setUploadingCover] = reactExports.useState(false);
  const [uploadingPdf, setUploadingPdf] = reactExports.useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = reactExports.useState(null);
  reactExports.useEffect(() => {
    loadBooks();
  }, []);
  const loadBooks = async () => {
    const allBooks = await base44.entities.Book.list("-created_date", 1e3);
    setBooks(allBooks);
    setLoading(false);
  };
  const openCreate = () => {
    setEditingBook(null);
    setForm(emptyBook);
    setDialogOpen(true);
  };
  const parseTocList = (rawToc) => {
    if (!rawToc) return [];
    if (Array.isArray(rawToc)) return rawToc.filter((x) => x && !x.isAuto);
    if (typeof rawToc === "string") {
      try {
        const parsed = JSON.parse(rawToc);
        return Array.isArray(parsed) ? parsed.filter((x) => x && !x.isAuto) : [];
      } catch {
        return [];
      }
    }
    return [];
  };
  const openEdit = (book) => {
    setEditingBook(book);
    const realToc = parseTocList(book.toc);
    setForm({
      title: book.title || "",
      author: book.author || "",
      category: book.category || "القرآن وعلومه",
      description: book.description || "",
      cover_image: book.cover_image || "",
      pages_count: book.pages_count || "",
      language: book.language || "اورد",
      pdf_url: book.pdf_url || "",
      toc: realToc,
      is_featured: book.is_featured || false,
      rating: book.rating || 0
    });
    setDialogOpen(true);
  };
  const handleSave = async () => {
    const cleanTitle = (form.title || "").trim();
    if (!cleanTitle) {
      toast.error(dt.adminEnterTitleErr);
      return;
    }
    if (uploadingPdf || uploadingCover) {
      toast.info(dt.adminWaitUploadInfo);
      return;
    }
    const cleanAuthor = (form.author || "").trim() || "DAR AL TAWHID";
    setSaving(true);
    const cleanToc = parseTocList(form.toc);
    const data = {
      ...form,
      title: cleanTitle,
      author: cleanAuthor,
      category: form.category || "القرآن وعلومه",
      toc: cleanToc,
      pages_count: form.pages_count ? Number(form.pages_count) : null,
      rating: Number(form.rating) || 0
    };
    try {
      if (editingBook) {
        await base44.entities.Book.update(editingBook.id, data);
        toast.success(dt.adminBookUpdated);
      } else {
        await base44.entities.Book.create(data);
        toast.success(dt.adminBookAdded);
      }
      setDialogOpen(false);
      await loadBooks();
    } catch (err) {
      toast.error(dt.adminSaveFailed + (err?.message || dt.adminUnknownErr));
    } finally {
      setSaving(false);
    }
  };
  const handleDelete = async (book) => {
    if (confirmDeleteId !== book.id) {
      setConfirmDeleteId(book.id);
      return;
    }
    setConfirmDeleteId(null);
    try {
      await base44.entities.Book.delete(book.id);
      toast.success(dt.adminBookDeleted);
      await loadBooks();
    } catch (err) {
      toast.error(dt.adminDeleteFailed + (err?.message || dt.adminUnknownErr));
    }
  };
  const handleFileUpload = async (e, type) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (type === "cover") setUploadingCover(true);
    else setUploadingPdf(true);
    try {
      const derivedTitle = type !== "cover" ? file.name.replace(/\.pdf$/i, "").replace(/[-_+]+/g, " ").trim() : "";
      if (derivedTitle) {
        setForm((prev) => ({ ...prev, title: prev.title || derivedTitle }));
      }
      const uploadRes = await base44.integrations.Core.UploadFile({ file });
      const file_url = uploadRes?.file_url || uploadRes?.url || "";
      if (!file_url) throw new Error(dt.adminUploadLinkErr);
      if (type === "cover") {
        setForm((prev) => ({ ...prev, cover_image: file_url }));
        setUploadingCover(false);
        toast.success(dt.adminCoverUploaded);
      } else {
        setForm((prev) => ({
          ...prev,
          title: prev.title || derivedTitle,
          pdf_url: file_url
        }));
        setUploadingPdf(false);
        toast.success(dt.adminPdfUploaded);
        Promise.race([
          inspectPdfFileForBook(file),
          new Promise((resolve) => setTimeout(() => resolve({ numPages: 0, outline: [] }), 4500))
        ]).then((extractedMeta) => {
          if (!extractedMeta) return;
          setForm((prev) => ({
            ...prev,
            toc: Array.isArray(extractedMeta.outline) ? extractedMeta.outline : prev.toc || [],
            pages_count: prev.pages_count || (extractedMeta.numPages > 0 ? String(extractedMeta.numPages) : "")
          }));
          if (extractedMeta.outline?.length > 0) {
            toast.success(
              (dt.adminTocExtracted || "").replace(
                "{count}",
                String(extractedMeta.outline.length)
              )
            );
          }
        }).catch(() => {
        });
      }
    } catch (err) {
      toast.error(dt.adminUploadFailed + (err?.message || dt.adminUnknownErr));
      if (type === "cover") setUploadingCover(false);
      else setUploadingPdf(false);
    } finally {
      e.target.value = "";
    }
  };
  if (loading) {
    return /* @__PURE__ */ jsxRuntimeExports.jsx(PageLogoLoader, {});
  }
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8", dir: "rtl", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between mb-8", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("h1", { className: "text-2xl font-bold text-foreground", children: dt.adminBooksTitle }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm text-muted-foreground mt-1", children: (dt.adminBooksCount || "").replace("{count}", String(books.length)) })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { onClick: openCreate, className: "gap-2 rounded-xl", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Plus, { className: "w-4 h-4" }),
        dt.adminAddBook
      ] })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "bg-card rounded-2xl border border-border overflow-hidden", children: books.length === 0 ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "text-center py-16", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(BookOpen, { className: "w-12 h-12 text-muted-foreground/30 mx-auto mb-3" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-muted-foreground", children: dt.adminNoBooksYet })
    ] }) : /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "divide-y divide-border", children: books.map((book) => /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-4 p-4 hover:bg-muted/30 transition-colors", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-12 h-16 rounded-lg bg-muted flex items-center justify-center overflow-hidden shrink-0", children: book.cover_image ? /* @__PURE__ */ jsxRuntimeExports.jsx("img", { src: book.cover_image, alt: "", className: "w-full h-full object-cover" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(BookOpen, { className: "w-5 h-5 text-muted-foreground" }) }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex-1 min-w-0", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { className: "font-bold text-sm text-foreground truncate", children: book.title }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { className: "text-xs text-muted-foreground", children: [
          book.author,
          " · ",
          catLabel(book.category, dt.langCode)
        ] })
      ] }),
      book.is_featured && /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-xs px-2 py-0.5 rounded-full bg-accent/20 text-accent-foreground font-medium shrink-0", children: dt.adminFeaturedBadge }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex gap-1 shrink-0", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          "button",
          {
            onClick: () => openEdit(book),
            className: "p-2 rounded-lg hover:bg-muted transition-colors",
            children: /* @__PURE__ */ jsxRuntimeExports.jsx(Pencil, { className: "w-4 h-4 text-muted-foreground" })
          }
        ),
        confirmDeleteId === book.id ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              onClick: () => handleDelete(book),
              className: "px-2 py-1 rounded-lg bg-destructive text-white text-xs font-bold",
              children: dt.adminConfirm
            }
          ),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              onClick: () => setConfirmDeleteId(null),
              className: "px-2 py-1 rounded-lg border border-border text-xs",
              children: dt.adminCancel
            }
          )
        ] }) : /* @__PURE__ */ jsxRuntimeExports.jsx(
          "button",
          {
            onClick: () => handleDelete(book),
            className: "p-2 rounded-lg hover:bg-destructive/10 transition-colors",
            children: /* @__PURE__ */ jsxRuntimeExports.jsx(Trash2, { className: "w-4 h-4 text-destructive" })
          }
        )
      ] })
    ] }, book.id)) }) }),
    /* @__PURE__ */ jsxRuntimeExports.jsx(Dialog, { open: dialogOpen, onOpenChange: setDialogOpen, children: /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogContent, { className: "max-w-lg max-h-[90vh] overflow-y-auto", dir: "rtl", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(DialogHeader, { children: /* @__PURE__ */ jsxRuntimeExports.jsx(DialogTitle, { children: editingBook ? dt.adminEditBookTitle : dt.adminAddBookTitle }) }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "space-y-4 mt-4", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { children: dt.adminBookTitleLabel }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            Input,
            {
              value: form.title,
              onChange: (e) => setForm((p) => ({ ...p, title: e.target.value })),
              placeholder: dt.adminBookTitlePh,
              className: "mt-1.5"
            }
          )
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { children: dt.adminAuthorLabel }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            Input,
            {
              value: form.author,
              onChange: (e) => setForm((p) => ({ ...p, author: e.target.value })),
              placeholder: dt.adminAuthorPh,
              className: "mt-1.5"
            }
          )
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { children: dt.adminCategoryLabel }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs(Select, { value: form.category, onValueChange: (v) => setForm((p) => ({ ...p, category: v })), children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(SelectTrigger, { className: "mt-1.5", children: /* @__PURE__ */ jsxRuntimeExports.jsx(SelectValue, {}) }),
            /* @__PURE__ */ jsxRuntimeExports.jsx(SelectContent, { children: categoryOptions.map((cat) => /* @__PURE__ */ jsxRuntimeExports.jsx(SelectItem, { value: cat, children: catLabel(cat, dt.langCode) }, cat)) })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { children: dt.adminDescLabel }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            Textarea,
            {
              value: form.description,
              onChange: (e) => setForm((p) => ({ ...p, description: e.target.value })),
              placeholder: dt.adminDescPh,
              rows: 4,
              className: "mt-1.5"
            }
          )
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { children: dt.adminCoverLabel }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-1.5 flex gap-2", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              Input,
              {
                value: form.cover_image,
                onChange: (e) => setForm((p) => ({ ...p, cover_image: e.target.value })),
                placeholder: dt.adminCoverPh,
                className: "flex-1"
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { className: "shrink-0", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("input", { type: "file", accept: "image/*", onChange: (e) => handleFileUpload(e, "cover"), className: "hidden" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { type: "button", variant: "outline", size: "icon", className: "cursor-pointer", asChild: true, children: /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: uploadingCover ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-4 h-4 border-2 border-primary/20 border-t-primary rounded-full animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Upload, { className: "w-4 h-4" }) }) })
            ] })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid grid-cols-2 gap-4", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { children: dt.adminPagesLabel }),
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              Input,
              {
                type: "number",
                value: form.pages_count,
                onChange: (e) => setForm((p) => ({ ...p, pages_count: e.target.value })),
                placeholder: "0",
                className: "mt-1.5"
              }
            )
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { children: dt.adminRatingLabel }),
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              Input,
              {
                type: "number",
                min: 0,
                max: 5,
                step: 0.5,
                value: form.rating,
                onChange: (e) => setForm((p) => ({ ...p, rating: e.target.value })),
                className: "mt-1.5"
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { children: dt.adminLangLabel }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs(Select, { value: form.language, onValueChange: (v) => setForm((p) => ({ ...p, language: v })), children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(SelectTrigger, { className: "mt-1.5", children: /* @__PURE__ */ jsxRuntimeExports.jsx(SelectValue, {}) }),
            /* @__PURE__ */ jsxRuntimeExports.jsx(SelectContent, { children: languageOptions.map((lang) => /* @__PURE__ */ jsxRuntimeExports.jsx(SelectItem, { value: lang, children: bookLangLabel(lang, dt.langCode) }, lang)) })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { children: dt.adminPdfLabel }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-1.5 flex gap-2", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              Input,
              {
                value: form.pdf_url,
                onChange: (e) => setForm((p) => ({ ...p, pdf_url: e.target.value })),
                placeholder: dt.adminPdfPh,
                className: "flex-1"
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { className: "shrink-0", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("input", { type: "file", accept: ".pdf", onChange: (e) => handleFileUpload(e, "pdf"), className: "hidden" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { type: "button", variant: "outline", size: "icon", className: "cursor-pointer", asChild: true, children: /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: uploadingPdf ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-4 h-4 border-2 border-primary/20 border-t-primary rounded-full animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Upload, { className: "w-4 h-4" }) }) })
            ] })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { children: dt.adminFeaturedLabel }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            Switch,
            {
              checked: form.is_featured,
              onCheckedChange: (v) => setForm((p) => ({ ...p, is_featured: v }))
            }
          )
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { onClick: handleSave, disabled: saving, className: "w-full h-12 rounded-xl font-bold", children: saving ? dt.adminSaving : editingBook ? dt.adminUpdateBookBtn : dt.adminCreateBookBtn })
      ] })
    ] }) })
  ] });
}
export {
  Admin as default
};
