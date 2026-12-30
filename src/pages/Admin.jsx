import { useState, useEffect } from "react";
import { appClient } from "@/api/appClient";
import { Plus, Pencil, Trash2, BookOpen, Upload, Shield, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import PageLogoLoader from "@/components/PageLogoLoader";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { inspectPdfFileForBook } from "@/lib/pdfLoader";
import { useDevT } from "@/lib/i18n-dev";
import { catLabel, bookLangLabel } from "@/lib/i18n-terms";
import { apiUrl, getAuthHeaders } from "@/lib/apiBase";

const categoryOptions = [
  "القرآن وعلومه",
  "الحديث الشريف",
  "الفقه الإسلامي",
  "السيرة النبوية",
  "العقيدة",
  "التزكية والرقائق",
  "التاريخ الإسلامي",
  "أخرى",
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
  rating: 0,
};

export default function Admin() {
  const dt = useDevT();
  const [adminAuthorized, setAdminAuthorized] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [adminPassword, setAdminPassword] = useState("");
  const [showAdminPwd, setShowAdminPwd] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [books, setBooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingBook, setEditingBook] = useState(null);
  const [form, setForm] = useState(emptyBook);
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(apiUrl("/api/dev/session"), {
          cache: "no-store",
          headers: getAuthHeaders(),
        });
        const data = await res.json().catch(() => ({}));
        if (active && res.ok && data?.ok && data?.isAdmin) {
          setAdminAuthorized(true);
        }
      } catch {}
      if (active) setCheckingAuth(false);
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (adminAuthorized) {
      loadBooks();
    }
  }, [adminAuthorized]);

  const handleAdminUnlock = async () => {
    if (!adminPassword.trim() || unlocking) return;
    setUnlocking(true);
    try {
      const res = await fetch(apiUrl("/api/dev/unlock"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: adminPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok && data?.sessionToken) {
        try { localStorage.setItem("dau_session_token", data.sessionToken); } catch {}
        setAdminAuthorized(true);
        setAdminPassword("");
      } else {
        toast.error(data?.error || dt.devWrongPassword || "كلمة المرور غير صحيحة");
      }
    } catch {
      toast.error("تعذر الاتصال بالخادم للتحقق من الصلاحية");
    } finally {
      setUnlocking(false);
    }
  };

  const loadBooks = async () => {
    setLoading(true);
    const allBooks = await appClient.entities.Book.list('-created_date', 1000);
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
      rating: book.rating || 0,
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
      rating: Number(form.rating) || 0,
    };

    try {
      if (editingBook) {
        await appClient.entities.Book.update(editingBook.id, data);
        toast.success(dt.adminBookUpdated);
      } else {
        await appClient.entities.Book.create(data);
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
      await appClient.entities.Book.delete(book.id);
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
      const derivedTitle =
        type !== "cover"
          ? file.name.replace(/\.pdf$/i, "").replace(/[-_+]+/g, " ").trim()
          : "";
      if (derivedTitle) {
        setForm((prev) => ({ ...prev, title: prev.title || derivedTitle }));
      }

      const tocExtractionPromise =
        type !== "cover"
          ? inspectPdfFileForBook(file).catch(() => ({ numPages: 0, outline: [] }))
          : null;

      const uploadRes = await appClient.integrations.Core.UploadFile({ file, forcePdf: type !== "cover" });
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
          pdf_url: file_url,
        }));
        setUploadingPdf(false);
        toast.success(dt.adminPdfUploaded);

        Promise.resolve(tocExtractionPromise)
          .then((extractedMeta) => {
            if (!extractedMeta) return;
            const foundOutline = Array.isArray(extractedMeta.outline) ? extractedMeta.outline : [];
            setForm((prev) => ({
              ...prev,
              toc: foundOutline.length > 0 ? foundOutline : prev.toc || [],
              pages_count:
                prev.pages_count ||
                (extractedMeta.numPages > 0 ? String(extractedMeta.numPages) : ""),
            }));
            if (foundOutline.length > 0) {
              toast.success(
                (dt.adminTocExtracted || "").replace(
                  "{count}",
                  String(foundOutline.length)
                )
              );
            }
          })
          .catch(() => {});
      }
    } catch (err) {
      toast.error(dt.adminUploadFailed + (err?.message || dt.adminUnknownErr));
      if (type === "cover") setUploadingCover(false);
      else setUploadingPdf(false);
    } finally {
      e.target.value = "";
    }
  };

  if (checkingAuth) {
    return <PageLogoLoader />;
  }

  if (!adminAuthorized) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center px-4" dir="rtl">
        <div className="bg-card border border-border rounded-2xl p-8 w-full max-w-sm shadow-xl space-y-5">
          <div className="flex flex-col items-center text-center">
            <div className="bg-primary/10 mb-3 rounded-2xl w-16 h-16 flex items-center justify-center ring-4 ring-primary/20">
              <Shield className="w-8 h-8 text-primary" />
            </div>
            <h1 className="text-xl font-bold text-foreground">إدارة المكتبة — دخول المشرف</h1>
            <p className="text-xs text-muted-foreground mt-1">
              هذه الصفحة محمية وتتطلب صلاحية المشرف الموثّقة على الخادم.
            </p>
          </div>
          <div className="space-y-3">
            <div className="relative">
              <Input
                type={showAdminPwd ? "text" : "password"}
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAdminUnlock()}
                placeholder="أدخل كلمة مرور المشرف"
                className="h-11 rounded-xl pl-10 text-center"
              />
              <button
                type="button"
                onClick={() => setShowAdminPwd((v) => !v)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showAdminPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <Button onClick={handleAdminUnlock} disabled={unlocking} className="w-full h-11 rounded-xl font-bold gap-2">
              <Shield className="w-4 h-4" />
              {unlocking ? "جارٍ التحقق..." : "دخول المشرف"}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return <PageLogoLoader />;
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8" dir="rtl">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{dt.adminBooksTitle}</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {(dt.adminBooksCount || "").replace("{count}", String(books.length))}
          </p>
        </div>
        <Button onClick={openCreate} className="gap-2 rounded-xl">
          <Plus className="w-4 h-4" />
          {dt.adminAddBook}
        </Button>
      </div>

      {/* Books Table */}
      <div className="bg-card rounded-2xl border border-border overflow-hidden">
        {books.length === 0 ? (
          <div className="text-center py-16">
            <BookOpen className="w-12 h-12 text-muted-foreground/30 mx-auto mb-3" />
            <p className="text-muted-foreground">{dt.adminNoBooksYet}</p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {books.map((book) => (
              <div key={book.id} className="flex items-center gap-4 p-4 hover:bg-muted/30 transition-colors">
                <div className="w-12 h-16 rounded-lg bg-muted flex items-center justify-center overflow-hidden shrink-0">
                  {book.cover_image ? (
                    <img src={book.cover_image} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <BookOpen className="w-5 h-5 text-muted-foreground" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-bold text-sm text-foreground truncate">{book.title}</h3>
                  <p className="text-xs text-muted-foreground">
                    {book.author} · {catLabel(book.category, dt.langCode)}
                  </p>
                </div>
                {book.is_featured && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-accent/20 text-accent-foreground font-medium shrink-0">
                    {dt.adminFeaturedBadge}
                  </span>
                )}
                <div className="flex gap-1 shrink-0">
                  <button
                    onClick={() => openEdit(book)}
                    className="p-2 rounded-lg hover:bg-muted transition-colors"
                  >
                    <Pencil className="w-4 h-4 text-muted-foreground" />
                  </button>
                  {confirmDeleteId === book.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleDelete(book)}
                        className="px-2 py-1 rounded-lg bg-destructive text-white text-xs font-bold"
                      >
                        {dt.adminConfirm}
                      </button>
                      <button
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 rounded-lg border border-border text-xs"
                      >
                        {dt.adminCancel}
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => handleDelete(book)}
                      className="p-2 rounded-lg hover:bg-destructive/10 transition-colors"
                    >
                      <Trash2 className="w-4 h-4 text-destructive" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add/Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" dir="rtl">
          <DialogHeader>
            <DialogTitle>
              {editingBook ? dt.adminEditBookTitle : dt.adminAddBookTitle}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-4">
            <div>
              <Label>{dt.adminBookTitleLabel}</Label>
              <Input
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                placeholder={dt.adminBookTitlePh}
                className="mt-1.5"
              />
            </div>
            <div>
              <Label>{dt.adminAuthorLabel}</Label>
              <Input
                value={form.author}
                onChange={(e) => setForm((p) => ({ ...p, author: e.target.value }))}
                placeholder={dt.adminAuthorPh}
                className="mt-1.5"
              />
            </div>
            <div>
              <Label>{dt.adminCategoryLabel}</Label>
              <Select value={form.category} onValueChange={(v) => setForm((p) => ({ ...p, category: v }))}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {categoryOptions.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {catLabel(cat, dt.langCode)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{dt.adminDescLabel}</Label>
              <Textarea
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                placeholder={dt.adminDescPh}
                rows={4}
                className="mt-1.5"
              />
            </div>
            <div>
              <Label>{dt.adminCoverLabel}</Label>
              <div className="mt-1.5 flex gap-2">
                <Input
                  value={form.cover_image}
                  onChange={(e) => setForm((p) => ({ ...p, cover_image: e.target.value }))}
                  placeholder={dt.adminCoverPh}
                  className="flex-1"
                />
                <label className="shrink-0">
                  <input type="file" accept="image/*" onChange={(e) => handleFileUpload(e, "cover")} className="hidden" />
                  <Button type="button" variant="outline" size="icon" className="cursor-pointer" asChild>
                    <span>{uploadingCover ? <div className="w-4 h-4 border-2 border-primary/20 border-t-primary rounded-full animate-spin" /> : <Upload className="w-4 h-4" />}</span>
                  </Button>
                </label>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>{dt.adminPagesLabel}</Label>
                <Input
                  type="number"
                  value={form.pages_count}
                  onChange={(e) => setForm((p) => ({ ...p, pages_count: e.target.value }))}
                  placeholder="0"
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label>{dt.adminRatingLabel}</Label>
                <Input
                  type="number"
                  min={0}
                  max={5}
                  step={0.5}
                  value={form.rating}
                  onChange={(e) => setForm((p) => ({ ...p, rating: e.target.value }))}
                  className="mt-1.5"
                />
              </div>
            </div>
            <div>
              <Label>{dt.adminLangLabel}</Label>
              <Select value={form.language} onValueChange={(v) => setForm((p) => ({ ...p, language: v }))}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {languageOptions.map((lang) => (
                    <SelectItem key={lang} value={lang}>
                      {bookLangLabel(lang, dt.langCode)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{dt.adminPdfLabel}</Label>
              <div className="mt-1.5 flex gap-2">
                <Input
                  value={form.pdf_url}
                  onChange={(e) => setForm((p) => ({ ...p, pdf_url: e.target.value }))}
                  placeholder={dt.adminPdfPh}
                  className="flex-1"
                />
                <label className="shrink-0">
                  <input type="file" accept=".pdf" onChange={(e) => handleFileUpload(e, "pdf")} className="hidden" />
                  <Button type="button" variant="outline" size="icon" className="cursor-pointer" asChild>
                    <span>{uploadingPdf ? <div className="w-4 h-4 border-2 border-primary/20 border-t-primary rounded-full animate-spin" /> : <Upload className="w-4 h-4" />}</span>
                  </Button>
                </label>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <Label>{dt.adminFeaturedLabel}</Label>
              <Switch
                checked={form.is_featured}
                onCheckedChange={(v) => setForm((p) => ({ ...p, is_featured: v }))}
              />
            </div>
            <Button onClick={handleSave} disabled={saving} className="w-full h-12 rounded-xl font-bold">
              {saving
                ? dt.adminSaving
                : editingBook
                ? dt.adminUpdateBookBtn
                : dt.adminCreateBookBtn}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}