import React from "react";

const LOGO_URL = "/assets/app-logo-alpha.png";

/**
 * Minimal page-transition loader using ONLY the official reference logo
 * (/assets/app-logo-alpha.png) without vector redraws or text clutter.
 */
export default function PageTransitionLoader({ inline = false, exiting = false }) {
  return (
    <div
      className={
        inline
          ? "relative flex min-h-[60vh] w-full items-center justify-center overflow-hidden bg-transparent"
          : `fixed inset-0 z-[9998] flex items-center justify-center overflow-hidden bg-[#080D11] transition-opacity duration-300 ${
              exiting ? "opacity-0 pointer-events-none" : "opacity-100"
            }`
      }
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="DAR AL TAWHID"
    >
      <div
        className="pointer-events-none absolute h-52 w-52 rounded-full opacity-60 blur-2xl"
        style={{
          background:
            "radial-gradient(circle, rgba(8, 145, 178, 0.24) 0%, rgba(21, 94, 117, 0.14) 50%, transparent 75%)",
        }}
        aria-hidden="true"
      />
      <div className="relative z-10 flex h-32 w-32 items-center justify-center">
        <img
          src={LOGO_URL}
          alt="DAR AL TAWHID"
          className="h-full w-full object-contain select-none pointer-events-none drop-shadow-[0_16px_36px_rgba(0,0,0,0.55)]"
          width={1254}
          height={1254}
          draggable={false}
        />
      </div>
    </div>
  );
}