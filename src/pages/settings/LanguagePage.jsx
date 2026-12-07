import { useState, useEffect } from "react";
import { Check, Languages, Globe } from "lucide-react";
import { toast } from "sonner";
import { useT, TRANSLATIONS } from "@/lib/i18n";
import { setSetting } from "@/lib/settingsStore";
import SettingsPageHeader from "@/components/settings/SettingsPageHeader";

const LANGUAGE_CARDS = [
  {
    code: "en",
    nativeName: "English",
    identifier: "English",
    directionBadge: "Left-to-Right (LTR)",
    sampleText: "Read, Learn & Reflect — Islamic Books & Lectures",
  },
  {
    code: "ar",
    nativeName: "العربية",
    identifier: "Arabic",
    directionBadge: "من اليمين إلى اليسار (RTL)",
    sampleText: "اقرأ وتعلّم وتدبّر — المكتبة الإسلامية والدروس المرئية",
  },
];

export default function LanguagePage() {
  const t = useT();
  const isRtl = (t.dir || "rtl") === "rtl";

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
    toast.success(
      nextTr.langUpdatedToast ||
        (langCode === "ar"
          ? "تم تحديث لغة التطبيق بنجاح"
          : "Application language updated")
    );
  };

  return (
    <div
      dir={t.dir || "rtl"}
      className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6"
    >
      <SettingsPageHeader
        title={
          t.langPageTitle ||
          (isRtl ? "لغة واجهة التطبيق" : "App Interface Language")
        }
        subtitle={
          t.langPageSub ||
          (isRtl ? "اختر لغتك المفضلة" : "Choose your preferred language")
        }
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
              className={`group relative text-start p-6 rounded-2xl border-2 transition-all duration-200 flex flex-col justify-between gap-5 ${
                isSelected
                  ? "bg-primary/5 border-primary shadow-md shadow-primary/10 scale-[1.01]"
                  : "bg-card border-border hover:border-primary/40 hover:shadow-sm"
              }`}
            >
              <div className="flex items-start justify-between gap-3 w-full">
                <div className="flex items-center gap-3.5">
                  <div
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center font-bold text-base transition-colors ${
                      isSelected
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "bg-primary/10 text-primary"
                    }`}
                  >
                    <Languages className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-foreground">
                      {item.nativeName}
                    </h2>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground mt-0.5">
                      <Globe className="w-3.5 h-3.5 text-primary" />
                      <span>{item.identifier}</span>
                    </span>
                  </div>
                </div>

                {/* Selection Indicator */}
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center border-2 transition-all ${
                    isSelected
                      ? "bg-primary border-primary text-primary-foreground scale-105"
                      : "border-border bg-muted/40 text-transparent group-hover:border-primary/40"
                  }`}
                >
                  <Check className="w-4 h-4 stroke-[2.5]" />
                </div>
              </div>

              <div className="pt-3 border-t border-border/70 flex items-center justify-between gap-2 w-full">
                <span className="text-xs text-muted-foreground">
                  {item.code === "ar"
                    ? t.langDirectionRtl || item.directionBadge
                    : t.langDirectionLtr || item.directionBadge}
                </span>
                {isSelected && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-primary/15 text-primary text-xs font-bold">
                    {t.langActiveBadge || (isRtl ? "نشط حالياً" : "Active")}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
