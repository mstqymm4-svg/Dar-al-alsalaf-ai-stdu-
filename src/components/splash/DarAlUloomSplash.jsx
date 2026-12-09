import React, { useEffect, useRef, useState } from "react";
import "./dalxLoader.css";

/**
 * DAR AL TAWHID — Precision 6-Stage Geometric Logo Assembly Splash Screen
 *
 * Uses precision SVG reveal masks over pixel-exact layers derived directly from
 * the official 1254×1254 reference logo (/assets/app-logo-alpha.png), ensuring
 * 100% geometric and chromatic fidelity across every stage:
 *
 * - Stage 1 (0–520ms):     Luxury #080D11 scene, architectural compass rings,
 *                          axial datum hairlines, and cyan geometric anchor nodes.
 * - Stage 2 (480–1480ms):  Outer "D" frame & original Islamic geometric star-lattice
 *                          progressive path sweep with dual traveling light beams.
 * - Stage 3 (1320–2250ms): Inner silver mihrab arch, 4 cyan/blue vertical columns,
 *                          L-shaped blue pillar, and 15 geometric squares assemble
 *                          in their exact coordinates with luminous edge tracing.
 * - Stage 4 (2150–2620ms): Crescent reveals at the mihrab apex with a soft cyan halo,
 *                          zero rotation, and zero shape distortion.
 * - Stage 5 (2580–2980ms): Construction blueprint lines dissolve; the complete original
 *                          reference logo image locks in with 100% pixel identity.
 * - Stage 6 (2980–3380ms): Brief steady hold followed by a smooth dimensional glide
 *                          transition into the Home page.
 */

const LAYER_ASSETS = {
  master: "/assets/app-logo-alpha.png",
  arch: "/assets/splash-layer-arch.png",
  lattice: "/assets/splash-layer-lattice.png",
  mihrab: "/assets/splash-layer-mihrab.png",
  pillars: "/assets/splash-layer-pillars.png",
  crescent: "/assets/splash-layer-crescent.png",
};

// Exact geometric anchor vertices in 1254×1254 coordinate space
const GEOMETRIC_ANCHOR_NODES = [
  { cx: 393, cy: 372, delay: "50ms" },   // D-arch top-left vertical stub base
  { cx: 393, cy: 140, delay: "95ms" },   // D-arch top-left corner
  { cx: 665, cy: 140, delay: "140ms" },  // D-arch upper curve tangent
  { cx: 1051, cy: 615, delay: "185ms" }, // D-arch rightmost curve apex
  { cx: 667, cy: 1088, delay: "230ms" }, // D-arch bottom terminal
  { cx: 649, cy: 394, delay: "160ms" },  // Mihrab spire apex / Crescent junction
  { cx: 462, cy: 995, delay: "200ms" },  // Mihrab left base
  { cx: 832, cy: 945, delay: "220ms" },  // Mihrab right base
  { cx: 363, cy: 735, delay: "175ms" },  // L-base top-left
  { cx: 363, cy: 1088, delay: "225ms" }, // L-base corner
  { cx: 625, cy: 1088, delay: "265ms" }, // L-base bottom-right terminal
];

// Exact pixel bounding boxes of the 15 left geometric squares in 1254×1254 space
const GEOMETRIC_SQUARES = [
  { x: 230, y: 345, w: 54, h: 60 },
  { x: 318, y: 410, w: 54, h: 61 },
  { x: 132, y: 429, w: 53, h: 61 },
  { x: 223, y: 480, w: 52, h: 59 },
  { x: 365, y: 499, w: 43, h: 49 },
  { x: 132, y: 527, w: 53, h: 58 },
  { x: 223, y: 568, w: 52, h: 58 },
  { x: 308, y: 567, w: 51, h: 57 },
  { x: 132, y: 620, w: 53, h: 59 },
  { x: 223, y: 662, w: 52, h: 58 },
  { x: 314, y: 662, w: 41, h: 46 },
  { x: 132, y: 716, w: 53, h: 57 },
  { x: 224, y: 758, w: 50, h: 55 },
  { x: 138, y: 821, w: 45, h: 48 },
  { x: 138, y: 909, w: 46, h: 51 },
];

// Precision paths in 1254×1254 coordinate space
const PATHS = {
  // Centerline of the Outer "D" Geometric Arch (extended slightly at ends for full unclipped sweep)
  dArchCenterline:
    "M 393,384 L 393,142 L 665,142 C 945,142 1052,360 1052,615 C 1052,885 915,1085 656,1095",
  // Outer metallic rim of the "D" Arch
  dArchOuterBorder:
    "M 332,374 L 332,78 L 665,78 C 985,78 1120,320 1120,615 C 1120,920 960,1145 667,1152",
  // Inner metallic rim of the "D" Arch
  dArchInnerBorder:
    "M 452,374 L 452,205 L 665,205 C 895,205 980,395 980,615 C 980,840 860,1015 667,1025",
  // Left & Right symmetric curves of the Inner Silver Mihrab Arch (base -> spire apex)
  mihrabLeftCurve:
    "M 462,1014 L 462,670 C 462,535 575,465 649,382",
  mihrabRightCurve:
    "M 832,964 L 832,670 C 832,535 723,465 649,382",
  // Left L-Shaped Blue Pillar centerline (butt-capped so it never bleeds into adjacent squares)
  lBaseCenterline:
    "M 363,734 L 363,1088 L 628,1088",
  // Left L-Shaped Blue Pillar outer contour guide
  lBaseContour:
    "M 307,734 L 419,734 L 419,1024 L 626,1024 L 626,1151 L 307,1151 Z",
  // Crescent left & right horn arcs (base -> horn tip)
  crescentLeftHorn:
    "M 649,398 C 606,398 580,352 600,294",
  crescentRightHorn:
    "M 649,398 C 692,398 718,352 698,294",
};

let activeSplashSessionLocked = false;

export default function DarAlUloomSplash({
  onComplete,
  previewMode = false,
}) {
  const [visible, setVisible] = useState(true);
  const [assetsReady, setAssetsReady] = useState(false);
  const [exiting, setExiting] = useState(false);

  const hasStartedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (hasStartedRef.current) return;
    if (!previewMode && activeSplashSessionLocked) return;

    hasStartedRef.current = true;
    if (!previewMode) {
      activeSplashSessionLocked = true;
    }

    let isCancelled = false;
    const timers = [];

    const schedule = (fn, delayMs) => {
      const id = window.setTimeout(() => {
        if (!isCancelled) fn();
      }, delayMs);
      timers.push(id);
      return id;
    };

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const startAssemblyTimeline = () => {
      if (isCancelled) return;
      setAssetsReady(true);

      // Full 6-stage assembly completes at ~2980ms, then holds briefly and glides out smoothly
      const exitStartMs = prefersReducedMotion ? 900 : previewMode ? 3250 : 2980;
      const completeMs = prefersReducedMotion ? 1250 : previewMode ? 3680 : 3380;

      // Stage 6: Smooth dimensional glide & fade transition into the Home page
      schedule(() => {
        setExiting(true);
      }, exitStartMs);

      schedule(() => {
        setVisible(false);
        activeSplashSessionLocked = false;
        if (typeof onCompleteRef.current === "function") {
          onCompleteRef.current();
        }
      }, completeMs);
    };

    // Preload all precision 1254×1254 geometric layers before starting the assembly timeline
    const urls = Object.values(LAYER_ASSETS);
    let loadedCount = 0;
    let preloadFinished = false;

    const finishPreload = () => {
      if (preloadFinished || isCancelled) return;
      preloadFinished = true;
      startAssemblyTimeline();
    };

    const images = urls.map((url) => {
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      const onDone = () => {
        loadedCount += 1;
        if (loadedCount >= urls.length) {
          finishPreload();
        }
      };
      if (img.complete && img.naturalWidth > 0) {
        onDone();
      } else {
        img.onload = onDone;
        img.onerror = onDone;
      }
      return img;
    });

    // Safe fallback timeout so the assembly starts promptly even on slow connections
    schedule(finishPreload, 260);

    return () => {
      isCancelled = true;
      images.forEach((img) => {
        img.onload = null;
        img.onerror = null;
      });
      timers.forEach((id) => window.clearTimeout(id));
      hasStartedRef.current = false;
      if (!previewMode) {
        activeSplashSessionLocked = false;
      }
    };
  }, [previewMode]);

  if (!visible) {
    return null;
  }

  return (
    <div
      className={`dalx-geo-splash ${exiting ? "dalx-geo-splash--exiting" : ""}`}
      role="status"
      aria-label="DAR AL TAWHID"
      aria-live="polite"
    >
      {/* Background & Ambient Lighting (#080D11, #155E75, #0891B2, #A5F3FC) */}
      <div className="dalx-geo-splash__bg" aria-hidden="true" />
      <div className="dalx-geo-splash__ambient" aria-hidden="true" />

      {/* Centered 1254×1254 Geometric Assembly Stage */}
      <div className="dalx-geo-splash__stage">
        {assetsReady && (
          <svg
            className="dalx-geo-splash__svg"
            viewBox="0 0 1254 1254"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <defs>
              {/* Traveling border light beam gradient */}
              <linearGradient id="dalxBeamGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#155E75" stopOpacity="0" />
                <stop offset="45%" stopColor="#0891B2" stopOpacity="0.92" />
                <stop offset="82%" stopColor="#A5F3FC" stopOpacity="1" />
                <stop offset="100%" stopColor="#A5F3FC" stopOpacity="0" />
              </linearGradient>

              {/* Soft radial glow behind the Crescent in Stage 4 */}
              <radialGradient id="dalxCrescentGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#A5F3FC" stopOpacity="0.62" />
                <stop offset="52%" stopColor="#0891B2" stopOpacity="0.26" />
                <stop offset="100%" stopColor="#080D11" stopOpacity="0" />
              </radialGradient>

              {/* STAGE 2 MASK A: Progressive sweep of the original Islamic geometric star-lattice */}
              <mask
                id="dalx-mask-lattice"
                maskUnits="userSpaceOnUse"
                x="0"
                y="0"
                width="1254"
                height="1254"
              >
                <path
                  className="dalx-mask-stroke-lattice"
                  d={PATHS.dArchCenterline}
                  pathLength="100"
                />
              </mask>

              {/* STAGE 2 MASK B: Progressive sweep of the full Outer "D" Geometric Arch */}
              <mask
                id="dalx-mask-arch"
                maskUnits="userSpaceOnUse"
                x="0"
                y="0"
                width="1254"
                height="1254"
              >
                <path
                  className="dalx-mask-stroke-arch"
                  d={PATHS.dArchCenterline}
                  pathLength="100"
                />
              </mask>

              {/* STAGE 3 MASK A: Progressive sweep of the Inner Silver Mihrab Arch */}
              <mask
                id="dalx-mask-mihrab"
                maskUnits="userSpaceOnUse"
                x="0"
                y="0"
                width="1254"
                height="1254"
              >
                <path
                  className="dalx-mask-stroke-mihrab"
                  d={PATHS.mihrabLeftCurve}
                  pathLength="100"
                />
                <path
                  className="dalx-mask-stroke-mihrab"
                  d={PATHS.mihrabRightCurve}
                  pathLength="100"
                />
              </mask>

              {/* STAGE 3 MASK B: Progressive sweep of the L-Base, 4 Inner Columns, and 15 Squares */}
              <mask
                id="dalx-mask-pillars"
                maskUnits="userSpaceOnUse"
                x="0"
                y="0"
                width="1254"
                height="1254"
              >
                {/* Left L-Shaped Blue Pillar */}
                <path
                  className="dalx-mask-stroke-lbase"
                  d={PATHS.lBaseCenterline}
                  pathLength="100"
                />
                {/* Column 1 (x = 503..550, y = 1026 -> 628) */}
                <path
                  className="dalx-mask-stroke-col"
                  style={{ "--col-delay": "1520ms" }}
                  d="M 526,1028 L 526,622"
                  pathLength="100"
                />
                {/* Column 2 (x = 563..616, y = 1026 -> 710) */}
                <path
                  className="dalx-mask-stroke-col"
                  style={{ "--col-delay": "1595ms" }}
                  d="M 590,1028 L 590,705"
                  pathLength="100"
                />
                {/* Column 3 (x = 682..732, y = 1024 -> 710) */}
                <path
                  className="dalx-mask-stroke-col"
                  style={{ "--col-delay": "1670ms" }}
                  d="M 707,1026 L 707,705"
                  pathLength="100"
                />
                {/* Column 4 (x = 743..790, y = 988 -> 628) */}
                <path
                  className="dalx-mask-stroke-col"
                  style={{ "--col-delay": "1745ms" }}
                  d="M 766,992 L 766,622"
                  pathLength="100"
                />
                {/* 15 Left Geometric Squares revealed in ordered top-to-bottom sequence with 3px bleed pad */}
                {GEOMETRIC_SQUARES.map((sq, idx) => (
                  <rect
                    key={idx}
                    className="dalx-mask-rect-square"
                    x={sq.x - 3}
                    y={sq.y - 3}
                    width={sq.w + 6}
                    height={sq.h + 6}
                    rx="5"
                    style={{ "--sq-delay": `${1540 + idx * 32}ms` }}
                  />
                ))}
              </mask>

              {/* STAGE 4 MASK: Progressive sweep of the Crescent in its exact position */}
              <mask
                id="dalx-mask-crescent"
                maskUnits="userSpaceOnUse"
                x="0"
                y="0"
                width="1254"
                height="1254"
              >
                <path
                  className="dalx-mask-stroke-crescent"
                  d={PATHS.crescentLeftHorn}
                  pathLength="100"
                />
                <path
                  className="dalx-mask-stroke-crescent"
                  d={PATHS.crescentRightHorn}
                  pathLength="100"
                />
              </mask>
            </defs>

            {/* ===============================================================
                STAGE 1: ARCHITECTURAL COMPASS & GEOMETRIC BLUEPRINT (0ms – 520ms)
                Automatically dissolves in Stage 5 (2580ms – 2960ms)
            =============================================================== */}
            <g className="dalx-geo-blueprint">
              {/* Architectural compass construction rings centered on D-arch & Mihrab geometry */}
              <circle
                className="dalx-geo-compass-ring"
                cx="649"
                cy="615"
                r="475"
                pathLength="100"
                style={{ "--guide-delay": "40ms" }}
              />
              <circle
                className="dalx-geo-compass-ring--inner"
                cx="649"
                cy="615"
                r="312"
                pathLength="100"
                style={{ "--guide-delay": "90ms" }}
              />
              <circle
                className="dalx-geo-compass-ring--inner"
                cx="649"
                cy="352"
                r="86"
                pathLength="100"
                style={{ "--guide-delay": "130ms" }}
              />

              {/* Axial geometric datum hairlines (Mihrab symmetry axis & D-arch horizon) */}
              <line
                className="dalx-geo-axis-line"
                x1="649"
                y1="56"
                x2="649"
                y2="1176"
              />
              <line
                className="dalx-geo-axis-line"
                x1="108"
                y1="615"
                x2="1146"
                y2="615"
              />
              <line
                className="dalx-geo-axis-line"
                x1="393"
                y1="64"
                x2="393"
                y2="1164"
              />

              {/* Outer & Inner D-Arch geometric guide paths */}
              <path
                className="dalx-geo-guide-line"
                style={{ "--guide-delay": "70ms" }}
                d={PATHS.dArchOuterBorder}
                pathLength="100"
              />
              <path
                className="dalx-geo-guide-line"
                style={{ "--guide-delay": "120ms" }}
                d={PATHS.dArchInnerBorder}
                pathLength="100"
              />
              {/* Inner Mihrab construction curves */}
              <path
                className="dalx-geo-guide-line--fine"
                style={{ "--guide-delay": "165ms" }}
                d={PATHS.mihrabLeftCurve}
                pathLength="100"
              />
              <path
                className="dalx-geo-guide-line--fine"
                style={{ "--guide-delay": "165ms" }}
                d={PATHS.mihrabRightCurve}
                pathLength="100"
              />
              {/* L-Base & Inner Column vertical alignment guides */}
              <path
                className="dalx-geo-guide-line--fine"
                style={{ "--guide-delay": "205ms" }}
                d={PATHS.lBaseContour}
                pathLength="100"
              />
              <path
                className="dalx-geo-guide-line--fine"
                style={{ "--guide-delay": "235ms" }}
                d="M 526,1024 L 526,630 M 590,1024 L 590,714 M 707,1020 L 707,714 M 766,985 L 766,630"
                pathLength="100"
              />

              {/* Fine wireframe outlines for the 15 geometric squares */}
              {GEOMETRIC_SQUARES.map((sq, idx) => (
                <rect
                  key={`guide-sq-${idx}`}
                  className="dalx-geo-square-guide"
                  x={sq.x + 1.5}
                  y={sq.y + 1.5}
                  width={sq.w - 3}
                  height={sq.h - 3}
                  rx="3"
                  style={{ "--sq-guide-delay": `${140 + idx * 16}ms` }}
                />
              ))}

              {/* Precision cyan light nodes at true geometric vertices */}
              {GEOMETRIC_ANCHOR_NODES.map((node, idx) => (
                <g key={idx}>
                  <circle
                    className="dalx-geo-node-halo"
                    cx={node.cx}
                    cy={node.cy}
                    r="12"
                    style={{ "--node-delay": node.delay }}
                  />
                  <circle
                    className="dalx-geo-node"
                    cx={node.cx}
                    cy={node.cy}
                    r="4.5"
                    style={{ "--node-delay": node.delay }}
                  />
                </g>
              ))}
            </g>

            {/* ===============================================================
                STAGE 2: OUTER "D" GEOMETRIC FRAME & ISLAMIC STAR LATTICE
            =============================================================== */}
            {/* 2A. Original Islamic star-lattice lines trace ahead along the D-arch */}
            <image
              href={LAYER_ASSETS.lattice}
              x="0"
              y="0"
              width="1254"
              height="1254"
              mask="url(#dalx-mask-lattice)"
            />

            {/* 2B. Full Outer "D" Arch reveals along the exact same trajectory */}
            <image
              href={LAYER_ASSETS.arch}
              x="0"
              y="0"
              width="1254"
              height="1254"
              mask="url(#dalx-mask-arch)"
            />

            {/* 2C. Traveling light beam gliding along the outer & inner borders of the D-arch */}
            <path
              className="dalx-arch-light-beam"
              d={PATHS.dArchOuterBorder}
              pathLength="100"
            />
            <path
              className="dalx-arch-light-beam"
              d={PATHS.dArchInnerBorder}
              pathLength="100"
            />

            {/* ===============================================================
                STAGE 3: INNER STRUCTURE (MIHRAB ARCH, 4 COLUMNS, L-BASE, SQUARES)
            =============================================================== */}
            {/* 3A. Inner Silver Mihrab Arch */}
            <image
              href={LAYER_ASSETS.mihrab}
              x="0"
              y="0"
              width="1254"
              height="1254"
              mask="url(#dalx-mask-mihrab)"
            />
            <path
              className="dalx-mihrab-light-beam"
              d={PATHS.mihrabLeftCurve}
              pathLength="100"
            />
            <path
              className="dalx-mihrab-light-beam"
              d={PATHS.mihrabRightCurve}
              pathLength="100"
            />

            {/* 3B. 4 Cyan/Blue Vertical Columns, Left L-Base & 15 Geometric Squares */}
            <image
              href={LAYER_ASSETS.pillars}
              x="0"
              y="0"
              width="1254"
              height="1254"
              mask="url(#dalx-mask-pillars)"
            />
            {/* Luminous edge-trace pulse along the L-Base as it locks in */}
            <path
              className="dalx-lbase-light-beam"
              d={PATHS.lBaseContour}
              pathLength="100"
            />

            {/* ===============================================================
                STAGE 4: CRESCENT EMERGENCE WITH SOFT AMBIENT HALO
            =============================================================== */}
            <circle
              className="dalx-crescent-soft-glow"
              cx="649"
              cy="352"
              r="96"
              fill="url(#dalxCrescentGlow)"
            />
            <image
              href={LAYER_ASSETS.crescent}
              x="0"
              y="0"
              width="1254"
              height="1254"
              mask="url(#dalx-mask-crescent)"
            />

            {/* ===============================================================
                STAGE 5: UNIFIED ORIGINAL REFERENCE LOGO LOCK-IN (100% IDENTICAL)
            =============================================================== */}
            <image
              className="dalx-master-logo-final"
              href={LAYER_ASSETS.master}
              x="0"
              y="0"
              width="1254"
              height="1254"
            />
          </svg>
        )}
      </div>
    </div>
  );
}