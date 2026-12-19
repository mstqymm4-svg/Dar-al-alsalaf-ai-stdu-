import { useState, useEffect, useCallback } from "react";
import { Shield, KeyRound, Check, Eye, EyeOff, Lock, RefreshCw, AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

import { apiUrl, getAuthHeaders } from "@/lib/apiBase";

const HEALTH_ITEMS = [
  { key: "devPasswordConfigured", label: "كلمة مرور لوحة المطورين" },
  { key: "smtpConfigured", label: "خدمة إرسال رمز التحقق (SMTP)" },
  { key: "firebaseConfigured", label: "إعداد اتصال Firebase" },
  { key: "storageWritable", label: "قابلية الكتابة لمخزن ملفات PDF" },
  { key: "catalogLoaded", label: "جاهزية الكتالوج" },
  { key: "auditLogReady", label: "سجل التدقيق الأمني" },
];

export default function DevSecurity() {
  const [currentPwd, setCurrentPwd] = useState("");
  const [newPwd, setNewPwd]         = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew]         = useState(false);
  const [saved, setSaved]             = useState(false);
  const [saving, setSaving]           = useState(false);
  const [health, setHealth]           = useState(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState("");

  const fetchHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealthError("");
    try {
      const res = await fetch(apiUrl("/api/health"), { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setHealth(data);
    } catch {
      setHealthError("تعذر جلب حالة الخدمات من الخادم");
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchHealth();
  }, [fetchHealth]);

  const handleChange = async () => {
    if (!currentPwd.trim())           { toast.error("يرجى إدخال كلمة المرور الحالية"); return; }
    if (newPwd.length < 8)            { toast.error("كلمة المرور قصيرة (8 أحرف على الأقل)"); return; }
    if (newPwd !== confirmPwd)        { toast.error("كلمتا المرور غير متطابقتين"); return; }
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch(apiUrl("/api/dev/change-password"), {
        method: "POST",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ currentPassword: currentPwd, newPassword: newPwd }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        toast.error(data?.error || "تعذر تغيير كلمة المرور");
        return;
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      toast.success("تم تغيير كلمة المرور على الخادم بنجاح ✓");
      setCurrentPwd(""); setNewPwd(""); setConfirmPwd("");
      fetchHealth();
    } catch {
      toast.error("تعذر الاتصال بالخادم لتحديث كلمة المرور");
    } finally {
      setSaving(false);
    }
  };

  const services = health?.services || {};
  const allReady = HEALTH_ITEMS.every((item) => services[item.key] === true);

  return (
    <div className="space-y-5" dir="rtl">
      {/* Live Status */}
      <div className={`border rounded-2xl p-4 space-y-3 ${
        healthError
          ? "bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800"
          : allReady
          ? "bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800"
          : "bg-card border-border"
      }`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              allReady ? "bg-green-100 dark:bg-green-900/30" : "bg-primary/10"
            }`}>
              <Shield className={`w-5 h-5 ${allReady ? "text-green-600" : "text-primary"}`} />
            </div>
            <div>
              <p className="font-bold text-sm text-foreground">
                {healthLoading ? "جاري فحص حالة الأمان..." : allReady ? "الخدمات الأمنية الأساسية جاهزة" : "توجد خدمات تحتاج مراجعة"}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {healthError || "فحص حي من الخادم دون عرض أي مفاتيح سرية"}
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={fetchHealth} disabled={healthLoading} className="rounded-xl gap-1.5 shrink-0">
            <RefreshCw className={`w-3.5 h-3.5 ${healthLoading ? "animate-spin" : ""}`} />
            تحديث
          </Button>
        </div>

        {health && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            {HEALTH_ITEMS.map(({ key, label }) => {
              const ok = Boolean(services[key]);
              return (
                <div key={key} className="flex items-center justify-between rounded-xl bg-background/80 border border-border px-3 py-2 text-xs">
                  <span className="font-medium text-foreground">{label}</span>
                  {ok ? (
                    <span className="inline-flex items-center gap-1 text-green-600 dark:text-green-400 font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" /> جاهز
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-bold">
                      <XCircle className="w-3.5 h-3.5" /> غير مهيأ
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {health?.storageMode === "local_disk_single_instance" && (
          <p className="text-[11px] text-amber-700 dark:text-amber-300 flex items-start gap-1.5 pt-1">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            ملاحظة: التخزين المحلي الحالي مناسب لنسخة خادم واحدة؛ يُوصى بالترحيل إلى Cloud Storage وSecret Manager قبل التوسع لتعدد النسخ.
          </p>
        )}
      </div>

      {/* Change Password */}
      <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
        <h3 className="font-bold text-sm flex items-center gap-2"><KeyRound className="w-4 h-4 text-primary" /> تغيير كلمة مرور اللوحة</h3>
        
        <div>
          <Label className="text-xs">كلمة المرور الحالية</Label>
          <div className="relative mt-1.5">
            <Input type={showCurrent?"text":"password"} value={currentPwd} onChange={e=>setCurrentPwd(e.target.value)} className="pl-10" />
            <button onClick={()=>setShowCurrent(!showCurrent)} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
              {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div>
          <Label className="text-xs">كلمة المرور الجديدة</Label>
          <div className="relative mt-1.5">
            <Input type={showNew?"text":"password"} value={newPwd} onChange={e=>setNewPwd(e.target.value)} className="pl-10" />
            <button onClick={()=>setShowNew(!showNew)} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
              {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {newPwd.length > 0 && (
            <div className="mt-1.5 h-1.5 rounded-full bg-muted overflow-hidden">
              <div className={`h-full rounded-full transition-all ${newPwd.length < 6 ? "w-1/3 bg-red-500" : newPwd.length < 10 ? "w-2/3 bg-amber-500" : "w-full bg-green-500"}`} />
            </div>
          )}
        </div>

        <div>
          <Label className="text-xs">تأكيد كلمة المرور الجديدة</Label>
          <Input type="password" value={confirmPwd} onChange={e=>setConfirmPwd(e.target.value)} className="mt-1.5" />
          {confirmPwd && newPwd !== confirmPwd && <p className="text-xs text-destructive mt-1">كلمتا المرور غير متطابقتين</p>}
        </div>

        <Button onClick={handleChange} className={`w-full rounded-xl h-11 font-bold gap-2 transition-all ${saved?"bg-green-600 hover:bg-green-700":""}`}>
          {saved ? <><Check className="w-4 h-4" />تم التغيير!</> : <><KeyRound className="w-4 h-4" />تغيير كلمة المرور</>}
        </Button>
      </div>

      {/* Tips */}
      <div className="bg-card border border-border rounded-2xl p-4 space-y-2">
        <h3 className="font-bold text-sm flex items-center gap-2"><Lock className="w-4 h-4 text-primary" /> نصائح الأمان</h3>
        {[
          "استخدم كلمة مرور قوية تحتوي على أرقام وحروف",
          "لا تشارك كلمة المرور مع أحد",
          "غيّر كلمة المرور بانتظام",
          "اقفل اللوحة عند الانتهاء من العمل",
        ].map((tip, i) => (
          <p key={i} className="text-xs text-muted-foreground flex items-start gap-2">
            <span className="text-primary mt-0.5">•</span> {tip}
          </p>
        ))}
      </div>
    </div>
  );
}