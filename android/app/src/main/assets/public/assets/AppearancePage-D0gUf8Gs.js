import { j as jsxRuntimeExports } from "./vendor-motion-Twd3POF1.js";
import { a as reactExports, an as Sun, aD as Moon, aQ as Monitor, l as Check, ac as Palette, J as RotateCcw } from "./vendor-icons-DzZG1Lhe.js";
import { b as useT, O as getThemeMode, Q as getActiveColorPresetId, y as subscribeToSettings, R as THEME_COLOR_PRESETS, U as setThemeMode, j as toast, V as applyColorPreset, X as resetDefaultAppearanceColors, Y as subscribeToTheme } from "./index-CeqlJ7fh.js";
import { S as SettingsPageHeader } from "./SettingsPageHeader-CxzIyEO0.js";
import "./vendor-firebase-eDa9uAq2.js";
function AppearancePage() {
  const t = useT();
  const [mode, setMode] = reactExports.useState(() => getThemeMode());
  const [presetId, setPresetId] = reactExports.useState(() => getActiveColorPresetId());
  reactExports.useEffect(() => {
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
  const getPresetLabel = (preset) => t[`colorPreset_${preset.id}`] || preset.nameEn;
  const handleSelectTheme = (nextMode) => {
    setMode(nextMode);
    setThemeMode(nextMode);
    const label = nextMode === "light" ? t.appearanceLightMode : nextMode === "dark" ? t.appearanceDarkMode : t.appearanceSystemMode;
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
      previewType: "light"
    },
    {
      id: "dark",
      icon: Moon,
      title: t.appearanceDarkMode,
      description: t.appearanceDarkDesc,
      previewType: "dark"
    },
    {
      id: "auto",
      icon: Monitor,
      title: t.appearanceSystemMode,
      description: t.appearanceSystemDesc,
      previewType: "split"
    }
  ];
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "div",
    {
      dir: "rtl",
      className: "max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6",
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          SettingsPageHeader,
          {
            title: t.appearancePageTitle,
            subtitle: t.appearancePageSub
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { className: "text-base sm:text-lg font-bold text-foreground", children: t.appearanceThemeSection }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-1 sm:grid-cols-3 gap-4", children: themeCards.map((card) => {
            const isSelected = mode === card.id;
            const IconComponent = card.icon;
            return /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: () => handleSelectTheme(card.id),
                "data-testid": `theme-card-${card.id}`,
                className: `group text-start rounded-2xl p-4 border-2 transition-all duration-200 flex flex-col justify-between gap-4 cursor-pointer ${isSelected ? "border-primary bg-primary/5 shadow-md shadow-primary/10" : "border-border bg-card hover:border-primary/40"}`,
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "w-full h-24 rounded-xl overflow-hidden border border-border/80 relative shadow-2xs", children: [
                    card.previewType === "light" && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "w-full h-full bg-[#F8FAFC] p-2.5 flex flex-col justify-between", children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between", children: [
                        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-12 h-2.5 rounded-full bg-[#155E75]" }),
                        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-4 h-4 rounded-full bg-[#A5F3FC]" })
                      ] }),
                      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-2 rounded-lg bg-white border border-[#E2E8F0] space-y-1.5", children: [
                        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-3/4 h-2 rounded-full bg-[#0F172A]/80" }),
                        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-1/2 h-1.5 rounded-full bg-[#0891B2]/70" })
                      ] })
                    ] }),
                    card.previewType === "dark" && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "w-full h-full bg-[#080D11] p-2.5 flex flex-col justify-between", children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between", children: [
                        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-12 h-2.5 rounded-full bg-[#155E75]" }),
                        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-4 h-4 rounded-full bg-[#A5F3FC]/85" })
                      ] }),
                      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-2 rounded-lg bg-[#11191F] border border-[#26343B] space-y-1.5", children: [
                        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-3/4 h-2 rounded-full bg-white/85" }),
                        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-1/2 h-1.5 rounded-full bg-[#0891B2]/85" })
                      ] })
                    ] }),
                    card.previewType === "split" && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "w-full h-full grid grid-cols-2", children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "bg-[#F8FAFC] p-2 flex flex-col justify-between border-r border-[#E2E8F0]", children: [
                        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-8 h-2 rounded-full bg-[#155E75]" }),
                        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-1.5 rounded bg-white border border-[#E2E8F0] space-y-1", children: [
                          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-full h-1.5 rounded-full bg-[#0F172A]/80" }),
                          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-2/3 h-1 rounded-full bg-[#0891B2]" })
                        ] })
                      ] }),
                      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "bg-[#080D11] p-2 flex flex-col justify-between", children: [
                        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-8 h-2 rounded-full bg-[#155E75]" }),
                        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-1.5 rounded bg-[#11191F] border border-[#26343B] space-y-1", children: [
                          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-full h-1.5 rounded-full bg-white/85" }),
                          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-2/3 h-1 rounded-full bg-[#0891B2]" })
                        ] })
                      ] })
                    ] })
                  ] }),
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "space-y-1", children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between gap-2", children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2", children: [
                        /* @__PURE__ */ jsxRuntimeExports.jsx(IconComponent, { className: "w-4 h-4 text-primary" }),
                        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-sm font-bold text-foreground", children: card.title })
                      ] }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx(
                        "div",
                        {
                          className: `w-5 h-5 rounded-full flex items-center justify-center border transition-all ${isSelected ? "bg-primary border-primary text-primary-foreground" : "border-border bg-muted/40 text-transparent"}`,
                          children: /* @__PURE__ */ jsxRuntimeExports.jsx(Check, { className: "w-3 h-3 stroke-[3]" })
                        }
                      )
                    ] }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground line-clamp-2", children: card.description })
                  ] })
                ]
              },
              card.id
            );
          }) })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-wrap items-start justify-between gap-3", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
              /* @__PURE__ */ jsxRuntimeExports.jsxs("h2", { className: "text-base sm:text-lg font-bold text-foreground flex items-center gap-2", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(Palette, { className: "w-5 h-5 text-primary" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.appearanceAccentSection })
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs sm:text-sm text-muted-foreground mt-0.5", children: t.appearanceAccentSub })
            ] }),
            presetId !== "tawhid_teal" && /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: handleRestoreDefaultColors,
                className: "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-muted/70 hover:bg-muted border border-border text-xs font-bold text-foreground transition-colors cursor-pointer shrink-0",
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(RotateCcw, { className: "w-3.5 h-3.5 text-primary" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.appearanceRestoreDefault || "استعادة اللون الافتراضي" })
                ]
              }
            )
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3", children: THEME_COLOR_PRESETS.map((preset) => {
            const isSelected = presetId === preset.id;
            return /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: () => handleSelectColorPreset(preset.id),
                className: `p-3.5 rounded-2xl border-2 flex items-center justify-between gap-3 transition-all cursor-pointer ${isSelected ? "border-primary bg-primary/5 shadow-xs" : "border-border bg-card hover:border-primary/40"}`,
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-3 min-w-0", children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center -space-x-1.5 space-x-reverse shrink-0", children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsx(
                        "span",
                        {
                          className: "w-7 h-7 rounded-full border-2 border-card shadow-xs",
                          style: { backgroundColor: preset.hex }
                        }
                      ),
                      /* @__PURE__ */ jsxRuntimeExports.jsx(
                        "span",
                        {
                          className: "w-6 h-6 rounded-full border-2 border-card shadow-xs",
                          style: { backgroundColor: preset.secondaryHex }
                        }
                      ),
                      /* @__PURE__ */ jsxRuntimeExports.jsx(
                        "span",
                        {
                          className: "w-5 h-5 rounded-full border-2 border-card shadow-xs",
                          style: { backgroundColor: preset.accentHex }
                        }
                      )
                    ] }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-sm font-semibold text-foreground truncate", children: getPresetLabel(preset) })
                  ] }),
                  isSelected && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0", children: /* @__PURE__ */ jsxRuntimeExports.jsx(Check, { className: "w-3.5 h-3.5 stroke-[2.5]" }) })
                ]
              },
              preset.id
            );
          }) })
        ] })
      ]
    }
  );
}
export {
  AppearancePage as default
};
