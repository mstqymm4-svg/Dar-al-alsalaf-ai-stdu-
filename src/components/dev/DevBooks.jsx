import { useState, useEffect } from "react";
import { appClient, deleteFirestorePdfChunks, getCloudStorageStatus } from "@/api/appClient";
import { BookPlus, Pencil, Trash2, Upload, Check, Search, RefreshCw, BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { getSetting } from "@/lib/settingsStore";
import { deleteCachedBook, deleteCachedPdf } from "@/lib/offlineDB";
import { inspectPdfFileForBook } from "@/lib/pdfLoader";
import { normalizeCloudAssetUrl, shouldPreferPdfProxy } from "@/lib/cloudLinks";
import { apiUrl } from "@/lib/apiBase";


const DEFAULT_CATS = ["القرآن وعلومه","الحديث الشريف","الفقه الإسلامي","السيرة النبوية","العقيدة","التزكية والرقائق","التاريخ الإسلامي","أخرى"];
const emptyForm = { title:"", author:"", category:"القرآن وعلومه", description:"", cover_image:"", pages_count:"", language:"العربية", pdf_url:"", toc:[], is_featured:false, rating:0, status:"published" };
const STATUS_OPTIONS = [{ value:"published", label:"منشور", color:"text-green-600" },{ value:"draft", label:"مسودة", color:"text-amber-600" },{ value:"hidden", label:"مخفي", color:"text-red-500" }];

// Derive a clean book title from a PDF filename / direct URL (editable manually)
const titleFromPdfUrl = (url) => {
  try {
    const name = decodeURIComponent(String(url).split("?")[0].split("#")[0]).split("/").pop() || "";
    if (!/\.pdf$/i.test(name)) return "";
    return name.replace(/\.pdf$/i, "").replace(/[-_+]+/g, " ").trim();
  } catch (e) { return ""; }
};

export default function DevBooks() {
  const [books, setBooks]           = useState([]);
  const [loading, setLoading]       = useState(true);
  const [search, setSearch]         = useState("");
  const [filter, setFilter]         = useState("all");
  const [selected, setSelected]     = useState([]);
  const [showAdd, setShowAdd]       = useState(false);
  const [editBook, setEditBook]     = useState(null);
  const [form, setForm]             = useState(emptyForm);
  const [saving, setSaving]         = useState(false);
  const [pdfUploading, setPdfUploading]     = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  const [pdfProgress, setPdfProgress]       = useState(0);
  const [pdfProgressInfo, setPdfProgressInfo] = useState("");
  const [pdfSpeed, setPdfSpeed]             = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [uploadProvider, setUploadProvider] = useState("auto");
  const [cloudProviders, setCloudProviders] = useState({});

  const categories = (() => { try { return JSON.parse(getSetting("categories") || "[]"); } catch(e) { return []; } })().length > 0
    ? (() => { try { return JSON.parse(getSetting("categories")); } catch(e) { return DEFAULT_CATS; } })()
    : DEFAULT_CATS;

  const refreshCloudProviders = () => {
    getCloudStorageStatus(true).then((st) => {
      if (st?.providers) setCloudProviders(st.providers);
    }).catch(() => {});
  };

  useEffect(() => {
    loadBooks();
    refreshCloudProviders();
  }, []);

  const loadBooks = async () => {
    setLoading(true);
    const all = await appClient.entities.Book.list('-created_date', 1000);
    setBooks(all);
    setLoading(false);
  };

  const filtered = books.filter(b => {
    const matchSearch = !search || b.title?.includes(search) || b.author?.includes(search);
    const matchFilter = filter === "all" || (filter === "featured" && b.is_featured) || (filter === "pdf" && b.pdf_url) || (filter === "no_pdf" && !b.pdf_url);
    return matchSearch && matchFilter;
  });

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

  const openAdd = () => { setForm(emptyForm); setEditBook(null); refreshCloudProviders(); setShowAdd(true); };
  const openEdit = (book) => {
    setEditBook(book);
    refreshCloudProviders();
    const realToc = parseTocList(book.toc);
    setForm({ title:book.title||"", author:book.author||"", category:book.category||"القرآن وعلومه", description:book.description||"", cover_image:book.cover_image||"", pages_count:book.pages_count||"", language:book.language||"العربية", pdf_url:book.pdf_url||"", toc:realToc, is_featured:book.is_featured||false, rating:book.rating||0, status:book.status||"published" });
    setShowAdd(true);
  };

  const handleSave = async () => {
    const normalizedPdfUrl = /^https?:\/\//i.test(String(form.pdf_url || "").trim())
      ? normalizeCloudAssetUrl(form.pdf_url, "pdf")
      : String(form.pdf_url || "").trim();
    const normalizedCoverUrl = /^https?:\/\//i.test(String(form.cover_image || "").trim())
      ? normalizeCloudAssetUrl(form.cover_image, "image")
      : String(form.cover_image || "").trim();
    const cleanTitle = (form.title || titleFromPdfUrl(normalizedPdfUrl) || "").trim();
    if (!cleanTitle) {
      toast.error("يرجى إدخال عنوان الكتاب أو رفع ملف PDF");
      return;
    }
    if (pdfUploading || coverUploading) {
      toast.info("يرجى الانتظار لحظة حتى يكتمل تجهيز الملف...");
      return;
    }
    const cleanAuthor = (form.author || "").trim() || "دار التوحيد";
    setSaving(true);
    try {
      const cleanToc = parseTocList(form.toc);
      const data = {
        ...form,
        pdf_url: normalizedPdfUrl,
        cover_image: normalizedCoverUrl,
        title: cleanTitle,
        author: cleanAuthor,
        category: form.category || categories[0] || "القرآن وعلومه",
        toc: cleanToc,
        pages_count: form.pages_count ? Number(form.pages_count) : null,
        rating: Number(form.rating) || 0,
      };
      if (editBook) {
        const updated = await appClient.entities.Book.update(editBook.id, data);
        setBooks(prev => prev.map(b => b.id === editBook.id ? { ...b, ...updated } : b));
        toast.success("تم تحديث الكتاب بنجاح ✓");
      } else {
        const created = await appClient.entities.Book.create(data);
        setBooks(prev => [created, ...prev.filter(b => b.id !== created.id)]);
        toast.success("تمت إضافة الكتاب بنجاح ✓");
      }
      setShowAdd(false);
      await loadBooks();
    } catch (err) {
      toast.error("فشل الحفظ: " + (err?.message || "خطأ غير معروف"));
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
      await deleteCachedBook(book.id).catch(() => {});
      if (book.pdf_url) {
        await deleteCachedPdf(book.pdf_url).catch(() => {});
        await deleteFirestorePdfChunks(book.pdf_url).catch(() => {});
      }
      setBooks(prev => prev.filter(b => b.id !== book.id));
      toast.success("تم الحذف ✓");
    } catch (err) {
      toast.error("فشل الحذف: " + (err?.message || "خطأ غير معروف"));
    }
  };

  const handleBulkDelete = async () => {
    if (!confirmBulkDelete) {
      setConfirmBulkDelete(true);
      return;
    }
    setConfirmBulkDelete(false);
    const count = selected.length;
    const ids = [...selected];
    const selectedBooks = books.filter(b => ids.includes(b.id));
    const results = await Promise.allSettled(ids.map(id => appClient.entities.Book.delete(id)));
    const failed = results.filter(r => r.status === "rejected").length;
    const succeeded = count - failed;
    await Promise.all([
      ...ids.map(id => deleteCachedBook(id).catch(() => {})),
      ...selectedBooks.filter(b => b.pdf_url).map(b => deleteCachedPdf(b.pdf_url).catch(() => {})),
      ...selectedBooks.filter(b => b.pdf_url).map(b => deleteFirestorePdfChunks(b.pdf_url).catch(() => {})),
    ]);
    setSelected([]);
    await loadBooks();
    if (failed > 0) toast.error(`تم حذف ${succeeded}، فشل ${failed}`);
    else toast.success(`تم حذف ${count} كتاب ✓`);
  };

  const uploadFile = async (e, field, setUploading) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isPdf = field === "pdf_url";
    if (isPdf) {
      setPdfUploading(true);
      setPdfProgress(5);
      setPdfProgressInfo(`${(file.size / (1024 * 1024)).toFixed(1)} MB`);
    } else {
      setUploading(true);
    }

    try {
      const derivedTitle = isPdf
        ? file.name.replace(/\.pdf$/i, "").replace(/[-_+]+/g, " ").trim()
        : "";
      if (isPdf && derivedTitle) {
        setForm((p) => ({ ...p, title: p.title || derivedTitle }));
      }

      // Extract real TOC/outline in parallel with upload so large books never stall or lose their index
      const tocExtractionPromise = isPdf
        ? inspectPdfFileForBook(file).catch(() => ({ numPages: 0, outline: [] }))
        : null;

      // 1. Upload & cache the file immediately so form.pdf_url is set right away (<200ms)
      const uploadRes = await appClient.integrations.Core.UploadFile({
        file,
        forcePdf: isPdf,
        provider: isPdf ? uploadProvider : "auto",
        onProgress: isPdf
          ? ({ percent, speedText }) => {
              setPdfProgress(percent || 0);
              if (speedText) setPdfSpeed(speedText);
            }
          : undefined,
      });

      const file_url = uploadRes?.file_url || uploadRes?.url || "";
      if (!file_url) {
        throw new Error("تعذر إنشاء رابط الملف");
      }

      setForm((p) => ({
        ...p,
        [field]: file_url,
        ...(isPdf && derivedTitle && !p.title ? { title: derivedTitle } : {}),
      }));

      // If editing an existing book, auto-save the new file URL immediately so closing the dialog never loses the uploaded file
      if (editBook?.id) {
        appClient.entities.Book.update(editBook.id, {
          [field]: file_url,
          ...(isPdf && derivedTitle && !form.title ? { title: derivedTitle } : {}),
        }).then(() => loadBooks()).catch(() => {});
      }

      // Unlock the Save button immediately so the user can save without any delay
      if (isPdf) {
        setPdfUploading(false);
        setPdfProgress(0);
        setPdfProgressInfo("");
        setPdfSpeed("");
        if (uploadRes?.warning) {
          toast.warning(uploadRes.warning);
        } else if (uploadRes?.storage === "archive_org") {
          toast.success("تم رفع ملف PDF إلى Archive.org (تخزين دائم غير محدود) ✓");
        } else if (uploadRes?.storage === "appwrite") {
          toast.success("تم رفع ملف PDF إلى Appwrite Cloud بنجاح ✓");
        } else if (uploadRes?.storage === "mega") {
          toast.success("تم رفع ملف PDF إلى Mega.nz (20 جيجابايت) بنجاح ✓");
        } else if (uploadRes?.storage === "supabase_multipart") {
          toast.success(`تم تقسيم ورفع الكتاب الضخم (${uploadRes.partsCount || ""} أجزاء) إلى Supabase بنجاح ✓`);
        } else if (uploadRes?.storage === "supabase") {
          toast.success("تم رفع ملف PDF إلى Supabase Storage السحابي المجاني ✓");
        } else if (uploadRes?.storage === "github_releases") {
          toast.success("تم رفع ملف PDF إلى GitHub Releases السحابي ✓");
        } else if (uploadRes?.storage === "firebase_storage") {
          toast.success("تم رفع ملف PDF إلى Firebase Storage بنجاح ✓");
        } else {
          toast.success("تم رفع وحفظ ملف PDF بنجاح ✓");
        }

        // 2. Apply extracted real TOC (embedded outline, clickable links, or printed TOC pages) without clobbering existing TOC
        Promise.resolve(tocExtractionPromise)
          .then((extractedMeta) => {
            if (!extractedMeta) return;
            const foundOutline = Array.isArray(extractedMeta.outline) ? extractedMeta.outline : [];
            setForm((p) => ({
              ...p,
              toc: foundOutline.length > 0 ? foundOutline : p.toc || [],
              pages_count:
                p.pages_count || (extractedMeta.numPages > 0 ? String(extractedMeta.numPages) : ""),
            }));
            if (editBook?.id && (extractedMeta.numPages > 0 || foundOutline.length > 0)) {
              appClient.entities.Book.update(editBook.id, {
                ...(foundOutline.length > 0 ? { toc: foundOutline } : {}),
                ...(extractedMeta.numPages > 0 ? { pages_count: Number(extractedMeta.numPages) } : {}),
              }).then(() => loadBooks()).catch(() => {});
            }
            if (foundOutline.length > 0) {
              toast.success(`تم التعرف على الفهرس والعناوين (${foundOutline.length} عنوان) ✓`);
            }
          })
          .catch(() => {});
      } else {
        setUploading(false);
        toast.success("تم رفع وحفظ الغلاف ✓");
      }
    } catch (err) {
      toast.error("فشل الرفع: " + (err?.message || "خطأ غير معروف"), { duration: 9000 });
      if (isPdf) {
        setPdfUploading(false);
        setPdfProgress(0);
        setPdfProgressInfo("");
        setPdfSpeed("");
      } else {
        setUploading(false);
      }
    } finally {
      e.target.value = "";
    }
  };

  const handleAutoUploadFromUrl = async (rawInputUrl) => {
    const url = normalizeCloudAssetUrl(rawInputUrl, "pdf");
    if (!url || (!url.startsWith("http://") && !url.startsWith("https://"))) return;
    if (url.includes("base44") || url.startsWith("blob:") || url.startsWith("https://local.daraluloom.app/")) return;
    setPdfUploading(true);
    setPdfProgressInfo("جاري جلب وتخزين نسخة من الرابط...");
    try {
      let res = null;
      if (!shouldPreferPdfProxy(url)) {
        try {
          res = await fetch(url);
          const ct = (res.headers.get("content-type") || "").toLowerCase();
          if (!res.ok || ct.includes("text/html")) {
            res = null;
          }
        } catch {
          res = null;
        }
      }
      if (!res) {
        res = await fetch(apiUrl(`/api/proxy-pdf?url=${encodeURIComponent(url)}`));
      }
      if (res.headers.get("x-proxy-error-code") === "DRIVE_NOT_PUBLIC" || (res.status === 403 && /drive\.google\.com|googleusercontent\.com/i.test(url))) {
        toast.error("هذا الملف في Google Drive خاص (مقيّد). غيّر صلاحية المشاركة إلى «أي شخص لديه الرابط» ليتمكن القراء من فتحه.");
        setForm(p => ({
          ...p,
          pdf_url: url,
          title: p.title || titleFromPdfUrl(url),
        }));
        return;
      }
      if (!res.ok) throw new Error("Failed to fetch");
      const blob = await res.blob();
      const filename = url.split("/").pop().split("?")[0] || "book.pdf";
      const file = new File([blob], filename, { type: "application/pdf" });
      const extractedMeta = await inspectPdfFileForBook(file);

      const { file_url } = await appClient.integrations.Core.UploadFile({ file });
      if (String(file_url || "").startsWith("https://local.daraluloom.app/")) {
        // Keep the shareable HTTPS URL instead of replacing it with a device-only local URL
        setForm(p => ({
          ...p,
          pdf_url: url,
          title: p.title || titleFromPdfUrl(url),
          pages_count: p.pages_count || (extractedMeta.numPages > 0 ? String(extractedMeta.numPages) : ""),
          toc: Array.isArray(extractedMeta.outline) ? extractedMeta.outline : [],
        }));
        toast.success("تم تخزين نسخة أوفلاين واستخراج الفهرس الأصلي ✓");
      } else {
        setForm(p => ({
          ...p,
          pdf_url: file_url,
          title: p.title || titleFromPdfUrl(url),
          pages_count: p.pages_count || (extractedMeta.numPages > 0 ? String(extractedMeta.numPages) : ""),
          toc: Array.isArray(extractedMeta.outline) ? extractedMeta.outline : [],
        }));
        toast.success("تم جلب ورفع ملف PDF واستخراج الفهرس الأصلي ✓");
      }
    } catch (err) {
      toast.info("تم تحويل وحفظ الرابط المباشر (سيتم قراءة الفهرس الأصلي عند فتح الكتاب)");
      setForm(p => ({
        ...p,
        pdf_url: url,
        title: p.title || titleFromPdfUrl(url),
        toc: [],
      }));
    } finally {
      setPdfUploading(false);
      setPdfProgressInfo("");
    }
  };

  const toggleSelect = (id) => setSelected(prev => prev.includes(id) ? prev.filter(x=>x!==id) : [...prev, id]);

  return (
    <div className="space-y-5" dir="rtl">
      {/* Header */}
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <div className="flex items-center gap-3">
          <h2 className="font-black text-base">الكتب — <span className="text-primary">{books.length}</span></h2>
          <button onClick={loadBooks} className="p-1.5 rounded-lg hover:bg-muted transition-colors"><RefreshCw className="w-4 h-4 text-muted-foreground" /></button>
        </div>
        <div className="flex gap-2">
          {selected.length > 0 && (
            confirmBulkDelete ? (
              <div className="flex gap-1.5">
                <Button variant="destructive" size="sm" onClick={handleBulkDelete} className="rounded-xl gap-1">
                  <Trash2 className="w-3.5 h-3.5" /> تأكيد حذف ({selected.length})
                </Button>
                <Button variant="outline" size="sm" onClick={() => setConfirmBulkDelete(false)} className="rounded-xl">
                  إلغاء
                </Button>
              </div>
            ) : (
              <Button variant="destructive" size="sm" onClick={handleBulkDelete} className="rounded-xl gap-1.5">
                <Trash2 className="w-3.5 h-3.5" /> حذف ({selected.length})
              </Button>
            )
          )}
          <Button onClick={openAdd} className="rounded-xl gap-1.5" size="sm">
            <BookPlus className="w-3.5 h-3.5" /> إضافة كتاب
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex gap-2 flex-wrap">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="بحث..." className="pr-9 rounded-xl h-9" />
        </div>
        {["all","featured","pdf","no_pdf"].map(f => (
          <button key={f} onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border-2 whitespace-nowrap transition-all ${filter===f?"border-primary bg-primary/10 text-primary":"border-border text-muted-foreground hover:border-primary/30"}`}>
            {f==="all"?"الكل":f==="featured"?"⭐ مميز":f==="pdf"?"PDF ✓":"بدون PDF"}
          </button>
        ))}
      </div>

      {/* Book List */}
      <div className="bg-card border border-border rounded-2xl overflow-hidden">
        {loading
          ? <div className="flex justify-center py-12"><div className="w-7 h-7 border-4 border-primary/20 border-t-primary rounded-full animate-spin" /></div>
          : <div className="divide-y divide-border max-h-[60vh] overflow-y-auto">
              {filtered.map(book => (
                <div key={book.id} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/30 transition-colors">
                  <input type="checkbox" checked={selected.includes(book.id)} onChange={() => toggleSelect(book.id)} className="rounded shrink-0" />
                  <div className="w-9 h-11 rounded-lg bg-muted flex items-center justify-center overflow-hidden shrink-0 border border-border">
                    {book.cover_image ? <img src={book.cover_image} alt="" className="w-full h-full object-cover" /> : <BookOpen className="w-4 h-4 text-muted-foreground" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold truncate">{book.title}</p>
                    <p className="text-xs text-muted-foreground truncate">{book.author} · {book.category}</p>
                    <div className="flex gap-1.5 mt-0.5">
                      {book.pdf_url && <span className="text-[10px] text-green-600">✓ PDF</span>}
                      {book.is_featured && <span className="text-[10px] text-amber-600">⭐ مميز</span>}
                      {book.status === "draft" && <span className="text-[10px] text-amber-500">مسودة</span>}
                      {book.status === "hidden" && <span className="text-[10px] text-red-500">مخفي</span>}
                    </div>
                  </div>
                  <div className="flex gap-1 shrink-0 items-center">
                    <button onClick={() => openEdit(book)} className="p-1.5 rounded-lg hover:bg-primary/10 transition-colors"><Pencil className="w-3.5 h-3.5 text-primary" /></button>
                    {confirmDeleteId === book.id ? (
                      <>
                        <button onClick={() => handleDelete(book)} className="px-2 py-1 rounded-lg bg-destructive text-white text-[11px] font-bold">
                          تأكيد
                        </button>
                        <button onClick={() => setConfirmDeleteId(null)} className="px-2 py-1 rounded-lg border border-border text-[11px]">
                          إلغاء
                        </button>
                      </>
                    ) : (
                      <button onClick={() => handleDelete(book)} className="p-1.5 rounded-lg hover:bg-destructive/10 transition-colors"><Trash2 className="w-3.5 h-3.5 text-destructive" /></button>
                    )}
                  </div>
                </div>
              ))}
              {filtered.length === 0 && <p className="text-center text-sm text-muted-foreground py-10">لا توجد نتائج</p>}
            </div>
        }
      </div>

      {/* Add/Edit Dialog */}
      <Dialog open={showAdd} onOpenChange={setShowAdd}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" dir="rtl">
          <DialogHeader><DialogTitle>{editBook ? "تعديل الكتاب" : "إضافة كتاب جديد"}</DialogTitle></DialogHeader>
          <div className="space-y-4 mt-2">
            <div className="grid grid-cols-2 gap-3">
              <div><Label className="text-xs">العنوان *</Label><Input value={form.title} onChange={e=>setForm(p=>({...p,title:e.target.value}))} className="mt-1" /></div>
              <div><Label className="text-xs">المؤلف *</Label><Input value={form.author} onChange={e=>setForm(p=>({...p,author:e.target.value}))} className="mt-1" /></div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <Label className="text-xs">التصنيف</Label>
                <select value={form.category} onChange={e=>setForm(p=>({...p,category:e.target.value}))} className="mt-1 w-full h-9 rounded-md border border-input bg-background text-foreground px-3 text-sm">
                  {categories.map(c=><option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <Label className="text-xs">الحالة</Label>
                <select value={form.status} onChange={e=>setForm(p=>({...p,status:e.target.value}))} className="mt-1 w-full h-9 rounded-md border border-input bg-background text-foreground px-3 text-sm">
                  {STATUS_OPTIONS.map(s=><option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </div>
              <div><Label className="text-xs">الصفحات</Label><Input type="number" value={form.pages_count} onChange={e=>setForm(p=>({...p,pages_count:e.target.value}))} className="mt-1" /></div>
            </div>
            <div><Label className="text-xs">الوصف</Label><Textarea value={form.description} onChange={e=>setForm(p=>({...p,description:e.target.value}))} rows={3} className="mt-1" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">غلاف الكتاب</Label>
                <div className="flex items-center gap-3 mt-1">
                  <div className="w-12 h-16 rounded-lg bg-muted border border-border overflow-hidden flex items-center justify-center shrink-0">
                    {form.cover_image
                      ? <img src={form.cover_image} alt="غلاف" className="w-full h-full object-cover" />
                      : <BookOpen className="w-4 h-4 text-muted-foreground" />}
                  </div>
                  <label className="cursor-pointer flex-1">
                    <input type="file" accept="image/*" onChange={e=>uploadFile(e,"cover_image",setCoverUploading)} className="sr-only" />
                    <div className={`flex items-center justify-center gap-1 h-9 rounded-xl border-2 border-dashed transition-colors ${form.cover_image?"border-primary bg-primary/5":"border-border hover:border-primary/40"}`}>
                      {coverUploading ? <><div className="w-3 h-3 border-2 border-primary/20 border-t-primary rounded-full animate-spin" /><span className="text-xs text-primary">جاري الرفع...</span></> : form.cover_image ? <><Check className="w-3.5 h-3.5 text-primary"/><span className="text-xs text-primary">تم الرفع</span></> : <><Upload className="w-3.5 h-3.5 text-muted-foreground"/><span className="text-xs text-muted-foreground">رفع غلاف</span></>}
                    </div>
                  </label>
                </div>
              </div>
              <div>
                <Label className="text-xs">ملف PDF</Label>
                <label className="cursor-pointer block mt-1">
                  <input type="file" accept=".pdf,application/pdf" onChange={e=>uploadFile(e,"pdf_url",setPdfUploading)} className="sr-only" />
                  <div className={`flex items-center justify-center gap-1.5 h-9 px-2 rounded-xl border-2 border-dashed transition-colors overflow-hidden ${form.pdf_url?"border-primary bg-primary/5":"border-border hover:border-primary/40"}`}>
                    {pdfUploading
                      ? <><div className="w-3 h-3 shrink-0 border-2 border-primary/20 border-t-primary rounded-full animate-spin" /><span className="text-[11px] text-primary tabular-nums truncate">{pdfProgress}% · {pdfProgressInfo}{pdfSpeed ? ` · ${pdfSpeed}` : ""}</span></>
                      : form.pdf_url
                        ? <><Check className="w-3.5 h-3.5 shrink-0 text-primary"/><span className="text-xs text-primary">PDF ✓</span></>
                        : <><Upload className="w-3.5 h-3.5 shrink-0 text-muted-foreground"/><span className="text-xs text-muted-foreground">رفع PDF</span></>}
                  </div>
                  {pdfUploading && (
                    <div className="mt-1 h-1 rounded-full bg-muted overflow-hidden">
                      <div className="h-full bg-primary transition-all duration-300" style={{ width: `${pdfProgress}%` }} />
                    </div>
                  )}
                </label>
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-xs text-muted-foreground">مزود التخزين السحابي للرفع:</Label>
                <div className="flex items-center gap-1.5">
                  <select
                    value={uploadProvider}
                    onChange={(e) => setUploadProvider(e.target.value)}
                    disabled={pdfUploading}
                    className="h-7 rounded-lg border border-input bg-background text-foreground px-2 text-xs"
                  >
                    <option value="auto">تلقائي (الأفضل مجاناً ✓)</option>
                    <option value="archive_org">
                      Archive.org — غير محدود {cloudProviders.archiveOrg ? "✓" : "(غير مربوط)"}
                    </option>
                    <option value="github_releases">
                      GitHub Releases — حتى 1.9 جيجا {cloudProviders.githubReleases ? "✓" : "(غير مربوط)"}
                    </option>
                    <option value="appwrite">
                      Appwrite Cloud — 2 جيجابايت {cloudProviders.appwrite ? "✓" : "(غير مربوط)"}
                    </option>
                    <option value="mega">
                      Mega.nz — 20 جيجابايت {cloudProviders.mega ? "✓" : "(غير مربوط)"}
                    </option>
                    <option value="supabase">
                      Supabase Storage — 1 جيجابايت {cloudProviders.supabase ? "✓" : "(غير مربوط)"}
                    </option>
                  </select>
                  {!(cloudProviders.archiveOrg || cloudProviders.githubReleases || cloudProviders.appwrite || cloudProviders.mega || cloudProviders.supabase) && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowAdd(false);
                        window.dispatchEvent(new CustomEvent("dau_open_dev_tab", { detail: { tab: "storage" } }));
                      }}
                      className="h-7 px-2 rounded-lg border border-primary/40 bg-primary/10 text-primary text-[11px] font-bold hover:bg-primary/20 transition-colors shrink-0"
                    >
                      ربط الخوادم
                    </button>
                  )}
                </div>
              </div>
              <div className="flex gap-2 items-center">
                <Input
                  value={form.pdf_url}
                  onChange={e=>{
                    const val = e.target.value;
                    setForm(p=>({...p, pdf_url:val, title: p.title || titleFromPdfUrl(val)}));
                  }}
                  onBlur={e=>{
                    const raw = e.target.value.trim();
                    if (raw) {
                      const val = /^https?:\/\//i.test(raw) ? normalizeCloudAssetUrl(raw, "pdf") : raw;
                      if (val !== raw) {
                        toast.success("تم تحويل رابط السحابة إلى رابط تحميل مباشر تلقائياً ✓");
                      }
                      setForm(p=>({...p, pdf_url: val, title: p.title || titleFromPdfUrl(val)}));
                    }
                  }}
                  placeholder="رابط PDF أو رابط Drive / Archive.org / Mega.nz / Dropbox"
                  className="text-xs h-8 flex-1"
                  dir="ltr"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!form.pdf_url || pdfUploading || form.pdf_url.startsWith("blob:") || form.pdf_url.includes("base44") || form.pdf_url.startsWith("firestore://") || form.pdf_url.startsWith("https://firebasestorage.googleapis.com/") || form.pdf_url.startsWith("https://local.daraluloom.app/") || form.pdf_url.includes(".supabase.") || form.pdf_url.includes("github.com/") || form.pdf_url.includes("archive.org/") || form.pdf_url.includes(".appwrite.io") || form.pdf_url.includes("mega.nz/") || form.pdf_url.includes("mega.co.nz/")}
                  onClick={() => handleAutoUploadFromUrl(form.pdf_url)}
                  className="text-xs h-8 shrink-0 gap-1 rounded-lg"
                >
                  <Upload className="w-3.5 h-3.5" /> حفظ نسخة أوفلاين
                </Button>
              </div>
              {String(form.pdf_url || "").startsWith("https://firebasestorage.googleapis.com/") && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                  ✓ الملف محفوظ في Firebase Storage — Firestore يحفظ بيانات الكتاب ورابط الملف فقط.
                </p>
              )}
              {(String(form.pdf_url || "").includes(".darmanifest.json")) && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                  ✓ الكتاب الضخم (&gt; 50 ميجا) محفوظ بتقسيم سحابي تلقائي ومفعّل للقراءة الفورية المتدرجة في كل الأجهزة ✓
                </p>
              )}
              {(!String(form.pdf_url || "").includes(".darmanifest.json") &&
                (String(form.pdf_url || "").includes(".supabase.co/storage/") ||
                String(form.pdf_url || "").includes(".supabase.in/storage/") ||
                String(form.pdf_url || "").includes("github.com/") ||
                String(form.pdf_url || "").includes("objects.githubusercontent.com") ||
                String(form.pdf_url || "").includes("archive.org/download/") ||
                String(form.pdf_url || "").includes(".appwrite.io/") ||
                String(form.pdf_url || "").includes("mega.nz/") ||
                String(form.pdf_url || "").includes("mega.co.nz/"))) && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                  ✓ الكتاب محفوظ في التخزين السحابي المجاني الدائم ويعمل في كل الأجهزة ✓
                </p>
              )}
              {String(form.pdf_url || "").startsWith("firestore://book_files/") && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                  ✓ الملف محفوظ عبر التخزين المجاني في Firestore (حتى 15 ميجا دائماً في السحابة، ويدعم الكتب الأكبر عبر Archive.org / GitHub / Appwrite / Mega).
                </p>
              )}
              {String(form.pdf_url || "").startsWith("https://local.daraluloom.app/") && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                  تنبيه: هذا الملف محفوظ محلياً على هذا الجهاز فقط — لمشاركته في جميع الأجهزة والإصدارات ارفع ملف PDF مجدداً أو استخدم رابط PDF مباشر (Google Drive / Archive.org / Dropbox).
                </p>
              )}
              {form.pdf_url && (
                <div className="px-3 py-2 rounded-xl bg-muted/60 border border-border text-[11px] flex items-center justify-between">
                  <span className="font-semibold text-foreground">فهرس الكتاب الأصلي:</span>
                  {Array.isArray(form.toc) && form.toc.length > 0 ? (
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                      ✓ تم استخراج الفهرس الأصلي ({form.toc.length} أبواب/فصول)
                    </span>
                  ) : (
                    <span className="text-muted-foreground">
                      لا يوجد فهرس مدمج في الملف (فارغ)
                    </span>
                  )}
                </div>
              )}
            </div>
            <div className="flex items-center justify-between p-3 bg-muted/50 rounded-xl">
              <Label className="text-sm cursor-pointer">كتاب مميز ⭐</Label>
              <Switch checked={form.is_featured} onCheckedChange={v=>setForm(p=>({...p,is_featured:v}))} />
            </div>
            <Button onClick={handleSave} disabled={saving || pdfUploading || coverUploading} className="w-full rounded-xl h-11 font-bold gap-2">
              {saving ? <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"/>جاري الحفظ...</> : pdfUploading ? <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"/>جاري تجهيز ملف PDF ({pdfProgress}%)...</> : editBook ? "حفظ التعديلات" : "إضافة الكتاب"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}