import { useState, useEffect } from "react";
import {
  Sun,
  Moon,
  Monitor,
  Check,
  Palette,
  Sparkles,
  BookOpen,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import {
  getThemeMode,
  setThemeMode,
  subscribeToTheme,
  THEME_COLOR_PRESETS,
  getActiveColorPresetId,
  applyColorPreset,
  resetDefaultAppearanceColors,
} from "@/lib/themeEngine";
import { subscribeToSettings } from "@/lib/settingsStore";
import SettingsPageHeader from "@/components/settings/SettingsPageHeader";

export default function AppearancePage() {
  const t = useT();

  const [mode, setMode] = useState(() => getThemeMode());
  const [presetId, setPresetId] = useState(() => getActiveColorPresetId());

  useEffect(() => {
    const unsubTheme = subscribeToTheme(({ mode: nextMode }) => {
      setMode(nextMode);
      setPresetId(getActiveColorPresetId());
    });
    const unsubSettings = subscribeToSettings(() => {
      setPresetId(getActiveColorPresetId());
    });
    return () => {
      unsubTheme();
      unsubSettings();
    };
  }, []);

  const getPresetLabel = (preset) =>
    t[`colorPreset_${preset.id}`] || preset.nameEn;

  const handleSelectTheme = (nextMode) => {
    setMode(nextMode);
    setThemeMode(nextMode);
    const label =
      nextMode === "light"
        ? t.appearanceLightMode
        : nextMode === "dark"
        ? t.appearanceDarkMode
        : t.appearanceSystemMode;
    toast.success(label);
  };

  const handleSelectColorPreset = (id) => {
    setPresetId(id);
    const applied = applyColorPreset(id);
    toast.success(getPresetLabel(applied));
  };

  const handleRestoreDefaultColors = () => {
    const applied = resetDefaultAppearanceColors();
    setPresetId(applied.id);
    toast.success(getPresetLabel(applied));
  };

  const themeCards = [
    {
      id: "light",
      icon: Sun,
      title: t.appearanceLightMode,
      description: t.appearanceLightDesc,
      previewType: "light",
    },
    {
      id: "dark",
      icon: Moon,
      title: t.appearanceDarkMode,
      description: t.appearanceDarkDesc,
      previewType: "dark",
    },
    {
      id: "auto",
      icon: Monitor,
      title: t.appearanceSystemMode,
      description: t.appearanceSystemDesc,
      previewType: "split",
    },
  ];

  return (
    <div
      dir="rtl"
      className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6"
    >
      <SettingsPageHeader
        title={t.appearancePageTitle}
        subtitle={t.appearancePageSub}
      />

      {/* Theme Mode Selection Cards */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <h2 className="text-base sm:text-lg font-bold text-foreground">
          {t.appearanceThemeSection}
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
                className={`group text-start rounded-2xl p-4 border-2 transition-all duration-200 flex flex-col justify-between gap-4 cursor-pointer ${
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
                    <div className="w-full h-full bg-[#080D11] p-2.5 flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <div className="w-12 h-2.5 rounded-full bg-[#155E75]" />
                        <div className="w-4 h-4 rounded-full bg-[#A5F3FC]/85" />
                      </div>
                      <div className="p-2 rounded-lg bg-[#11191F] border border-[#26343B] space-y-1.5">
                        <div className="w-3/4 h-2 rounded-full bg-white/85" />
                        <div className="w-1/2 h-1.5 rounded-full bg-[#0891B2]/85" />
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
                      <div className="bg-[#080D11] p-2 flex flex-col justify-between">
                        <div className="w-8 h-2 rounded-full bg-[#155E75]" />
                        <div className="p-1.5 rounded bg-[#11191F] border border-[#26343B] space-y-1">
                          <div className="w-full h-1.5 rounded-full bg-white/85" />
                          <div className="w-2/3 h-1 rounded-full bg-[#0891B2]" />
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
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
              <Palette className="w-5 h-5 text-primary" />
              <span>{t.appearanceAccentSection}</span>
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
              {t.appearanceAccentSub}
            </p>
          </div>
          {presetId !== "tawhid_teal" && (
            <button
              type="button"
              onClick={handleRestoreDefaultColors}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-muted/70 hover:bg-muted border border-border text-xs font-bold text-foreground transition-colors cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5 text-primary" />
              <span>{t.appearanceRestoreDefault || "استعادة اللون الافتراضي"}</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {THEME_COLOR_PRESETS.map((preset) => {
            const isSelected = presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectColorPreset(preset.id)}
                className={`p-3.5 rounded-2xl border-2 flex items-center justify-between gap-3 transition-all cursor-pointer ${
                  isSelected
                    ? "border-primary bg-primary/5 shadow-xs"
                    : "border-border bg-card hover:border-primary/40"
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex items-center -space-x-1.5 space-x-reverse shrink-0">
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
                    {getPresetLabel(preset)}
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
          <span>{t.appearanceLivePreview}</span>
        </h3>

        <div className="p-4 sm:p-5 rounded-2xl bg-background border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center shadow-sm shrink-0">
              <BookOpen className="w-6 h-6" />
            </div>
            <div>
              <h4 className="text-base font-bold text-foreground">
                {t.appName || "DAR AL TAWHID"}
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t.appearancePreviewDesc}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-3 py-1.5 rounded-xl bg-accent/40 text-foreground text-xs font-semibold border border-border">
              {t.appearanceAccentBadge}
            </span>
            <span className="px-3.5 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold shadow-xs">
              {t.appearancePrimaryAction}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
