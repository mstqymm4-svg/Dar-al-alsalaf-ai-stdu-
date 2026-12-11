import { j as jsxRuntimeExports } from "./vendor-motion-Twd3POF1.js";
import { a as reactExports } from "./vendor-icons-DzZG1Lhe.js";
import { b as useT, bj as DarAlUloomSplash, B as Button } from "./index-CeqlJ7fh.js";
import "./vendor-firebase-eDa9uAq2.js";
function SplashPreview() {
  const t = useT();
  const [key, setKey] = reactExports.useState(0);
  const [stopped, setStopped] = reactExports.useState(false);
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "relative min-h-screen bg-[#080D11]", children: [
    !stopped && /* @__PURE__ */ jsxRuntimeExports.jsx(
      DarAlUloomSplash,
      {
        previewMode: true,
        onComplete: () => setKey((k) => k + 1)
      },
      key
    ),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "fixed bottom-6 left-1/2 z-[1000000000] flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/80 px-4 py-2 text-white shadow-lg border border-white/10", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs(
        Button,
        {
          size: "sm",
          variant: "secondary",
          onClick: () => {
            setStopped(false);
            setKey((k) => k + 1);
          },
          children: [
            "▶ ",
            t.splashRestartBtn
          ]
        }
      ),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(
        Button,
        {
          size: "sm",
          variant: "ghost",
          className: "text-white hover:text-white",
          onClick: () => setStopped(true),
          children: [
            "⏸ ",
            t.splashStopBtn
          ]
        }
      )
    ] })
  ] });
}
export {
  SplashPreview as default
};
