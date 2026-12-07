import React, { useEffect, useState } from "react";

const LOGO_URL = "/assets/app-logo-alpha.png";

/**
 * Minimal static logo loader using ONLY the official reference logo
 * (/assets/app-logo-alpha.png) on #080D11 without titles or progress bars.
 */
export default function LogoLoader({ isLoading = true, size = 132 }) {
  const [visible, setVisible] = useState(isLoading);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (isLoading) {
      setVisible(true);
      setClosing(false);
    } else {
      setClosing(true);
      const timer = setTimeout(() => {
        setVisible(false);
      }, 320);
      return () => clearTimeout(timer);
    }
  }, [isLoading]);

  if (!visible) return null;

  return (
    <div
      className={`fixed inset-0 z-[999999] flex items-center justify-center overflow-hidden bg-[#080D11] transition-opacity duration-300 ${
        closing ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
      role="status"
      aria-label="DAR AL TAWHID"
    >
      <div
        className="pointer-events-none absolute h-60 w-60 rounded-full opacity-65 blur-2xl"
        style={{
          background:
            "radial-gradient(circle, rgba(8, 145, 178, 0.24) 0%, rgba(21, 94, 117, 0.15) 50%, transparent 75%)",
        }}
        aria-hidden="true"
      />
      <div
        className="relative z-10 flex items-center justify-center"
        style={{ width: `${size}px`, height: `${size}px` }}
      >
        <img
          src={LOGO_URL}
          alt="DAR AL TAWHID"
          className="h-full w-full object-contain select-none pointer-events-none drop-shadow-[0_18px_40px_rgba(0,0,0,0.6)]"
          width={1254}
          height={1254}
          draggable={false}
        />
      </div>
    </div>
  );
}