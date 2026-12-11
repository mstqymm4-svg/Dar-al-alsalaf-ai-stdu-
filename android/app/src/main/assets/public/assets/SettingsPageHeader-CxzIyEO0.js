import { j as jsxRuntimeExports } from "./vendor-motion-Twd3POF1.js";
import { u as useNavigate, b as useT } from "./index-CeqlJ7fh.js";
import { O as ArrowRight } from "./vendor-icons-DzZG1Lhe.js";
function SettingsPageHeader({
  title,
  subtitle,
  backTo = "/settings",
  rightAction = null
}) {
  const navigate = useNavigate();
  const t = useT();
  const BackIcon = ArrowRight;
  const handleBack = () => {
    navigate(backTo);
  };
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mb-6 flex items-center justify-between gap-4", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-3.5 min-w-0", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(
        "button",
        {
          type: "button",
          onClick: handleBack,
          "aria-label": t.settingsBackToSettings || t.backBtn,
          className: "w-10 h-10 rounded-xl bg-card border border-border flex items-center justify-center text-foreground hover:bg-primary/10 hover:text-primary hover:border-primary/30 active:scale-95 transition-all shrink-0 shadow-xs",
          children: /* @__PURE__ */ jsxRuntimeExports.jsx(BackIcon, { className: "w-5 h-5" })
        }
      ),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("h1", { className: "text-xl sm:text-2xl font-bold text-foreground tracking-tight truncate", children: title }),
        subtitle && /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs sm:text-sm text-muted-foreground mt-0.5 truncate", children: subtitle })
      ] })
    ] }),
    rightAction && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "shrink-0", children: rightAction })
  ] });
}
export {
  SettingsPageHeader as S
};
