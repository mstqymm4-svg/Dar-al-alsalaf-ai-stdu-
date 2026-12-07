import { useState, useEffect } from "react";
import { Check, Languages, Globe } from "lucide-react";
import { toast } from "sonner";
import { useT, TRANSLATIONS } from "@/lib/i18n";
import { setSetting } from "@/lib/settingsStore";
import SettingsPageHeader from "@/components/settings/SettingsPageHeader";

const LANGUAGE_CARDS = [
  {
    code: "ar",
    nativeName: "العربية",
    identifier: "Arabic",
    badge: "AR",
    sampleText: "اقرأ وتعلّم وتدبّر — المكتبة الإسلامية والدروس المرئية",
  },
  {
    code: "en",
    nativeName: "English",
    identifier: "English",
    badge: "EN",
    sampleText: "Read, Learn & Reflect — Islamic Books & Lectures",
  },
  {
    code: "ur",
    nativeName: "اردو",
    identifier: "Urdu",
    badge: "UR",
    sampleText: "پڑھیں، سیکھیں اور غور کریں — اسلامی کتب اور دروس",
  },
  {
    code: "fr",
    nativeName: "Français",
    identifier: "French",
    badge: "FR",
    sampleText: "Lisez, apprenez et méditez — Livres et cours islamiques",
  },
  {
    code: "hi",
    nativeName: "हिन्दी",
    identifier: "Hindi",
    badge: "HI",
    sampleText: "पढ़ें, सीखें और चिंतन करें — इस्लामी पुस्तकें और व्याख्यान",
  },
  {
    code: "tr",
    nativeName: "Türkçe",
    identifier: "Turkish",
    badge: "TR",
    sampleText: "Oku, Öğren ve Düşün — İslami Kitaplar ve Dersler",
  },
];

export default function LanguagePage() {
  const t = useT();

  const [selectedLang, setSelectedLang] = useState(() => {
    try {
      return localStorage.getItem("dev_app_lang") || "ar";
    } catch {
      return "ar";
    }
  });

  useEffect(() => {
    const sync = () => {
      try {
        setSelectedLang(localStorage.getItem("dev_app_lang") || "ar");
      } catch {}
    };
    window.addEventListener("app-lang-change", sync);
    return () => window.removeEventListener("app-lang-change", sync);
  }, []);

  const handleSelectLanguage = (langCode) => {
    if (langCode === selectedLang) return;
    setSelectedLang(langCode);
    try {
      localStorage.setItem("dev_app_lang", langCode);
    } catch {}
    setSetting("app_lang", langCode);
    window.dispatchEvent(new Event("app-lang-change"));
    window.dispatchEvent(new Event("app-settings-changed"));

    const nextTr = TRANSLATIONS[langCode] || TRANSLATIONS.ar;
    toast.success(nextTr.langUpdatedToast || nextTr.applyLang);
  };

  return (
    <div
      dir="rtl"
      className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6"
    >
      <SettingsPageHeader
        title={t.langPageTitle}
        subtitle={t.langPageSub}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {LANGUAGE_CARDS.map((item) => {
          const isSelected = selectedLang === item.code;
          return (
            <button
              key={item.code}
              type="button"
              onClick={() => handleSelectLanguage(item.code)}
              data-testid={`language-card-${item.code}`}
              className={`group relative text-start p-5 sm:p-6 rounded-2xl border-2 transition-all duration-200 flex flex-col justify-between gap-4 cursor-pointer ${
                isSelected
                  ? "bg-primary/5 border-primary shadow-md shadow-primary/10 scale-[1.01]"
                  : "bg-card border-border hover:border-primary/40 hover:shadow-sm"
              }`}
            >
              <div className="flex items-start justify-between gap-3 w-full">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center font-bold text-sm shrink-0 transition-colors ${
                      isSelected
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "bg-primary/10 text-primary"
                    }`}
                  >
                    <span>{item.badge}</span>
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg sm:text-xl font-bold text-foreground truncate">
                      {item.nativeName}
                    </h2>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground mt-0.5">
                      <Globe className="w-3.5 h-3.5 text-primary shrink-0" />
                      <span>{item.identifier}</span>
                    </span>
                  </div>
                </div>

                {/* Selection Indicator */}
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center border-2 shrink-0 transition-all ${
                    isSelected
                      ? "bg-primary border-primary text-primary-foreground scale-105"
                      : "border-border bg-muted/40 text-transparent group-hover:border-primary/40"
                  }`}
                >
                  <Check className="w-4 h-4 stroke-[2.5]" />
                </div>
              </div>

              <div className="pt-3 border-t border-border/70 flex items-center justify-between gap-2 w-full">
                <span className="text-xs text-muted-foreground truncate">
                  {item.sampleText}
                </span>
                {isSelected && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-primary/15 text-primary text-xs font-bold shrink-0">
                    {t.langActiveBadge}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <div className="p-4 rounded-2xl bg-muted/40 border border-border flex items-center gap-3 text-xs text-muted-foreground">
        <Languages className="w-4 h-4 text-primary shrink-0" />
        <span>{t.langLayoutLockedNote}</span>
      </div>
    </div>
  );
}
