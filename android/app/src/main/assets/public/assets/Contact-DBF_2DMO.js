import { j as jsxRuntimeExports } from "./vendor-motion-Twd3POF1.js";
import { a as reactExports, n as Mail, aG as Send, m as Instagram, aH as Phone, aI as MapPin, v as ExternalLink, aF as CircleAlert, aJ as CircleCheck, ak as LoaderCircle } from "./vendor-icons-DzZG1Lhe.js";
import { b as useT, y as subscribeToSettings, d as base44, e as getAccountEmail, x as getSetting, W as WhatsAppIcon, j as toast, z as fetchApiJson } from "./index-CeqlJ7fh.js";
import { S as SettingsPageHeader } from "./SettingsPageHeader-CxzIyEO0.js";
import "./vendor-firebase-eDa9uAq2.js";
const CONTACT_DRAFT_KEY = "dau_contact_draft_v1";
const SUBJECT_CATEGORIES = [
  { id: "General Inquiry", labelKey: "contactCatGeneral" },
  { id: "Technical Support", labelKey: "contactCatSupport" },
  { id: "Report a Problem", labelKey: "contactCatBug" },
  { id: "Suggest a Feature", labelKey: "contactCatFeature" },
  { id: "Other", labelKey: "contactCatOther" }
];
function Contact() {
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
  const [name, setName] = reactExports.useState(() => initialDraft?.name || "");
  const [email, setEmail] = reactExports.useState(() => initialDraft?.email || "");
  const [category, setCategory] = reactExports.useState(() => initialDraft?.category || "General Inquiry");
  const [message, setMessage] = reactExports.useState(() => initialDraft?.message || "");
  const [sending, setSending] = reactExports.useState(false);
  const [formError, setFormError] = reactExports.useState("");
  const [submittedSuccess, setSubmittedSuccess] = reactExports.useState(false);
  const [, setSettingsTick] = reactExports.useState(0);
  reactExports.useEffect(() => {
    try {
      if (message.trim()) {
        localStorage.setItem(
          CONTACT_DRAFT_KEY,
          JSON.stringify({ name, email, category, message })
        );
      } else {
        localStorage.removeItem(CONTACT_DRAFT_KEY);
      }
    } catch {
    }
  }, [name, email, category, message]);
  reactExports.useEffect(() => {
    const unsub = subscribeToSettings(() => setSettingsTick((n) => n + 1));
    base44.auth.me().then((u) => {
      const em = getAccountEmail(u);
      const savedName = u?.full_name || localStorage.getItem("dau_user_full_name") || localStorage.getItem("dau_full_name") || "";
      if (savedName) setName((prev) => prev || savedName);
      if (em) setEmail((prev) => prev || em);
    }).catch(() => {
      const em = getAccountEmail();
      const savedName = localStorage.getItem("dau_user_full_name") || localStorage.getItem("dau_full_name") || "";
      if (savedName) setName((prev) => prev || savedName);
      if (em) setEmail((prev) => prev || em);
    });
    return unsub;
  }, []);
  const contactEmail = getSetting("contact_email") || "daraltawhid25@gmail.com";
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
      ltrValue: true
    },
    {
      show: Boolean(whatsappUrl),
      href: whatsappUrl,
      icon: WhatsAppIcon,
      color: "text-emerald-600 dark:text-emerald-400",
      bg: "bg-emerald-500/10 border-emerald-500/20",
      label: t.whatsappLabel,
      value: t.contactDirectMessageVal,
      external: true
    },
    {
      show: Boolean(telegramUrl),
      href: telegramUrl,
      icon: Send,
      color: "text-sky-600 dark:text-sky-400",
      bg: "bg-sky-500/10 border-sky-500/20",
      label: t.contactTelegram,
      value: t.contactOfficialChannelVal,
      external: true
    },
    {
      show: Boolean(instagramUrl),
      href: instagramUrl,
      icon: Instagram,
      color: "text-pink-600 dark:text-pink-400",
      bg: "bg-pink-500/10 border-pink-500/20",
      label: t.contactInstagram,
      value: t.contactFollowUs,
      external: true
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
      ltrValue: true
    },
    {
      show: Boolean(contactAddress),
      href: null,
      icon: MapPin,
      color: "text-primary",
      bg: "bg-primary/10 border-primary/20",
      label: t.contactAddress,
      value: contactAddress,
      external: false
    }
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
    if (cleanMsg.length > 2e3) {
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
      const selectedCat = SUBJECT_CATEGORIES.find((c) => c.id === category) || SUBJECT_CATEGORIES[0];
      const subjectLine = `[DAR AL TAWHID — ${selectedCat.id}]: ${name.trim()}`;
      const { ok, data } = await fetchApiJson(
        "/api/send-contact-message",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            name: name.trim(),
            email: email.trim(),
            category: selectedCat.id,
            subject: subjectLine,
            message: message.trim()
          })
        },
        15e3
      );
      if (ok && data?.success) {
        setSubmittedSuccess(true);
        setMessage("");
        try {
          localStorage.removeItem(CONTACT_DRAFT_KEY);
        } catch {
        }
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
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "div",
    {
      dir: "rtl",
      className: "max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6",
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          SettingsPageHeader,
          {
            title: t.settingsCardContactTitle,
            subtitle: contactIntro || t.contactPageSub
          }
        ),
        configuredChannels.length > 0 && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3.5", children: configuredChannels.map((ch, idx) => {
          const IconComponent = ch.icon;
          const cardBody = /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-4 rounded-2xl bg-card border border-border hover:border-primary/40 shadow-xs transition-all flex items-center justify-between gap-3 h-full", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-3.5 min-w-0", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(
                "div",
                {
                  className: `w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${ch.bg}`,
                  children: /* @__PURE__ */ jsxRuntimeExports.jsx(IconComponent, { className: `w-5 h-5 ${ch.color}` })
                }
              ),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground font-medium", children: ch.label }),
                /* @__PURE__ */ jsxRuntimeExports.jsx(
                  "p",
                  {
                    className: "text-sm font-bold text-foreground truncate mt-0.5",
                    dir: ch.ltrValue ? "ltr" : void 0,
                    children: ch.value
                  }
                )
              ] })
            ] }),
            ch.href && /* @__PURE__ */ jsxRuntimeExports.jsx(ExternalLink, { className: "w-4 h-4 text-muted-foreground shrink-0" })
          ] });
          return ch.href ? /* @__PURE__ */ jsxRuntimeExports.jsx(
            "a",
            {
              href: ch.href,
              target: ch.external ? "_blank" : void 0,
              rel: ch.external ? "noopener noreferrer" : void 0,
              className: "block",
              children: cardBody
            },
            idx
          ) : /* @__PURE__ */ jsxRuntimeExports.jsx("div", { children: cardBody }, idx);
        }) }),
        showContactForm && /* @__PURE__ */ jsxRuntimeExports.jsxs(
          "form",
          {
            onSubmit: handleSubmit,
            noValidate: true,
            className: "bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-5",
            children: [
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { className: "text-base sm:text-lg font-bold text-foreground", children: t.contactSendMessageTitle }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs sm:text-sm text-muted-foreground mt-0.5", children: t.contactSendMessageSub })
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-4", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { className: "block text-xs font-bold text-foreground mb-1.5", children: [
                    t.profileFullNameLabel,
                    " *"
                  ] }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx(
                    "input",
                    {
                      type: "text",
                      required: true,
                      value: name,
                      onChange: (e) => setName(e.target.value),
                      placeholder: t.contactNamePlaceholder,
                      className: "w-full h-11 px-3.5 rounded-xl bg-background border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                    }
                  )
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { className: "block text-xs font-bold text-foreground mb-1.5", children: [
                    t.profileEmailLabel,
                    " *"
                  ] }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx(
                    "input",
                    {
                      type: "email",
                      required: true,
                      dir: "ltr",
                      value: email,
                      onChange: (e) => setEmail(e.target.value),
                      placeholder: "name@example.com",
                      className: "w-full h-11 px-3.5 rounded-xl bg-background border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                    }
                  )
                ] })
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { className: "block text-xs font-bold text-foreground mb-2", children: [
                  t.contactSubjectLabel,
                  " *"
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-2 sm:grid-cols-3 gap-2", children: SUBJECT_CATEGORIES.map((cat) => {
                  const active = category === cat.id;
                  return /* @__PURE__ */ jsxRuntimeExports.jsx(
                    "button",
                    {
                      type: "button",
                      onClick: () => setCategory(cat.id),
                      className: `py-2.5 px-3 rounded-xl border text-xs font-semibold transition-all text-center ${active ? "bg-primary text-primary-foreground border-primary shadow-xs" : "bg-muted/40 text-foreground border-border hover:border-primary/40"}`,
                      children: t[cat.labelKey]
                    },
                    cat.id
                  );
                }) })
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between mb-1.5", children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { className: "block text-xs font-bold text-foreground", children: [
                    t.contactMessage,
                    " *"
                  ] }),
                  /* @__PURE__ */ jsxRuntimeExports.jsxs(
                    "span",
                    {
                      className: `text-[11px] font-mono ${message.length > 2e3 ? "text-destructive font-bold" : "text-muted-foreground"}`,
                      dir: "ltr",
                      children: [
                        message.length,
                        " / 2000"
                      ]
                    }
                  )
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsx(
                  "textarea",
                  {
                    rows: 5,
                    required: true,
                    value: message,
                    onChange: (e) => setMessage(e.target.value),
                    placeholder: t.contactMessagePlaceholder,
                    className: "w-full p-3.5 rounded-xl bg-background border border-border text-sm text-foreground resize-none focus:outline-none focus:ring-2 focus:ring-primary/30"
                  }
                )
              ] }),
              formError && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-3.5 rounded-xl bg-destructive/10 border border-destructive/25 text-destructive text-xs font-semibold flex items-center gap-2", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(CircleAlert, { className: "w-4 h-4 shrink-0" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: formError })
              ] }),
              submittedSuccess && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-semibold flex items-center gap-2", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(CircleCheck, { className: "w-4 h-4 shrink-0" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.contactSuccessBanner })
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex justify-end pt-1", children: /* @__PURE__ */ jsxRuntimeExports.jsx(
                "button",
                {
                  type: "submit",
                  disabled: sending,
                  className: "w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-primary text-primary-foreground text-sm font-bold shadow-sm hover:opacity-95 disabled:opacity-50 transition-all",
                  children: sending ? /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "w-4 h-4 animate-spin" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.sending })
                  ] }) : /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx(Send, { className: "w-4 h-4" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.sendMessage })
                  ] })
                }
              ) })
            ]
          }
        )
      ]
    }
  );
}
export {
  Contact as default
};
