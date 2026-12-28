import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { toast } from "sonner";
import { competitionsApi } from "@/lib/competitionsApi";

const TOGGLES = [
  ["systemEnabled", "تفعيل نظام المسابقات"],
  ["remoteEnabled", "إتاحة المسابقات عن بُعد"],
  ["inPersonEnabled", "إتاحة المسابقات الحضورية"],
  ["defaultRequiresApproval", "اشتراط موافقة الإدارة افتراضياً على التسجيل"],
  ["allowSelfCancellation", "السماح للمشارك بإلغاء تسجيله ذاتياً"],
  ["showRemainingSeatsPublicly", "عرض عدد المقاعد المتاحة للعامة"],
  ["autoIssueQrOnApproval", "إصدار تذكرة QR تلقائياً عند قبول الحضوري"],
  ["notifyOnNewCompetition", "إشعار عند نشر مسابقة جديدة"],
  ["notifyOnRegistrationConfirmed", "إشعار عند تأكيد التسجيل"],
  ["notifyOnCancellationOrReschedule", "إشعار عند الإلغاء أو تعديل الموعد"],
  ["defaultGlobeAutoRotate", "تدوير الكرة الأرضية تلقائياً في الصفحة الحضورية"],
];

export default function AdminSettingsSection({ canManage = false }) {
  const [settings, setSettings] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    competitionsApi.admin
      .getSettings()
      .then((res) => setSettings(res.settings || {}))
      .catch((err) => toast.error(err.message || "تعذر تحميل الإعدادات"));
  }, []);

  if (!settings) {
    return <div className="h-44 rounded-xl border border-border bg-muted/40 animate-pulse" />;
  }

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await competitionsApi.admin.updateSettings(settings);
      setSettings(res.settings);
      toast.success("تم حفظ إعدادات نظام المسابقات");
    } catch (err) {
      toast.error(err.message || "تعذر حفظ الإعدادات");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-5">
      <div className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h3 className="text-sm font-extrabold">خيارات التشغيل والتنبيهات</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {TOGGLES.map(([key, label]) => (
            <label
              key={key}
              className="flex items-center gap-2.5 p-2.5 rounded-lg border border-border bg-background"
            >
              <input
                type="checkbox"
                disabled={!canManage}
                checked={Boolean(settings[key])}
                onChange={(e) => setSettings({ ...settings, [key]: e.target.checked })}
              />
              <span className="font-semibold text-foreground">{label}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <label className="space-y-1 font-semibold">
          اسم الجهة المصدِرة للشهادات
          <input
            disabled={!canManage}
            type="text"
            value={settings.certificateIssuerName || ""}
            onChange={(e) => setSettings({ ...settings, certificateIssuerName: e.target.value })}
            className="w-full h-9 px-3 rounded-lg border border-border bg-background font-normal"
          />
        </label>
        <label className="space-y-1 font-semibold">
          بريد الدعم للمسابقات
          <input
            disabled={!canManage}
            type="email"
            dir="ltr"
            value={settings.supportContactEmail || ""}
            onChange={(e) => setSettings({ ...settings, supportContactEmail: e.target.value })}
            className="w-full h-9 px-3 rounded-lg border border-border bg-background font-normal text-right"
          />
        </label>
        <label className="space-y-1 font-semibold md:col-span-2">
          تذييل الشهادة
          <input
            disabled={!canManage}
            type="text"
            value={settings.certificateFooterNote || ""}
            onChange={(e) => setSettings({ ...settings, certificateFooterNote: e.target.value })}
            className="w-full h-9 px-3 rounded-lg border border-border bg-background font-normal"
          />
        </label>
      </div>

      {canManage && (
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? "جارٍ الحفظ..." : "حفظ الإعدادات"}
          </button>
        </div>
      )}
    </form>
  );
}
