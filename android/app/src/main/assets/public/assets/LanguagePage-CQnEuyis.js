import { j as jsxRuntimeExports } from "./vendor-motion-Twd3POF1.js";
import { a as reactExports, l as Check } from "./vendor-icons-DzZG1Lhe.js";
import { b as useT, N as setSetting, j as toast, T as TRANSLATIONS } from "./index-CeqlJ7fh.js";
import { S as SettingsPageHeader } from "./SettingsPageHeader-CxzIyEO0.js";
import "./vendor-firebase-eDa9uAq2.js";
const LANGUAGE_CARDS = [
  {
    code: "ar",
    nativeName: "العربية",
    identifier: "Arabic",
    badge: "AR",
    sampleText: "اقرأ وتعلّم وتدبّر — المكتبة الإسلامية والدروس المرئية"
  },
  {
    code: "en",
    nativeName: "English",
    identifier: "English",
    badge: "EN",
    sampleText: "Read, Learn & Reflect — Islamic Books & Lectures"
  },
  {
    code: "ur",
    nativeName: "اردو",
    identifier: "Urdu",
    badge: "UR",
    sampleText: "پڑھیں، سیکھیں اور غور کریں — اسلامی کتب اور دروس"
  },
  {
    code: "fr",
    nativeName: "Français",
    identifier: "French",
    badge: "FR",
    sampleText: "Lisez, apprenez et méditez — Livres et cours islamiques"
  },
  {
    code: "hi",
    nativeName: "हिन्दी",
    identifier: "Hindi",
    badge: "HI",
    sampleText: "पढ़ें, सीखें और चिंतन करें — इस्लामी पुस्तकें और व्याख्यान"
  },
  {
    code: "tr",
    nativeName: "Türkçe",
    identifier: "Turkish",
    badge: "TR",
    sampleText: "Oku, Öğren ve Düşün — İslami Kitaplar ve Dersler"
  }
];
function LanguagePage() {
  const t = useT();
  const [selectedLang, setSelectedLang] = reactExports.useState(() => {
    try {
      return localStorage.getItem("dev_app_lang") || "ar";
    } catch {
      return "ar";
    }
  });
  reactExports.useEffect(() => {
    const sync = () => {
      try {
        setSelectedLang(localStorage.getItem("dev_app_lang") || "ar");
      } catch {
      }
    };
    window.addEventListener("app-lang-change", sync);
    return () => window.removeEventListener("app-lang-change", sync);
  }, []);
  const handleSelectLanguage = (langCode) => {
    if (langCode === selectedLang) return;
    setSelectedLang(langCode);
    try {
      localStorage.setItem("dev_app_lang", langCode);
    } catch {
    }
    setSetting("app_lang", langCode);
    window.dispatchEvent(new Event("app-lang-change"));
    window.dispatchEvent(new Event("app-settings-changed"));
    const nextTr = TRANSLATIONS[langCode] || TRANSLATIONS.ar;
    toast.success(nextTr.langUpdatedToast || nextTr.applyLang);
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
            title: t.langPageTitle,
            subtitle: t.langPageSub
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-4", children: LANGUAGE_CARDS.map((item) => {
          const isSelected = selectedLang === item.code;
          return /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              onClick: () => handleSelectLanguage(item.code),
              "data-testid": `language-card-${item.code}`,
              className: `group relative text-start p-5 sm:p-6 rounded-2xl border-2 transition-all duration-200 flex flex-col justify-between gap-4 cursor-pointer ${isSelected ? "bg-primary/5 border-primary shadow-md shadow-primary/10 scale-[1.01]" : "bg-card border-border hover:border-primary/40 hover:shadow-sm"}`,
              children: /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-start justify-between gap-3 w-full", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-3.5 min-w-0", children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(
                    "div",
                    {
                      className: `w-12 h-12 rounded-2xl flex items-center justify-center font-bold text-sm shrink-0 transition-colors ${isSelected ? "bg-primary text-primary-foreground shadow-sm" : "bg-primary/10 text-primary"}`,
                      children: /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: item.badge })
                    }
                  ),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "min-w-0", children: /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { className: "text-lg sm:text-xl font-bold text-foreground truncate", children: item.nativeName }) })
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsx(
                  "div",
                  {
                    className: `w-7 h-7 rounded-full flex items-center justify-center border-2 shrink-0 transition-all ${isSelected ? "bg-primary border-primary text-primary-foreground scale-105" : "border-border bg-muted/40 text-transparent group-hover:border-primary/40"}`,
                    children: /* @__PURE__ */ jsxRuntimeExports.jsx(Check, { className: "w-4 h-4 stroke-[2.5]" })
                  }
                )
              ] })
            },
            item.code
          );
        }) })
      ]
    }
  );
}
export {
  LanguagePage as default
};
