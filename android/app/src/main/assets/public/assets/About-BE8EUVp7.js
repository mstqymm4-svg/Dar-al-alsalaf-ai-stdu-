import { j as jsxRuntimeExports } from "./vendor-motion-Twd3POF1.js";
import { b as useT, x as getSetting, D as DEFAULT_PROFILE_COVER, L as Link } from "./index-CeqlJ7fh.js";
import { S as SettingsPageHeader } from "./SettingsPageHeader-CxzIyEO0.js";
import { w as Sparkles, I as Info, M as MessageCircle } from "./vendor-icons-DzZG1Lhe.js";
import "./vendor-firebase-eDa9uAq2.js";
const version = "1.0.0";
const pkg = {
  version
};
function About() {
  const t = useT();
  const rawName = (getSetting("app_name") || "").trim();
  const appName = t.langCode === "ar" && rawName && rawName !== "." && rawName !== "المكتبة الدينية" && rawName.toUpperCase() !== "DAR AL ULOOM" ? rawName : t.brandName || t.appName || "DAR AL TAWHID";
  const logoUrl = getSetting("logo_url") || "/assets/app-logo.png";
  const appVersion = pkg?.version;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "div",
    {
      dir: "rtl",
      className: "max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6",
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          SettingsPageHeader,
          {
            title: t.settingsCardAboutTitle,
            subtitle: t.settingsCardAboutDesc
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "relative overflow-hidden rounded-3xl border border-border bg-card shadow-xs", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "relative h-44 sm:h-52 w-full overflow-hidden", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "img",
              {
                src: DEFAULT_PROFILE_COVER,
                alt: "DAR AL TAWHID Geometric Header",
                className: "w-full h-full object-cover object-center"
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "absolute inset-0 bg-gradient-to-t from-black/75 via-black/40 to-black/20" }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "absolute inset-0 flex flex-col items-center justify-center text-center px-6", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-card/95 p-1.5 shadow-lg border border-white/25 mb-3 flex items-center justify-center overflow-hidden", children: /* @__PURE__ */ jsxRuntimeExports.jsx(
                "img",
                {
                  src: logoUrl,
                  alt: appName,
                  className: "w-full h-full object-contain rounded-xl"
                }
              ) }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { className: "text-2xl sm:text-3xl font-extrabold text-white tracking-tight drop-shadow-xs", children: appName }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs sm:text-sm text-white/90 mt-1 max-w-lg font-medium", children: t.aboutHeroTagline })
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-5 sm:p-6 space-y-3", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-primary/10 text-primary text-xs font-bold", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Sparkles, { className: "w-3.5 h-3.5" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.aboutAppBadge })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm sm:text-base text-foreground leading-relaxed", children: (t.aboutAppBody || "").replace("{appName}", appName) })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("h3", { className: "text-base sm:text-lg font-bold text-foreground flex items-center gap-2", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Info, { className: "w-5 h-5 text-primary" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.aboutInfoTitle })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs sm:text-sm", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-3.5 rounded-xl bg-muted/40 border border-border/70", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground", children: t.aboutAppNameLabel }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "font-bold text-foreground mt-0.5", children: appName })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-3.5 rounded-xl bg-muted/40 border border-border/70", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground", children: t.aboutVersionLabel }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { className: "font-bold font-mono text-foreground mt-0.5", dir: "ltr", children: [
                "v",
                appVersion
              ] })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-3.5 rounded-xl bg-muted/40 border border-border/70", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground", children: t.aboutPlatformLabel }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "font-bold text-foreground mt-0.5", children: t.aboutPlatformValue })
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "pt-2 border-t border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { className: "text-xs text-muted-foreground", children: [
              "© ",
              (/* @__PURE__ */ new Date()).getFullYear(),
              " ",
              appName,
              ". ",
              t.aboutAllRightsReserved
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              Link,
              {
                to: "/settings/contact",
                className: "inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline",
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(MessageCircle, { className: "w-4 h-4" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.settingsCardContactTitle })
                ]
              }
            )
          ] })
        ] })
      ]
    }
  );
}
export {
  About as default
};
