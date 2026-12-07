import { useState, useEffect } from "react";
import {
  Mail,
  Send,
  Phone,
  MapPin,
  Instagram,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ExternalLink,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/BrandIcons";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { useT } from "@/lib/i18n";
import { getSetting } from "@/lib/settingsStore";
import { getAccountEmail } from "@/lib/activeUser";
import { apiUrl } from "@/lib/apiBase";
import SettingsPageHeader from "@/components/settings/SettingsPageHeader";

const SUBJECT_CATEGORIES = [
  {
    id: "General Inquiry",
    labelEn: "General Inquiry",
    labelAr: "استفسار عام",
  },
  {
    id: "Technical Support",
    labelEn: "Technical Support",
    labelAr: "دعم فني",
  },
  {
    id: "Report a Problem",
    labelEn: "Report a Problem",
    labelAr: "الإبلاغ عن مشكلة",
  },
  {
    id: "Suggest a Feature",
    labelEn: "Suggest a Feature",
    labelAr: "اقتراح ميزة",
  },
  {
    id: "Other",
    labelEn: "Other",
    labelAr: "أخرى",
  },
];

export default function Contact() {
  const t = useT();
  const isRtl = (t.dir || "rtl") === "rtl";

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [category, setCategory] = useState("General Inquiry");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState("");
  const [submittedSuccess, setSubmittedSuccess] = useState(false);

  // Pre-fill full name and email if user is logged in
  useEffect(() => {
    base44.auth
      .me()
      .then((u) => {
        const em = getAccountEmail(u);
        const savedName =
          u?.full_name ||
          localStorage.getItem("dau_user_full_name") ||
          localStorage.getItem("dau_full_name") ||
          "";
        if (savedName) setName((prev) => prev || savedName);
        if (em) setEmail((prev) => prev || em);
      })
      .catch(() => {
        const em = getAccountEmail();
        const savedName =
          localStorage.getItem("dau_user_full_name") ||
          localStorage.getItem("dau_full_name") ||
          "";
        if (savedName) setName((prev) => prev || savedName);
        if (em) setEmail((prev) => prev || em);
      });
  }, []);

  const contactEmail =
    getSetting("contact_email") || "daraltawhid25@gmail.com";
  const whatsappUrl = (getSetting("whatsapp_url") || "").trim();
  const telegramUrl = (getSetting("contact_telegram_url") || "").trim();
  const instagramUrl = (getSetting("contact_instagram_url") || "").trim();
  const contactPhone = (getSetting("contact_phone") || "").trim();
  const contactAddress = (getSetting("contact_address") || "").trim();

  // Only display contact methods that are actually configured
  const configuredChannels = [
    {
      show: Boolean(contactEmail),
      href: `mailto:${contactEmail}`,
      icon: Mail,
      color: "text-primary",
      bg: "bg-primary/10 border-primary/20",
      label: isRtl ? "الدعم عبر البريد الإلكتروني" : "Email Support",
      value: contactEmail,
      external: false,
    },
    {
      show: Boolean(whatsappUrl),
      href: whatsappUrl,
      icon: WhatsAppIcon,
      color: "text-emerald-600 dark:text-emerald-400",
      bg: "bg-emerald-500/10 border-emerald-500/20",
      label: isRtl ? "واتساب" : "WhatsApp",
      value: isRtl ? "مراسلة مباشرة" : "Direct Message",
      external: true,
    },
    {
      show: Boolean(telegramUrl),
      href: telegramUrl,
      icon: Send,
      color: "text-sky-600 dark:text-sky-400",
      bg: "bg-sky-500/10 border-sky-500/20",
      label: isRtl ? "تيليجرام" : "Telegram",
      value: isRtl ? "قناة التواصل" : "Official Channel",
      external: true,
    },
    {
      show: Boolean(instagramUrl),
      href: instagramUrl,
      icon: Instagram,
      color: "text-pink-600 dark:text-pink-400",
      bg: "bg-pink-500/10 border-pink-500/20",
      label: isRtl ? "إنستغرام" : "Instagram",
      value: isRtl ? "تابعنا" : "Follow Us",
      external: true,
    },
    {
      show: Boolean(contactPhone),
      href: `tel:${contactPhone}`,
      icon: Phone,
      color: "text-primary",
      bg: "bg-primary/10 border-primary/20",
      label: isRtl ? "الهاتف" : "Phone",
      value: contactPhone,
      external: false,
    },
    {
      show: Boolean(contactAddress),
      href: null,
      icon: MapPin,
      color: "text-primary",
      bg: "bg-primary/10 border-primary/20",
      label: isRtl ? "العنوان" : "Location",
      value: contactAddress,
      external: false,
    },
  ].filter((c) => c.show);

  const validateForm = () => {
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanMsg = message.trim();

    if (cleanName.length < 2) {
      return isRtl
        ? "يرجى إدخال الاسم الكامل (حرفان على الأقل)."
        : "Please enter your full name (at least 2 characters).";
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return isRtl
        ? "يرجى إدخال عنوان بريد إلكتروني صحيح."
        : "Please enter a valid email address.";
    }
    if (cleanMsg.length < 10) {
      return isRtl
        ? "يجب أن تحتوي الرسالة على 10 أحرف على الأقل."
        : "Your message must be at least 10 characters long.";
    }
    if (cleanMsg.length > 2000) {
      return isRtl
        ? "يجب ألا تتجاوز الرسالة 2000 حرف."
        : "Your message must not exceed 2000 characters.";
    }
    return "";
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (sending) return; // Prevent duplicate submissions

    setFormError("");
    setSubmittedSuccess(false);

    const validationError = validateForm();
    if (validationError) {
      setFormError(validationError);
      toast.error(validationError);
      return;
    }

    setSending(true);
    try {
      const selectedCat =
        SUBJECT_CATEGORIES.find((c) => c.id === category) ||
        SUBJECT_CATEGORIES[0];
      const subjectLine = `[DAR AL TAWHID — ${selectedCat.id}]: ${name.trim()}`;

      const response = await fetch(apiUrl("/api/send-contact-message"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          category: selectedCat.id,
          subject: subjectLine,
          message: message.trim(),
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (response.ok && data.success) {
        setSubmittedSuccess(true);
        setMessage(""); // Clear message on success while keeping user's name/email convenient
        toast.success(
          t.contactSent ||
            (isRtl
              ? "تم استلام رسالتك وحفظها بنجاح ✓"
              : "Your message has been sent and saved successfully ✓")
        );
      } else {
        const errorMsg =
          data.error ||
          t.contactSendError ||
          (isRtl
            ? "تعذر إرسال الرسالة، يرجى المحاولة لاحقاً"
            : "Unable to send your message. Please try again.");
        setFormError(errorMsg);
        toast.error(errorMsg);
      }
    } catch {
      const errorMsg =
        t.contactSendError ||
        (isRtl
          ? "حدث خطأ في الشبكة، تم الاحتفاظ بنص رسالتك للمحاولة مرة أخرى"
          : "Network error occurred. Your message has been preserved so you can retry.");
      setFormError(errorMsg);
      toast.error(errorMsg);
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      dir={t.dir || "rtl"}
      className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6"
    >
      {/* Page Header */}
      <SettingsPageHeader
        title={t.settingsCardContactTitle || (isRtl ? "تواصل معنا" : "Contact Us")}
        subtitle={
          isRtl ? "نحن هنا لمساعدتك والإجابة عن استفساراتك" : "We're here to help you"
        }
      />

      {/* Section 1: Configured Contact Methods */}
      {configuredChannels.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {configuredChannels.map((ch, idx) => {
            const IconComponent = ch.icon;
            const cardBody = (
              <div className="p-4 rounded-2xl bg-card border border-border hover:border-primary/40 shadow-xs transition-all flex items-center justify-between gap-3 h-full">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${ch.bg}`}
                  >
                    <IconComponent className={`w-5 h-5 ${ch.color}`} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground font-medium">
                      {ch.label}
                    </p>
                    <p
                      className="text-sm font-bold text-foreground truncate mt-0.5"
                      dir="ltr"
                    >
                      {ch.value}
                    </p>
                  </div>
                </div>
                {ch.href && (
                  <ExternalLink className="w-4 h-4 text-muted-foreground shrink-0" />
                )}
              </div>
            );

            return ch.href ? (
              <a
                key={idx}
                href={ch.href}
                target={ch.external ? "_blank" : undefined}
                rel={ch.external ? "noopener noreferrer" : undefined}
                className="block"
              >
                {cardBody}
              </a>
            ) : (
              <div key={idx}>{cardBody}</div>
            );
          })}
        </div>
      )}

      {/* Section 2: Complete Contact Form */}
      <form
        onSubmit={handleSubmit}
        noValidate
        className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-5"
      >
        <div>
          <h2 className="text-base sm:text-lg font-bold text-foreground">
            {isRtl ? "أرسل لنا رسالة" : "Send Us a Message"}
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            {isRtl
              ? "اختر موضوع الرسالة واكتب تفاصيل استفسارك أو ملاحظتك."
              : "Select a subject category and share the details of your inquiry or feedback."}
          </p>
        </div>

        {/* Full Name & Email Address */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-foreground mb-1.5">
              {t.profileFullNameLabel || (isRtl ? "الاسم الكامل" : "Full Name")} *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                t.contactNamePlaceholder ||
                (isRtl ? "أدخل اسمك الكامل" : "Enter your full name")
              }
              className="w-full h-11 px-3.5 rounded-xl bg-background border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-foreground mb-1.5">
              {t.profileEmailLabel ||
                (isRtl ? "البريد الإلكتروني" : "Email Address")}{" "}
              *
            </label>
            <input
              type="email"
              required
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full h-11 px-3.5 rounded-xl bg-background border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>
        </div>

        {/* Subject Category Selector */}
        <div>
          <label className="block text-xs font-bold text-foreground mb-2">
            {isRtl ? "موضوع الرسالة" : "Subject"} *
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {SUBJECT_CATEGORIES.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-all text-center ${
                    active
                      ? "bg-primary text-primary-foreground border-primary shadow-xs"
                      : "bg-muted/40 text-foreground border-border hover:border-primary/40"
                  }`}
                >
                  {isRtl ? cat.labelAr : cat.labelEn}
                </button>
              );
            })}
          </div>
        </div>

        {/* Message Textarea with Character Counter */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-xs font-bold text-foreground">
              {t.contactMessage || (isRtl ? "نص الرسالة" : "Message")} *
            </label>
            <span
              className={`text-[11px] font-mono ${
                message.length > 2000
                  ? "text-destructive font-bold"
                  : "text-muted-foreground"
              }`}
            >
              {message.length} / 2000
            </span>
          </div>
          <textarea
            rows={5}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={
              t.contactMessagePlaceholder ||
              (isRtl
                ? "اكتب رسالتك هنا (10 أحرف على الأقل)..."
                : "Write your message here (minimum 10 characters)...")
            }
            className="w-full p-3.5 rounded-xl bg-background border border-border text-sm text-foreground resize-none focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </div>

        {/* Validation or Submission Error */}
        {formError && (
          <div className="p-3.5 rounded-xl bg-destructive/10 border border-destructive/25 text-destructive text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {/* Submission Success Banner */}
        {submittedSuccess && (
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {isRtl
                ? "تم إرسال رسالتك وحفظها بنجاح. سيتواصل معك فريق دار التوحيد قريباً."
                : "Your message has been received and saved. Our team will get back to you soon."}
            </span>
          </div>
        )}

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={sending}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-primary text-primary-foreground text-sm font-bold shadow-sm hover:opacity-95 disabled:opacity-50 transition-all"
          >
            {sending ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t.sending || (isRtl ? "جاري الإرسال..." : "Sending...")}</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>
                  {t.sendMessage || (isRtl ? "إرسال الرسالة" : "Send Message")}
                </span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}