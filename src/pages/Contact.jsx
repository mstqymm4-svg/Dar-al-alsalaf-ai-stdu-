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
import { appClient } from "@/api/appClient";
import { useT } from "@/lib/i18n";
import { getSetting, subscribeToSettings } from "@/lib/settingsStore";
import { getAccountEmail } from "@/lib/activeUser";
import { fetchApiJson } from "@/lib/apiBase";
import SettingsPageHeader from "@/components/settings/SettingsPageHeader";

const CONTACT_DRAFT_KEY = "dau_contact_draft_v1";

const SUBJECT_CATEGORIES = [
  { id: "General Inquiry", labelKey: "contactCatGeneral" },
  { id: "Technical Support", labelKey: "contactCatSupport" },
  { id: "Report a Problem", labelKey: "contactCatBug" },
  { id: "Suggest a Feature", labelKey: "contactCatFeature" },
  { id: "Other", labelKey: "contactCatOther" },
];

export default function Contact() {
  const t = useT();

  const loadDraft = () => {
    try {
      const raw = localStorage.getItem(CONTACT_DRAFT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };
  const initialDraft = loadDraft();

  const [name, setName] = useState(() => initialDraft?.name || "");
  const [email, setEmail] = useState(() => initialDraft?.email || "");
  const [category, setCategory] = useState(() => initialDraft?.category || "General Inquiry");
  const [message, setMessage] = useState(() => initialDraft?.message || "");
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState("");
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [, setSettingsTick] = useState(0);

  // Persist unsent message draft so users never lose text on network retry or app switch
  useEffect(() => {
    try {
      if (message.trim()) {
        localStorage.setItem(
          CONTACT_DRAFT_KEY,
          JSON.stringify({ name, email, category, message })
        );
      } else {
        localStorage.removeItem(CONTACT_DRAFT_KEY);
      }
    } catch {}
  }, [name, email, category, message]);

  // Pre-fill full name and email if user is logged in & subscribe to live contact settings
  useEffect(() => {
    const unsub = subscribeToSettings(() => setSettingsTick((n) => n + 1));
    appClient.auth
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
    return unsub;
  }, []);

  const contactEmail =
    getSetting("contact_email") || "daraltawhid25@gmail.com";
  const whatsappUrl = (getSetting("whatsapp_url") || "").trim();
  const telegramUrl = (getSetting("contact_telegram_url") || "").trim();
  const instagramUrl = (getSetting("contact_instagram_url") || "").trim();
  const contactPhone = (getSetting("contact_phone") || "").trim();
  const contactAddress = (getSetting("contact_address") || "").trim();
  const contactIntro = (getSetting("contact_intro") || "").trim();
  const showContactForm = getSetting("contact_show_form") !== "false";

  const configuredChannels = [
    {
      show: Boolean(contactEmail),
      href: `mailto:${contactEmail}`,
      icon: Mail,
      color: "text-primary",
      bg: "bg-primary/10 border-primary/20",
      label: t.contactEmailSupport,
      value: contactEmail,
      external: false,
      ltrValue: true,
    },
    {
      show: Boolean(whatsappUrl),
      href: whatsappUrl,
      icon: WhatsAppIcon,
      color: "text-emerald-600 dark:text-emerald-400",
      bg: "bg-emerald-500/10 border-emerald-500/20",
      label: t.whatsappLabel,
      value: t.contactDirectMessageVal,
      external: true,
    },
    {
      show: Boolean(telegramUrl),
      href: telegramUrl,
      icon: Send,
      color: "text-sky-600 dark:text-sky-400",
      bg: "bg-sky-500/10 border-sky-500/20",
      label: t.contactTelegram,
      value: t.contactOfficialChannelVal,
      external: true,
    },
    {
      show: Boolean(instagramUrl),
      href: instagramUrl,
      icon: Instagram,
      color: "text-pink-600 dark:text-pink-400",
      bg: "bg-pink-500/10 border-pink-500/20",
      label: t.contactInstagram,
      value: t.contactFollowUs,
      external: true,
    },
    {
      show: Boolean(contactPhone),
      href: `tel:${contactPhone}`,
      icon: Phone,
      color: "text-primary",
      bg: "bg-primary/10 border-primary/20",
      label: t.contactPhone,
      value: contactPhone,
      external: false,
      ltrValue: true,
    },
    {
      show: Boolean(contactAddress),
      href: null,
      icon: MapPin,
      color: "text-primary",
      bg: "bg-primary/10 border-primary/20",
      label: t.contactAddress,
      value: contactAddress,
      external: false,
    },
  ].filter((c) => c.show);

  const validateForm = () => {
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanMsg = message.trim();

    if (cleanName.length < 2) {
      return t.contactErrNameMin;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return t.contactErrEmailInvalid;
    }
    if (cleanMsg.length < 10) {
      return t.contactErrMsgMin;
    }
    if (cleanMsg.length > 2000) {
      return t.contactErrMsgMax;
    }
    return "";
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (sending) return;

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

      const { ok, data } = await fetchApiJson(
        "/api/send-contact-message",
        {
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
        },
        15000
      );

      if (ok && data?.success) {
        setSubmittedSuccess(true);
        setMessage("");
        try {
          localStorage.removeItem(CONTACT_DRAFT_KEY);
        } catch {}
        toast.success(t.contactSent);
      } else {
        const errorMsg = data?.error || t.contactSendError;
        setFormError(errorMsg);
        toast.error(errorMsg);
      }
    } catch {
      const errorMsg = t.contactNetworkRetryErr || t.contactSendError;
      setFormError(errorMsg);
      toast.error(errorMsg);
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6"
    >
      {/* Page Header */}
      <SettingsPageHeader
        title={t.settingsCardContactTitle}
        subtitle={contactIntro || t.contactPageSub}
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
                      dir={ch.ltrValue ? "ltr" : undefined}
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
      {showContactForm && (
      <form
        onSubmit={handleSubmit}
        noValidate
        className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-5"
      >
        <div>
          <h2 className="text-base sm:text-lg font-bold text-foreground">
            {t.contactSendMessageTitle}
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            {t.contactSendMessageSub}
          </p>
        </div>

        {/* Full Name & Email Address */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-foreground mb-1.5">
              {t.profileFullNameLabel} *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t.contactNamePlaceholder}
              className="w-full h-11 px-3.5 rounded-xl bg-background border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-foreground mb-1.5">
              {t.profileEmailLabel} *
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
            {t.contactSubjectLabel} *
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
                  {t[cat.labelKey]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Message Textarea with Character Counter */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-xs font-bold text-foreground">
              {t.contactMessage} *
            </label>
            <span
              className={`text-[11px] font-mono ${
                message.length > 2000
                  ? "text-destructive font-bold"
                  : "text-muted-foreground"
              }`}
              dir="ltr"
            >
              {message.length} / 2000
            </span>
          </div>
          <textarea
            rows={5}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={t.contactMessagePlaceholder}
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
            <span>{t.contactSuccessBanner}</span>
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
                <span>{t.sending}</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>{t.sendMessage}</span>
              </>
            )}
          </button>
        </div>
      </form>
      )}
    </div>
  );
}