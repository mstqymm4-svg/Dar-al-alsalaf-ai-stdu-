import { j as jsxRuntimeExports } from "./vendor-motion-Twd3POF1.js";
import { a as reactExports } from "./vendor-icons-DzZG1Lhe.js";
const LOGO_URL = "/assets/app-logo-alpha.png";
function PageTransitionLoader({ inline = false, exiting = false }) {
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "div",
    {
      className: inline ? "relative flex min-h-[60vh] w-full items-center justify-center overflow-hidden bg-transparent" : `fixed inset-0 z-[9998] flex items-center justify-center overflow-hidden bg-[#080D11] transition-opacity duration-300 ${exiting ? "opacity-0 pointer-events-none" : "opacity-100"}`,
      role: "status",
      "aria-busy": "true",
      "aria-live": "polite",
      "aria-label": "DAR AL TAWHID",
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          "div",
          {
            className: "pointer-events-none absolute h-52 w-52 rounded-full opacity-60 blur-2xl",
            style: {
              background: "radial-gradient(circle, rgba(8, 145, 178, 0.24) 0%, rgba(21, 94, 117, 0.14) 50%, transparent 75%)"
            },
            "aria-hidden": "true"
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "relative z-10 flex h-32 w-32 items-center justify-center", children: /* @__PURE__ */ jsxRuntimeExports.jsx(
          "img",
          {
            src: LOGO_URL,
            alt: "DAR AL TAWHID",
            className: "h-full w-full object-contain select-none pointer-events-none drop-shadow-[0_16px_36px_rgba(0,0,0,0.55)]",
            width: 1254,
            height: 1254,
            draggable: false
          }
        ) })
      ]
    }
  );
}
function PageLogoLoader({ overlay = false, delay = 120 }) {
  const [show, setShow] = reactExports.useState(delay === 0);
  reactExports.useEffect(() => {
    if (delay === 0) return;
    const t = setTimeout(() => setShow(true), delay);
    return () => clearTimeout(t);
  }, [delay]);
  if (!show) return /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "min-h-[60vh] w-full bg-background" });
  return /* @__PURE__ */ jsxRuntimeExports.jsx(PageTransitionLoader, { inline: !overlay });
}
export {
  PageLogoLoader as P
};
