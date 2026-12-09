import { useState, useEffect, useRef } from "react";
import { MessageCircle, Save, Check, Loader2, Inbox, RefreshCw, Trash2, Mail, Clock } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { apiUrl, getAuthHeaders } from "@/lib/apiBase";
import {
  getSetting,
  setSetting,
  setSettings,
  subscribeToSettings,
  onSaveStatus,
  flushAllPendingSettings,
} from "@/lib/settingsStore";

const FIELDS = [
  { key: "contact_email", label: "البريد الإلكتروني للتواصل", placeholder: "daraltawhid25@gmail.com" },
  { key: "contact_phone", label: "رقم الهاتف", placeholder: "+966..." },
  { key: "contact_address", label: "العنوان", placeholder: "المدينة، الدولة" },
  { key: "whatsapp_url", label: "رابط واتساب", placeholder: "https://wa.me/..." },
  { key: "contact_telegram_url", label: "رابط تيليجرام", placeholder: "https://t.me/..." },
  { key: "contact_instagram_url", label: "رابط إنستغرام", placeholder: "https://instagram.com/..." },
];

const readFields = (src) =>
  Object.fromEntries(FIELDS.map((f) => [f.key, (src ? src[f.key] : getSetting(f.key)) || ""]));

export default function DevContactSettings() {
  const [values, setValues] = useState(() => readFields());
  const [status, setStatus] = useState("idle");
  const [showForm, setShowForm] = useState(() => getSetting("contact_show_form") !== "false");
  const [intro, setIntro] = useState(() => getSetting("contact_intro") || "");
  const [saving, setSaving] = useState(false);
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const isEditingRef = useRef(false);

  const loadIncomingMessages = async () => {
    setLoadingMessages(true);
    try {
      const res = await fetch(apiUrl("/api/catalog-store/contact_messages"), {
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.ok && Array.isArray(data.items)) {
        setMessages(data.items);
      }
    } catch {
    } finally {
      setLoadingMessages(false);
    }
  };

  useEffect(() => {
    loadIncomingMessages();
    const unsubStatus = onSaveStatus((s) => setStatus(s));
    const unsubSettings = subscribeToSettings((s) => {
      if (isEditingRef.current) return;
      setValues(readFields(s));
      setIntro(s.contact_intro || "");
      setShowForm(s.contact_show_form !== "false");
    });
    return () => {
      unsubStatus();
      unsubSettings();
      flushAllPendingSettings().catch(() => {});
    };
  }, []);

  const handleDeleteMessage = async (msgId) => {
    if (!msgId) return;
    try {
      const res = await fetch(apiUrl(`/api/catalog-store/contact_messages/${encodeURIComponent(msgId)}`), {
        method: "DELETE",
        headers: getAuthHeaders(),
      });
      if (res.ok) {
        setMessages((prev) => prev.filter((m) => m.id !== msgId));
        toast.success("تم حذف الرسالة ✓");
      }
    } catch {
      toast.error("تعذر حذف الرسالة");
    }
  };

  const handleFieldChange = (key, value) => {
    isEditingRef.current = true;
    setValues((prev) => ({ ...prev, [key]: value }));
    setSetting(key, value);
  };

  const handleIntroChange = (value) => {
    isEditingRef.current = true;
    setIntro(value);
    setSetting("contact_intro", value);
  };

  const handleExplicitSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      isEditingRef.current = false;
      setSettings({
        ...values,
        contact_intro: intro,
        contact_show_form: String(showForm),
      });
      await flushAllPendingSettings().catch(() => {});
      toast.success("تم حفظ إعدادات التواصل ✓");
    } catch (err) {
      toast.error(err?.message || "تعذر حفظ إعدادات التواصل");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6" dir="rtl">
      <div className="flex items-center gap-3 mb-2">
        <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
          <MessageCircle className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h2 className="text-lg font-black">إدارة صفحة تواصل معنا</h2>
          <p className="text-xs text-muted-foreground">تحكم في قنوات التواصل والنموذج الظاهر للزوار</p>
        </div>
      </div>

      <div className="space-y-4 bg-card border border-border rounded-2xl p-5">
        {FIELDS.map((f) => (
          <div key={f.key}>
            <label className="text-sm font-medium text-foreground mb-1.5 block">{f.label}</label>
            <Input
              value={values[f.key] ?? ""}
              placeholder={f.placeholder}
              onChange={(e) => handleFieldChange(f.key, e.target.value)}
              onBlur={() => { isEditingRef.current = false; flushAllPendingSettings().catch(() => {}); }}
              className="w-full"
            />
          </div>
        ))}

        <div>
          <label className="text-sm font-medium text-foreground mb-1.5 block">نص المقدمة</label>
          <Textarea
            value={intro}
            onChange={(e) => handleIntroChange(e.target.value)}
            onBlur={() => { isEditingRef.current = false; flushAllPendingSettings().catch(() => {}); }}
            rows={3}
            placeholder="نص يظهر تحت العنوان في صفحة التواصل"
            className="w-full resize-none"
          />
        </div>

        <div className="flex items-center justify-between rounded-xl border border-border p-3">
          <div>
            <p className="text-sm font-medium">إظهار نموذج المراسلة</p>
            <p className="text-xs text-muted-foreground">عطّله إذا كنت تعتمد على القنوات فقط</p>
          </div>
          <Switch
            checked={showForm}
            onCheckedChange={(v) => {
              isEditingRef.current = false;
              setShowForm(v);
              setSetting("contact_show_form", String(v));
              flushAllPendingSettings().catch(() => {});
            }}
          />
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Save className="w-3.5 h-3.5" />
            <span>
              {status === "saving" ? "جارٍ الحفظ التلقائي…" : "يتم الحفظ تلقائياً لجميع التعديلات ✓"}
            </span>
          </div>
          <Button onClick={handleExplicitSave} disabled={saving} size="sm" className="rounded-xl gap-1.5 font-bold">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            حفظ التغييرات
          </Button>
        </div>
      </div>

      {/* Incoming Visitor Messages Inbox */}
      <div className="space-y-4 bg-card border border-border rounded-2xl p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <Inbox className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">
                الرسائل الواردة من الزوار ({messages.length})
              </h3>
              <p className="text-xs text-muted-foreground">
                جميع الرسائل المرسلة عبر نموذج تواصل معنا
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={loadIncomingMessages}
            disabled={loadingMessages}
            className="rounded-xl gap-1.5 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingMessages ? "animate-spin" : ""}`} />
            تحديث
          </Button>
        </div>

        {loadingMessages ? (
          <div className="py-6 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-primary" />
          </div>
        ) : messages.length === 0 ? (
          <div className="p-6 rounded-xl bg-muted/30 border border-border text-center text-xs text-muted-foreground">
            لا توجد رسائل واردة حتى الآن
          </div>
        ) : (
          <div className="space-y-3 max-h-96 overflow-y-auto pe-1">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className="p-4 rounded-xl bg-muted/30 border border-border space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-foreground">
                        {msg.name || "زائر"}
                      </span>
                      {msg.subject && (
                        <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary text-[11px] font-semibold">
                          {msg.subject}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1 flex-wrap">
                      {msg.email && (
                        <a
                          href={`mailto:${msg.email}`}
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                          dir="ltr"
                        >
                          <Mail className="w-3 h-3" />
                          <span>{msg.email}</span>
                        </a>
                      )}
                      {msg.created_date && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>
                            {new Date(msg.created_date).toLocaleString("ar-SA")}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteMessage(msg.id)}
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                    title="حذف الرسالة"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs sm:text-sm text-foreground whitespace-pre-wrap leading-relaxed pt-1 border-t border-border/60">
                  {msg.message}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}