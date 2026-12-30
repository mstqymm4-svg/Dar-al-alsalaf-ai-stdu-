import { useState, useEffect } from "react";
import { appClient, getCloudStorageStatus, ensureAdminServerSession, getAdminUploadHeaders } from "@/api/appClient";
import { HardDrive, BookOpen, Image, FileText, RefreshCw, Trash2, Database, ShieldCheck, Loader2, Cloud, CheckCircle2, AlertCircle, Settings2, PlugZap, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { getStorageEstimate, clearAllCache, formatBytes } from "@/lib/offlineDB";
import { apiUrl, IS_NATIVE_APP } from "@/lib/apiBase";

const PROVIDER_DEFS = [
  {
    key: "archiveOrg",
    apiId: "archive_org",
    title: "Archive.org (IAS3)",
    meta: "غير محدود · بدون بطاقة · كتب وفيديوهات دائمة",
    activeText: "مفعّل · حتى 1.9 جيجا/ملف",
    fields: [
      { name: "accessKey", label: "S3 Access Key", placeholder: "من archive.org/account/s3.php", secret: true },
      { name: "secretKey", label: "S3 Secret Key", placeholder: "من archive.org/account/s3.php", secret: true },
      { name: "itemPrefix", label: "معرّف المجموعة (اختياري)", placeholder: "مثال: dar-al-tawhid-books" },
    ],
  },
  {
    key: "githubReleases",
    apiId: "github_releases",
    title: "GitHub Releases",
    meta: "حتى 1.9 جيجا/ملف · بدون بطاقة · بث مباشر",
    activeText: "مفعّل · جاهز للبث",
    fields: [
      { name: "repo", label: "المستودع (owner/repo)", placeholder: "مثال: username/library-media" },
      { name: "token", label: "GitHub Personal Access Token", placeholder: "ghp_... أو github_pat_...", secret: true },
      { name: "tag", label: "Tag الإصدار (اختياري)", placeholder: "media-assets" },
    ],
  },
  {
    key: "appwrite",
    apiId: "appwrite",
    title: "Appwrite Cloud",
    meta: "2 جيجابايت مجاني · 5 جيجا باندويث/شهر · بدون بطاقة",
    activeText: "مفعّل · تقسيم تلقائي 5 ميجا",
    fields: [
      { name: "endpoint", label: "Endpoint", placeholder: "https://cloud.appwrite.io/v1" },
      { name: "projectId", label: "Project ID", placeholder: "معرّف المشروع" },
      { name: "bucketId", label: "Bucket ID", placeholder: "معرّف حاوية الملفات" },
      { name: "apiKey", label: "API Key (بصلاحية files.write/read)", placeholder: "standard_...", secret: true },
    ],
  },
  {
    key: "mega",
    apiId: "mega",
    title: "Mega.nz",
    meta: "20 جيجابايت مجاني · كاش الخادم لتفادي حد التحميل",
    activeText: "مفعّل · قراءة عبر كاش الخادم",
    fields: [
      { name: "email", label: "البريد الإلكتروني لحساب Mega", placeholder: "example@email.com" },
      { name: "password", label: "كلمة مرور Mega", placeholder: "••••••••", secret: true },
    ],
  },
  {
    key: "supabase",
    apiId: "supabase",
    title: "Supabase Storage",
    meta: "1 جيجابايت مجاني · تقسيم تلقائي حتى 500 ميجا",
    activeText: "مفعّل · تقسيم تلقائي",
    fields: [
      { name: "url", label: "Project URL", placeholder: "https://xxxx.supabase.co" },
      { name: "serviceKey", label: "Service Role Key", placeholder: "eyJ...", secret: true },
      { name: "bucket", label: "اسم الـ Bucket (اختياري)", placeholder: "dar-al-tawhid-media" },
    ],
  },
];

export default function DevStorage() {
  const [books, setBooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [estimate, setEstimate] = useState(null);
  const [estLoading, setEstLoading] = useState(false);
  const [persisted, setPersisted] = useState(null);
  const [clearing, setClearing] = useState(false);
  const [cloudStatus, setCloudStatus] = useState(null);
  const [cloudConfig, setCloudConfig] = useState(null);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [openProvider, setOpenProvider] = useState("");
  const [formValues, setFormValues] = useState({});
  const [savingProvider, setSavingProvider] = useState("");
  const [testingProvider, setTestingProvider] = useState("");

  useEffect(() => { loadData(); loadEstimate(); checkPersist(); loadCloudStatus(); }, []);

  const fetchWithAdminRetry = async (path, opts = {}) => {
    await ensureAdminServerSession(false);
    let res = await fetch(apiUrl(path), {
      ...opts,
      headers: await getAdminUploadHeaders(opts.headers || {}),
    });
    if (res.status === 401) {
      await ensureAdminServerSession(true);
      res = await fetch(apiUrl(path), {
        ...opts,
        headers: await getAdminUploadHeaders(opts.headers || {}),
      });
    }
    return res;
  };

  const loadCloudStatus = async () => {
    setCloudLoading(true);
    try {
      const [statusData, cfgRes] = await Promise.all([
        getCloudStorageStatus(true),
        fetchWithAdminRetry("/api/storage/config", { cache: "no-store" }).catch(() => null),
      ]);
      if (statusData) setCloudStatus(statusData);
      if (cfgRes && cfgRes.ok) {
        const cfgJson = await cfgRes.json().catch(() => null);
        if (cfgJson?.ok && cfgJson?.config) {
          setCloudConfig(cfgJson.config);
          setFormValues((prev) => ({
            archiveOrg: { itemPrefix: cfgJson.config.archiveOrg?.itemPrefix || "", ...(prev.archiveOrg || {}) },
            githubReleases: { repo: cfgJson.config.githubReleases?.repo || "", tag: cfgJson.config.githubReleases?.tag || "media-assets", ...(prev.githubReleases || {}) },
            appwrite: {
              endpoint: cfgJson.config.appwrite?.endpoint || "https://cloud.appwrite.io/v1",
              projectId: cfgJson.config.appwrite?.projectId || "",
              bucketId: cfgJson.config.appwrite?.bucketId || "",
              ...(prev.appwrite || {}),
            },
            mega: { email: cfgJson.config.mega?.email || "", ...(prev.mega || {}) },
            supabase: { url: cfgJson.config.supabase?.url || "", bucket: cfgJson.config.supabase?.bucket || "dar-al-tawhid-media", ...(prev.supabase || {}) },
          }));
        }
      }
    } catch {}
    setCloudLoading(false);
  };

  const updateProviderField = (provKey, fieldName, val) => {
    setFormValues((prev) => ({
      ...prev,
      [provKey]: { ...(prev[provKey] || {}), [fieldName]: val },
    }));
  };

  const handleSaveAndTestProvider = async (prov) => {
    setSavingProvider(prov.apiId);
    try {
      const fields = formValues[prov.key] || {};
      const res = await fetchWithAdminRetry("/api/storage/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: prov.apiId, fields }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "تعذر حفظ بيانات المزود");
      }
      await loadCloudStatus();
      setTestingProvider(prov.apiId);
      const testRes = await fetchWithAdminRetry("/api/storage/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: prov.apiId }),
      });
      const testData = await testRes.json().catch(() => ({}));
      if (!testRes.ok || !testData?.ok) {
        toast.warning(`تم حفظ البيانات، لكن الاختبار أرجع: ${testData?.error || "تحقق من المفاتيح"}`);
      } else {
        toast.success(testData.message || `تم ربط ${prov.title} بنجاح ✓`);
        setOpenProvider("");
      }
    } catch (err) {
      toast.error(err?.message || "تعذر حفظ بيانات المزود");
    } finally {
      setSavingProvider("");
      setTestingProvider("");
    }
  };

  const handleTestOnly = async (prov) => {
    setTestingProvider(prov.apiId);
    try {
      const testRes = await fetchWithAdminRetry("/api/storage/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: prov.apiId }),
      });
      const testData = await testRes.json().catch(() => ({}));
      if (!testRes.ok || !testData?.ok) {
        toast.error(testData?.error || "فشل الاتصال بالمزود");
      } else {
        toast.success(testData.message || "الاتصال يعمل ✓");
      }
    } catch (err) {
      toast.error(err?.message || "فشل اختبار الاتصال");
    } finally {
      setTestingProvider("");
    }
  };

  const handleUnlinkProvider = async (prov) => {
    setSavingProvider(prov.apiId);
    try {
      const res = await fetchWithAdminRetry("/api/storage/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: prov.apiId, clear: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) throw new Error(data?.error || "تعذر فصل المزود");
      setFormValues((prev) => ({ ...prev, [prov.key]: {} }));
      await loadCloudStatus();
      toast.success(`تم مسح مفاتيح ${prov.title}`);
    } catch (err) {
      toast.error(err?.message || "تعذر فصل المزود");
    } finally {
      setSavingProvider("");
    }
  };

  const loadData = async () => {
    setLoading(true);
    const all = await appClient.entities.Book.list('-created_date', 1000);
    setBooks(all);
    setLoading(false);
  };

  const loadEstimate = async () => {
    setEstLoading(true);
    try { setEstimate(await getStorageEstimate()); } catch {}
    setEstLoading(false);
  };

  const isInIframe = () => {
    try {
      return typeof window !== "undefined" && window.self !== window.top;
    } catch {
      return true;
    }
  };

  const checkPersist = async () => {
    if (IS_NATIVE_APP) {
      setPersisted(true);
      return;
    }
    try {
      if (navigator.storage?.persisted) {
        setPersisted(await navigator.storage.persisted());
      }
    } catch {}
  };

  const requestPersist = async () => {
    if (IS_NATIVE_APP) {
      setPersisted(true);
      toast.success("التخزين الدائم مفعّل تلقائياً داخل التطبيق ✓");
      return;
    }
    try {
      if (typeof navigator === "undefined" || !navigator.storage?.persist) {
        toast.info("المتصفح يحفظ الكتب محلياً في IndexedDB دون دعم واجهة التثبيت الدائم.");
        return;
      }
      let ok = await navigator.storage.persisted?.();
      if (!ok) {
        ok = await navigator.storage.persist();
      }
      if (!ok && !isInIframe() && typeof Notification !== "undefined" && Notification.permission === "default") {
        const perm = await Notification.requestPermission().catch(() => "denied");
        if (perm === "granted") {
          ok = await navigator.storage.persist();
        }
      }
      setPersisted(Boolean(ok));
      if (ok) {
        toast.success("تم تفعيل التخزين الدائم ✓");
      } else if (isInIframe()) {
        toast.info("المتصفح يمنع تفعيل التخزين الدائم داخل نافذة المعاينة؛ افتح التطبيق في تبويب مستقل أو ثبّته كتطبيق PWA.");
      } else {
        toast.info("لتفعيل التخزين الدائم في المتصفح ثبّت التطبيق من قائمة المتصفح (إضافة للشاشة الرئيسية)؛ الكتب محفوظة حالياً بأمان.");
      }
    } catch {
      toast.info("تعذّر طلب التخزين الدائم من المتصفح، والكتب محفوظة محلياً في IndexedDB.");
    }
  };

  const handleClear = async () => {
    setClearing(true);
    try {
      await clearAllCache();
      await loadEstimate();
      toast.success("تم مسح التخزين المؤقت");
    } catch { toast.error("تعذّر المسح"); }
    setClearing(false);
  };

  const withPdf = books.filter(b => b.pdf_url);
  const withCover = books.filter(b => b.cover_image);
  const withBoth = books.filter(b => b.pdf_url && b.cover_image);
  const incomplete = books.filter(b => !b.pdf_url);

  const quota = estimate?.quota || 0;
  const usage = estimate?.usage || 0;
  const usagePct = quota > 0 ? Math.min(100, (usage / quota) * 100) : 0;
  const cachedSize = estimate?.totalSize || 0;

  const StatBar = ({ label, count, total, color }) => (
    <div className="space-y-1.5">
      <div className="flex justify-between text-xs">
        <span className="font-medium text-muted-foreground">{label}</span>
        <span className="font-mono font-bold">{count}/{total}</span>
      </div>
      <div className="h-2.5 rounded-full bg-muted overflow-hidden">
        <div className={`h-full rounded-full ${color} transition-all duration-700`}
          style={{ width: total > 0 ? `${Math.round((count / total) * 100)}%` : "0%" }} />
      </div>
      <p className="text-[10px] text-muted-foreground text-left">{total > 0 ? `${Math.round((count / total) * 100)}%` : "0%"}</p>
    </div>
  );

  return (
    <div className="space-y-5" dir="rtl">
      {/* Free Cloud Storage Pool & Large Files Architecture */}
      <div className="bg-card border border-border rounded-2xl p-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm flex items-center gap-2">
            <Cloud className="w-4 h-4 text-primary" /> حوض التخزين السحابي المجاني والملفات الكبيرة
          </h3>
          <button onClick={loadCloudStatus} className="p-1.5 rounded-lg hover:bg-muted transition-colors" title="تحديث الحالة">
            <RefreshCw className={`w-3.5 h-3.5 text-muted-foreground ${cloudLoading ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="space-y-2 text-xs tabular-nums">
          {PROVIDER_DEFS.map((prov) => {
            const enabled = Boolean(cloudStatus?.providers?.[prov.key]);
            const isOpen = openProvider === prov.apiId;
            const isBusy = savingProvider === prov.apiId || testingProvider === prov.apiId;
            const cfgItem = cloudConfig?.[prov.key] || {};
            const baseActiveText =
              prov.key === "supabase"
                ? `مفعّل · حتى ${Math.round((cloudStatus?.limits?.supabaseMultipartMaxBytes || 524288000) / (1024 * 1024))} ميجا`
                : prov.activeText;
            const activeText = cfgItem.viaRenderBridge ? `${baseActiveText} (Render)` : baseActiveText;
            return (
              <div key={prov.key} className="rounded-xl bg-muted/40 border border-border overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    {enabled ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground">{prov.title}</div>
                      <div className="text-[11px] text-muted-foreground">{prov.meta}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className={`text-[11px] font-bold ${enabled ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`}>
                      {enabled ? activeText : "غير مربوط"}
                    </span>
                    {enabled && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isBusy}
                        onClick={() => handleTestOnly(prov)}
                        className="h-7 px-2 text-[11px] gap-1 rounded-lg"
                      >
                        <PlugZap className="w-3 h-3" /> فحص
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant={enabled ? "outline" : "default"}
                      onClick={() => setOpenProvider(isOpen ? "" : prov.apiId)}
                      className="h-7 px-2.5 text-[11px] gap-1 rounded-lg"
                    >
                      <Settings2 className="w-3 h-3" /> {isOpen ? "إغلاق" : enabled ? "تعديل" : "ربط"}
                    </Button>
                  </div>
                </div>

                {isOpen && (
                  <div className="p-3 pt-2 border-t border-border bg-background/60 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {prov.fields.map((f) => (
                        <div key={f.name} className="space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground block">{f.label}</label>
                          <Input
                            type={f.secret ? "password" : "text"}
                            dir="ltr"
                            value={formValues[prov.key]?.[f.name] ?? ""}
                            onChange={(e) => updateProviderField(prov.key, f.name, e.target.value)}
                            placeholder={f.secret && (cfgItem.hasKeys || cfgItem.hasToken || cfgItem.hasKey || cfgItem.hasPassword) ? "محفوظ (اتركه فارغاً للإبقاء أو اكتب الجديد)" : f.placeholder}
                            className="h-8 text-xs"
                          />
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleSaveAndTestProvider(prov)}
                        className="h-8 text-xs font-bold gap-1.5 rounded-lg"
                      >
                        {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        حفظ واختبار الاتصال
                      </Button>
                      {enabled && !cfgItem.fromEnv && !cfgItem.viaRenderBridge && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => handleUnlinkProvider(prov)}
                          className="h-8 text-xs gap-1 rounded-lg text-destructive hover:text-destructive"
                        >
                          <Unlink className="w-3.5 h-3.5" /> فصل
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          <div className="flex items-center justify-between p-2.5 rounded-xl bg-muted/40 border border-border">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              <span className="font-semibold">كتب PDF داخل Firestore المجاني + الخادم المحلي</span>
            </div>
            <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">مفعّل · حتى 150 ميجا</span>
          </div>

          <div className="flex items-center justify-between p-2.5 rounded-xl bg-muted/40 border border-border">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              <span className="font-semibold">محوّل روابط Google Drive / Dropbox / Archive / Mega</span>
            </div>
            <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">يعمل تلقائياً</span>
          </div>
        </div>
      </div>

      {/* Device storage management (offline) */}
      <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm flex items-center gap-2"><Database className="w-4 h-4 text-primary" /> تخزين الجهاز (Offline)</h3>
          <button onClick={loadEstimate} className="p-1.5 rounded-lg hover:bg-muted transition-colors"><RefreshCw className="w-3.5 h-3.5 text-muted-foreground" /></button>
        </div>
        {estLoading ? (
          <div className="flex justify-center py-6"><div className="w-6 h-6 border-4 border-primary/20 border-t-primary rounded-full animate-spin" /></div>
        ) : (
          <>
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-muted-foreground">المستخدم من حصة المتصفح</span>
                <span className="font-mono font-bold">{formatBytes(usage)} / {formatBytes(quota)}</span>
              </div>
              <div className="h-2.5 rounded-full bg-muted overflow-hidden">
                <div className="h-full bg-primary transition-all duration-700" style={{ width: `${usagePct}%` }} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-muted/50 p-2">
                <p className="text-lg font-black">{estimate?.pdfsCount ?? 0}</p>
                <p className="text-[10px] text-muted-foreground">PDF محفوظ</p>
              </div>
              <div className="rounded-xl bg-muted/50 p-2">
                <p className="text-lg font-black">{estimate?.imagesCount ?? 0}</p>
                <p className="text-[10px] text-muted-foreground">صورة محفوظة</p>
              </div>
              <div className="rounded-xl bg-muted/50 p-2">
                <p className="text-lg font-black">{formatBytes(cachedSize)}</p>
                <p className="text-[10px] text-muted-foreground">حجم الكاش</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={persisted ? "secondary" : "default"} onClick={requestPersist} className="gap-2 rounded-xl">
                <ShieldCheck className="w-4 h-4" /> {persisted ? "تخزين دائم ✓" : "تفعيل التخزين الدائم"}
              </Button>
              <Button size="sm" variant="outline" onClick={handleClear} disabled={clearing} className="gap-2 rounded-xl">
                {clearing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} مسح التخزين المؤقت
              </Button>
            </div>
            <p className="text-[10px] text-muted-foreground leading-relaxed">تفعيل التخزين الدائم يمنع المتصفح من حذف كتبك وصورك المحفوظة تلقائياً ويمنح حصة أكبر — يمنع تجمّد التطبيق عند امتلاء الذاكرة.</p>
          </>
        )}
      </div>

      {/* Books overview */}
      <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm flex items-center gap-2"><HardDrive className="w-4 h-4 text-primary" /> نظرة عامة على الكتب</h3>
          <button onClick={loadData} className="p-1.5 rounded-lg hover:bg-muted transition-colors"><RefreshCw className="w-3.5 h-3.5 text-muted-foreground" /></button>
        </div>
        {loading
          ? <div className="flex justify-center py-8"><div className="w-6 h-6 border-4 border-primary/20 border-t-primary rounded-full animate-spin" /></div>
          : (
            <div className="space-y-4">
              <StatBar label="كتب بملف PDF" count={withPdf.length} total={books.length} color="bg-green-500" />
              <StatBar label="كتب بصورة غلاف" count={withCover.length} total={books.length} color="bg-blue-500" />
              <StatBar label="كتب مكتملة" count={withBoth.length} total={books.length} color="bg-primary" />
            </div>
          )
        }
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-card border border-border rounded-2xl p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-green-100 dark:bg-green-900/20 flex items-center justify-center">
            <FileText className="w-5 h-5 text-green-600" />
          </div>
          <div>
            <p className="text-xl font-black">{loading ? "..." : withPdf.length}</p>
            <p className="text-xs text-muted-foreground">ملف PDF</p>
          </div>
        </div>
        <div className="bg-card border border-border rounded-2xl p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/20 flex items-center justify-center">
            <Image className="w-5 h-5 text-blue-600" />
          </div>
          <div>
            <p className="text-xl font-black">{loading ? "..." : withCover.length}</p>
            <p className="text-xs text-muted-foreground">صورة غلاف</p>
          </div>
        </div>
      </div>

      {/* Incomplete Books */}
      {!loading && incomplete.length > 0 && (
        <div className="bg-card border border-border rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-border flex items-center justify-between">
            <h3 className="font-bold text-sm text-amber-600">⚠ كتب بدون PDF ({incomplete.length})</h3>
          </div>
          <div className="divide-y divide-border max-h-64 overflow-y-auto">
            {incomplete.map(book => (
              <div key={book.id} className="flex items-center gap-3 px-4 py-2.5">
                <div className="w-8 h-10 rounded-lg bg-muted flex items-center justify-center overflow-hidden shrink-0">
                  {book.cover_image ? <img src={book.cover_image} alt="" className="w-full h-full object-cover" /> : <BookOpen className="w-3.5 h-3.5 text-muted-foreground" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold truncate">{book.title}</p>
                  <p className="text-xs text-muted-foreground truncate">{book.author}</p>
                </div>
                <span className="text-[10px] text-amber-600 bg-amber-50 dark:bg-amber-900/20 px-2 py-0.5 rounded-full shrink-0">بدون PDF</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}