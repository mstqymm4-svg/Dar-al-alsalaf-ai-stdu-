import { useEffect, useState } from "react";
import { Bell, Send } from "lucide-react";
import { toast } from "sonner";
import {
  competitionsApi,
  formatArabicDate,
  NOTIFICATION_TYPE_LABELS,
} from "@/lib/competitionsApi";

export default function AdminNotificationsSection({
  competitions = [],
  canManage = false,
}) {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({
    type: "announcement",
    competitionId: "",
    targetAudience: "all",
    targetUserEmail: "",
    title: "",
    body: "",
  });
  const [sending, setSending] = useState(false);

  const load = async () => {
    try {
      const res = await competitionsApi.admin.listNotifications({ limit: 40 });
      setItems(res.items || []);
    } catch (err) {
      toast.error(err.message || "تعذر تحميل الإشعارات");
    }
  };

  useEffect(() => {
    load();
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setSending(true);
    try {
      await competitionsApi.admin.createNotification(form);
      toast.success("تم إرسال الإشعار بنجاح");
      setForm((p) => ({ ...p, title: "", body: "" }));
      load();
    } catch (err) {
      toast.error(err.message || "تعذر إرسال الإشعار");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      {canManage && (
        <form onSubmit={submit} className="rounded-xl border border-border bg-card p-5 space-y-4">
          <h3 className="text-sm font-extrabold flex items-center gap-2">
            <Bell className="w-4 h-4 text-primary" />
            إرسال إشعار جديد (مع منع التكرار تلقائياً)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <select
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value })}
              className="h-9 px-2.5 rounded-lg border border-border bg-background text-xs"
            >
              {Object.entries(NOTIFICATION_TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select
              value={form.targetAudience}
              onChange={(e) => setForm({ ...form, targetAudience: e.target.value })}
              className="h-9 px-2.5 rounded-lg border border-border bg-background text-xs"
            >
              <option value="all">جميع المستخدمين</option>
              <option value="registered">المسجلون في المسابقة</option>
              <option value="approved">المقبولون فقط</option>
              <option value="user">مستخدم محدد بالبريد</option>
            </select>
            <select
              value={form.competitionId}
              onChange={(e) => setForm({ ...form, competitionId: e.target.value })}
              className="h-9 px-2.5 rounded-lg border border-border bg-background text-xs"
            >
              <option value="">إعلان عام (بدون مسابقة محددة)</option>
              {competitions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            {form.targetAudience === "user" && (
              <input
                required
                type="email"
                dir="ltr"
                placeholder="user@example.com"
                value={form.targetUserEmail}
                onChange={(e) => setForm({ ...form, targetUserEmail: e.target.value })}
                className="h-9 px-3 rounded-lg border border-border bg-background text-xs md:col-span-3 text-right"
              />
            )}
            <input
              required
              placeholder="عنوان الإشعار *"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="h-9 px-3 rounded-lg border border-border bg-background text-xs md:col-span-3"
            />
            <textarea
              required
              rows={2}
              placeholder="نص الإشعار *"
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              className="p-3 rounded-lg border border-border bg-background text-xs md:col-span-3"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {sending ? "جارٍ الإرسال..." : "إرسال الإشعار"}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-border bg-card divide-y divide-border/70">
        {items.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted-foreground">
            لا توجد إشعارات مرسلة بعد.
          </div>
        ) : (
          items.map((n) => (
            <div key={n.id} className="p-4 space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-foreground">{n.title}</span>
                <span className="text-[11px] text-primary">
                  {NOTIFICATION_TYPE_LABELS[n.type] || n.type}
                </span>
              </div>
              <p className="text-muted-foreground leading-relaxed">{n.body}</p>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {formatArabicDate(n.createdAt, true)} · بواسطة {n.createdBy}
              </p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
