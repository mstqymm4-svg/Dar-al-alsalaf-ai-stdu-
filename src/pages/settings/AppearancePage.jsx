import { useState, useEffect } from "react";
import { Sun, Moon, Monitor, Check, Palette, Sparkles, BookOpen } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import {
  getThemeMode,
  setThemeMode,
  subscribeToTheme,
  THEME_COLOR_PRESETS,
  getActiveColorPresetId,
  applyColorPreset,
} from "@/lib/themeEngine";
import SettingsPageHeader from "@/components/settings/SettingsPageHeader";

export default function AppearancePage() {
  const t = useT();
  const isRtl = (t.dir || "rtl") === "rtl";

  const [mode, setMode] = useState(() => getThemeMode());
  const [presetId, setPresetId] = useState(() => getActiveColorPresetId());

  useEffect(() => {
    const unsub = subscribeToTheme(({ mode: nextMode }) => {
      setMode(nextMode);
    });
    return unsub;
  }, []);

  const handleSelectTheme = (nextMode) => {
    setMode(nextMode);
    setThemeMode(nextMode);
    const label =
      nextMode === "light"
        ? t.appearanceLightMode || "Light Mode"
        : nextMode === "dark"
        ? t.appearanceDarkMode || "Dark Mode"
        : t.appearanceSystemMode || "System Default";
    toast.success(label);
  };

  const handleSelectColorPreset = (id) => {
    setPresetId(id);
    const applied = applyColorPreset(id);
    toast.success(isRtl ? applied.nameAr : applied.nameEn);
  };

  const themeCards = [
    {
      id: "light",
      icon: Sun,
      title: t.appearanceLightMode || (isRtl ? "الوضع الفاتح" : "Light Mode"),
      description:
        t.appearanceLightDesc ||
        (isRtl
          ? "واجهة مشرقة وواضحة للقراءة النهارية"
          : "Clean and bright interface for daytime reading"),
      previewType: "light",
    },
    {
      id: "dark",
      icon: Moon,
      title: t.appearanceDarkMode || (isRtl ? "الوضع الداكن" : "Dark Mode"),
      description:
        t.appearanceDarkDesc ||
        (isRtl
          ? "واجهة مريحة للعين في الإضاءة المنخفضة"
          : "Comfortable low-glare interface for night reading"),
      previewType: "dark",
    },
    {
      id: "auto",
      icon: Monitor,
      title:
        t.appearanceSystemMode || (isRtl ? "افتراضي النظام" : "System Default"),
      description:
        t.appearanceSystemDesc ||
        (isRtl
          ? "يتبع إعدادات جهازك تلقائياً"
          : "Automatically follows your device appearance"),
      previewType: "split",
    },
  ];

  return (
    <div
      dir={t.dir || "rtl"}
      className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6"
    >
      <SettingsPageHeader
        title={t.appearancePageTitle || (isRtl ? "المظهر" : "Appearance")}
        subtitle={
          t.appearancePageSub ||
          (isRtl ? "تخصيص تجربتك البصرية" : "Customize your visual experience")
        }
      />

      {/* Theme Mode Selection Cards */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <h2 className="text-base sm:text-lg font-bold text-foreground">
          {t.appearanceThemeSection || (isRtl ? "وضع السمة" : "Theme Mode")}
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {themeCards.map((card) => {
            const isSelected = mode === card.id;
            const IconComponent = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => handleSelectTheme(card.id)}
                data-testid={`theme-card-${card.id}`}
                className={`group text-start rounded-2xl p-4 border-2 transition-all duration-200 flex flex-col justify-between gap-4 ${
                  isSelected
                    ? "border-primary bg-primary/5 shadow-md shadow-primary/10"
                    : "border-border bg-card hover:border-primary/40"
                }`}
              >
                {/* Miniature Visual Theme Preview */}
                <div className="w-full h-24 rounded-xl overflow-hidden border border-border/80 relative shadow-2xs">
                  {card.previewType === "light" && (
                    <div className="w-full h-full bg-[#F8FAFC] p-2.5 flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <div className="w-12 h-2.5 rounded-full bg-[#155E75]" />
                        <div className="w-4 h-4 rounded-full bg-[#A5F3FC]" />
                      </div>
                      <div className="p-2 rounded-lg bg-white border border-[#E2E8F0] space-y-1.5">
                        <div className="w-3/4 h-2 rounded-full bg-[#0F172A]/80" />
                        <div className="w-1/2 h-1.5 rounded-full bg-[#0891B2]/70" />
                      </div>
                    </div>
                  )}

                  {card.previewType === "dark" && (
                    <div className="w-full h-full bg-[#0E1714] p-2.5 flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <div className="w-12 h-2.5 rounded-full bg-[#059669]" />
                        <div className="w-4 h-4 rounded-full bg-[#EAB308]/80" />
                      </div>
                      <div className="p-2 rounded-lg bg-[#14201C] border border-[#1F332C] space-y-1.5">
                        <div className="w-3/4 h-2 rounded-full bg-white/85" />
                        <div className="w-1/2 h-1.5 rounded-full bg-[#10B981]/80" />
                      </div>
                    </div>
                  )}

                  {card.previewType === "split" && (
                    <div className="w-full h-full grid grid-cols-2">
                      <div className="bg-[#F8FAFC] p-2 flex flex-col justify-between border-r border-[#E2E8F0]">
                        <div className="w-8 h-2 rounded-full bg-[#155E75]" />
                        <div className="p-1.5 rounded bg-white border border-[#E2E8F0] space-y-1">
                          <div className="w-full h-1.5 rounded-full bg-[#0F172A]/80" />
                          <div className="w-2/3 h-1 rounded-full bg-[#0891B2]" />
                        </div>
                      </div>
                      <div className="bg-[#0E1714] p-2 flex flex-col justify-between">
                        <div className="w-8 h-2 rounded-full bg-[#059669]" />
                        <div className="p-1.5 rounded bg-[#14201C] border border-[#1F332C] space-y-1">
                          <div className="w-full h-1.5 rounded-full bg-white/85" />
                          <div className="w-2/3 h-1 rounded-full bg-[#10B981]" />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <IconComponent className="w-4 h-4 text-primary" />
                      <span className="text-sm font-bold text-foreground">
                        {card.title}
                      </span>
                    </div>
                    <div
                      className={`w-5 h-5 rounded-full flex items-center justify-center border transition-all ${
                        isSelected
                          ? "bg-primary border-primary text-primary-foreground"
                          : "border-border bg-muted/40 text-transparent"
                      }`}
                    >
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-2">
                    {card.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Primary Accent Color Selection */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
            <Palette className="w-5 h-5 text-primary" />
            <span>
              {t.appearanceAccentSection ||
                (isRtl ? "اللون الأساسي للواجهة" : "Primary Accent Color")}
            </span>
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            {t.appearanceAccentSub ||
              (isRtl
                ? "اختر درجة اللون المفضلة لعناصر التطبيق"
                : "Select your preferred brand accent tone")}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {THEME_COLOR_PRESETS.map((preset) => {
            const isSelected = presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectColorPreset(preset.id)}
                className={`p-3.5 rounded-2xl border-2 flex items-center justify-between gap-3 transition-all ${
                  isSelected
                    ? "border-primary bg-primary/5 shadow-xs"
                    : "border-border bg-card hover:border-primary/40"
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex items-center -space-x-1.5 rtl:space-x-reverse shrink-0">
                    <span
                      className="w-7 h-7 rounded-full border-2 border-card shadow-xs"
                      style={{ backgroundColor: preset.hex }}
                    />
                    <span
                      className="w-6 h-6 rounded-full border-2 border-card shadow-xs"
                      style={{ backgroundColor: preset.secondaryHex }}
                    />
                    <span
                      className="w-5 h-5 rounded-full border-2 border-card shadow-xs"
                      style={{ backgroundColor: preset.accentHex }}
                    />
                  </div>
                  <span className="text-sm font-semibold text-foreground truncate">
                    {isRtl ? preset.nameAr : preset.nameEn}
                  </span>
                </div>
                {isSelected && (
                  <div className="w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Interface Appearance Preview */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <h3 className="text-sm font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-primary" />
          <span>
            {t.appearanceLivePreview ||
              (isRtl ? "معاينة حية للواجهة" : "Interface Appearance Preview")}
          </span>
        </h3>

        <div className="p-4 sm:p-5 rounded-2xl bg-background border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center shadow-sm shrink-0">
              <BookOpen className="w-6 h-6" />
            </div>
            <div>
              <h4 className="text-base font-bold text-foreground">
                DAR AL TAWHID
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                {isRtl
                  ? "نموذج حي للألوان والبطاقات والأزرار بالسمة الحالية."
                  : "Live preview of cards, typography, and buttons with your active theme."}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-3 py-1.5 rounded-xl bg-accent/40 text-foreground text-xs font-semibold border border-border">
              {isRtl ? "عنصر مميز" : "Accent Badge"}
            </span>
            <span className="px-3.5 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold shadow-xs">
              {isRtl ? "زر أساسي" : "Primary Action"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
