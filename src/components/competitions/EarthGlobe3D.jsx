import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RefreshCw } from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  PALESTINE_DETAIL_BOUNDS,
  buildDarkGlobeBaseTexture,
  buildGeoBordersGeometry,
  buildPalestineDetailMaskTexture,
  drawCountryHighlightLayer,
  findCountryAtLngLat,
  findCountryForVenue,
  getCountryFocusLatLng,
  latLngToVector3,
  prepareWorldData,
  vector3ToLngLat,
} from "./earthTextures";

const GLOBE_RADIUS = 1.65;
const DEFAULT_LAT = 24;
const DEFAULT_LNG = 45;
const DEFAULT_DIST = 4.65;

function resolvePublicAsset(path) {
  const base = import.meta.env?.BASE_URL || "/";
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return `${normalizedBase}${String(path).replace(/^\/+/, "")}`;
}

function isValidTopology(data) {
  return Boolean(
    data &&
      typeof data === "object" &&
      data.type === "Topology" &&
      data.objects &&
      data.objects.land &&
      data.objects.countries
  );
}

async function fetchTopologyJson(url, signal) {
  const res = await fetch(url, {
    signal,
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} while loading ${url}`);
  }
  const text = await res.text();
  if (!text || text.trimStart().startsWith("<")) {
    throw new Error(`Invalid non-JSON response from ${url}`);
  }
  const data = JSON.parse(text);
  if (!isValidTopology(data)) {
    throw new Error(`Invalid TopoJSON payload from ${url}`);
  }
  return data;
}

async function loadWorldTopology(signal, preferCompact = false) {
  const urls = preferCompact
    ? [
        resolvePublicAsset("assets/world-countries-110m.json"),
        resolvePublicAsset("assets/world-countries-50m.json"),
      ]
    : [
        resolvePublicAsset("assets/world-countries-50m.json"),
        resolvePublicAsset("assets/world-countries-110m.json"),
      ];

  let lastError = null;
  for (const url of urls) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    try {
      return await fetchTopologyJson(url, signal);
    } catch (err) {
      if (err?.name === "AbortError") throw err;
      lastError = err;
    }
  }
  throw lastError || new Error("Unable to load world map topology");
}

function detectSoftwareWebGL() {
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2") || probe.getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

const GLOBE_VERTEX_SHADER = `
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying vec3 vSphereDir;
  void main() {
    vUv = uv;
    vSphereDir = normalize(position);
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const GLOBE_FRAGMENT_SHADER = `
  uniform sampler2D uBaseMap;
  uniform sampler2D uHighlightMap;
  uniform sampler2D uPsMaskMap;
  uniform vec4 uPsBounds;
  uniform float uHasMap;
  uniform float uHasPsMask;
  uniform float uHighlightFade;
  uniform float uShowPsFlag;

  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying vec3 vSphereDir;

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = max(dot(N, V), 0.0);

    // Subtle soft white rim illumination around the globe perimeter (in linear space)
    float rimSoft = pow(1.0 - ndv, 3.8);
    float rimEdge = pow(1.0 - ndv, 7.5);
    vec3 rimGlow = vec3(1.0) * (rimSoft * 0.045 + rimEdge * 0.14);

    // Spherical coordinates matching vector3ToLngLat()
    vec3 dir = normalize(vSphereDir);
    float latRad = asin(clamp(dir.y, -1.0, 1.0));
    float lngRad = atan(dir.z, -dir.x);
    float thetaDeg = degrees(lngRad);
    if (thetaDeg < 0.0) thetaDeg += 360.0;
    float lngDeg = thetaDeg - 180.0;
    float latDeg = degrees(latRad);

    // Unconditional screen-space derivatives (prevents 2x2 quad artifacts on conditional branches)
    float latDegFw = max(fwidth(latDeg), 0.0012);
    float lngDegFw = max(fwidth(lngDeg), 0.0012);

    // Crisp anti-aliased blue (#168BFF) latitude & longitude grid (oceans ONLY — never inside countries)
    float latWave = abs(sin(latRad * 12.0));
    float lngWave = abs(sin(lngRad * 12.0));
    float latFw = min(max(fwidth(latWave), 1e-4), 0.15);
    float lngFw = min(max(fwidth(lngWave), 1e-4), 0.15);

    float latLine = 1.0 - smoothstep(latFw * 0.35, latFw * 1.4, latWave);
    float lngLine = 1.0 - smoothstep(lngFw * 0.35, lngFw * 1.4, lngWave);

    float absLatDeg = abs(latDeg);
    latLine *= step(absLatDeg, 78.0);
    lngLine *= smoothstep(86.0, 70.0, absLatDeg);
    float gridMask = max(latLine, lngLine);

    // Exact #168BFF converted from sRGB to linear
    vec3 gridBlueLin = pow(vec3(0.086, 0.545, 1.0), vec3(2.2));

    if (uHasMap < 0.5) {
      vec3 baseLoading = mix(vec3(0.003), gridBlueLin, gridMask * 0.45);
      gl_FragColor = vec4(baseLoading + rimGlow, 1.0);
      #include <colorspace_fragment>
      return;
    }

    vec3 baseCol = texture2D(uBaseMap, vUv).rgb;
    vec4 hl = texture2D(uHighlightMap, vUv);

    // Sample ultra-HD regional mask for unified Palestine (~560 px/deg — zero blur at any zoom)
    vec2 psUv = vec2(
      (lngDeg - uPsBounds.x) / (uPsBounds.z - uPsBounds.x),
      (latDeg - uPsBounds.y) / (uPsBounds.w - uPsBounds.y)
    );
    vec3 psData = texture2D(uPsMaskMap, clamp(psUv, 0.0, 1.0)).rgb;
    float inPsBox =
      step(uPsBounds.x, lngDeg) * step(lngDeg, uPsBounds.z) *
      step(uPsBounds.y, latDeg) * step(latDeg, uPsBounds.w) *
      step(0.5, uHasPsMask);
    float psPixFw = min(max(fwidth(psData.r), 0.012), 0.25);
    float psFill = smoothstep(0.5 - psPixFw, 0.5 + psPixFw, psData.r) * inPsBox;
    float psInnerHalo = psData.g * psFill;
    float psInnerEdge = smoothstep(0.22, 0.68, psData.b) * psFill;

    // Strict ocean mask (#030303 ocean -> linear ~0.0009 vs #1c1c1c+ land -> linear >= 0.0115)
    float isOcean = 1.0 - smoothstep(0.0012, 0.0036, baseCol.r);
    isOcean *= (1.0 - smoothstep(0.2, 0.75, psFill));

    // Gentle spherical depth shading keeping continents dark charcoal (#202020) and oceans deep black
    float sphereShade = 0.88 + 0.18 * pow(ndv, 0.7);
    vec3 color = baseCol * sphereShade;

    // Keep unselected unified Palestine ultra-sharp dark charcoal (#232323) at deep zoom
    if (psFill > 0.01) {
      vec3 psDark = vec3(0.0165) * sphereShade;
      color = mix(color, psDark, psFill * 0.75);
    }

    // Smoothly blend competition turquoise (#155E75) & clicked country highlight
    float hlAlpha = clamp(hl.a * uHighlightFade, 0.0, 1.0);
    color = mix(color, hl.rgb * (0.98 + 0.22 * ndv), hlAlpha);

    // Resolution-independent GLSL Palestinian flag ONLY when unified Palestine is clicked
    float flagMask = 0.0;
    if (uShowPsFlag > 0.005 && psFill > 0.005) {
      float fy = clamp((33.433 - latDeg) / (33.433 - 29.478), 0.0, 1.0);
      float fx = clamp((lngDeg - 34.198) / (35.912 - 34.198), 0.0, 1.0);

      float fyFw = min(max(latDegFw / (33.433 - 29.478), 0.0004), 0.025);
      float fxFw = min(max(lngDegFw / (35.912 - 34.198), 0.0006), 0.03);

      float isBlackBand = 1.0 - smoothstep(0.3333 - fyFw, 0.3333 + fyFw, fy);
      float isWhiteBand =
        smoothstep(0.3333 - fyFw, 0.3333 + fyFw, fy) *
        (1.0 - smoothstep(0.6667 - fyFw, 0.6667 + fyFw, fy));
      float isGreenBand = smoothstep(0.6667 - fyFw, 0.6667 + fyFw, fy);

      // Symmetrical hoist chevron cleanly aligned to unified Palestine's western coastline
      float triEdge = fy < 0.5
        ? 0.50
        : mix(0.50, 0.34, clamp((fy - 0.5) * 2.0, 0.0, 1.0));
      float triDist = fx - triEdge;
      float triFw = min(max(fxFw + fyFw * 0.35, 0.0008), 0.03);
      float isRedTri = 1.0 - smoothstep(-triFw, triFw, triDist);

      vec3 colBlack = pow(vec3(0.11, 0.11, 0.135), vec3(2.2));
      vec3 colWhite = pow(vec3(0.97, 0.98, 0.99), vec3(2.2));
      vec3 colGreen = pow(vec3(0.0, 0.53, 0.27), vec3(2.2));
      vec3 colRed = pow(vec3(0.86, 0.08, 0.17), vec3(2.2));

      vec3 flagCol = colBlack * isBlackBand + colWhite * isWhiteBand + colGreen * isGreenBand;
      flagCol = mix(flagCol, colRed, isRedTri);
      // Continuous luminous white perimeter frame uniting all of Palestine seamlessly
      flagCol = mix(flagCol, vec3(0.96), clamp(psInnerEdge * 0.94 + psInnerHalo * 0.2, 0.0, 1.0));

      flagMask = clamp(psFill * uShowPsFlag, 0.0, 1.0);
      color = mix(color, flagCol * (0.98 + 0.12 * ndv), flagMask);
    }

    // Render blue latitude & longitude lines STRICTLY over oceans — zero overlap inside countries
    float anyActiveMask = max(hlAlpha, flagMask);
    float oceanGrid = gridMask * isOcean * (1.0 - smoothstep(0.01, 0.06, anyActiveMask));
    color = mix(color, gridBlueLin, oceanGrid * 0.52);

    // Subtle white perimeter light
    color += rimGlow * (1.0 - anyActiveMask * 0.35);

    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

export default function EarthGlobe3D({
  venues = [],
  selectedId = null,
  onSelectVenue,
  autoRotate = false,
}) {
  const t = useT() || {};
  const mountRef = useRef(null);
  const controlsRef = useRef(null);
  const cameraRef = useRef(null);
  const focusGoalRef = useRef(null);
  const requestRenderRef = useRef(() => {});
  const isSoftwareGlRef = useRef(false);
  const onSelectRef = useRef(onSelectVenue);
  const venuesRef = useRef(venues);
  const worldRef = useRef(null);
  const highlightCanvasRef = useRef(null);
  const highlightTexRef = useRef(null);
  const psMaskTexRef = useRef(null);
  const earthMatRef = useRef(null);
  const highlightBordersGroupRef = useRef(null);
  const selectedBorderMatRef = useRef(null);
  const highlightFadeRef = useRef(0);
  const psFlagSelectedRef = useRef(false);
  const lastHighlightSigRef = useRef("");
  const loadMapRef = useRef(() => {});

  const [webglError, setWebglError] = useState(false);
  const [mapError, setMapError] = useState(false);
  const [selectedCountryId, setSelectedCountryId] = useState(null);
  const [sceneKey, setSceneKey] = useState(0);

  useEffect(() => {
    onSelectRef.current = onSelectVenue;
  }, [onSelectVenue]);

  useEffect(() => {
    venuesRef.current = venues;
  }, [venues]);

  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate = Boolean(autoRotate && !isSoftwareGlRef.current);
      requestRenderRef.current();
    }
  }, [autoRotate]);

  // Helper to refresh turquoise highlight layer, GLSL Palestine flag & crisp 3D vector borders
  const updateCountryHighlights = useRef((compIds, selId, animateFade = true) => {
    const world = worldRef.current;
    const hlCanvas = highlightCanvasRef.current;
    const hlTex = highlightTexRef.current;
    const borderGroup = highlightBordersGroupRef.current;
    if (!world || !hlCanvas || !hlTex || !borderGroup) return;

    const sig = `${selId || ""}|${compIds ? [...compIds].sort().join(",") : ""}`;
    if (sig === lastHighlightSigRef.current && borderGroup.children.length > 0) {
      requestRenderRef.current();
      return;
    }
    lastHighlightSigRef.current = sig;

    drawCountryHighlightLayer(hlCanvas, world.countries, compIds, selId);
    hlTex.needsUpdate = true;

    // Clear previous turquoise 3D vector border meshes
    while (borderGroup.children.length > 0) {
      const child = borderGroup.children[0];
      child.geometry?.dispose();
      child.material?.dispose();
      borderGroup.remove(child);
    }
    selectedBorderMatRef.current = null;

    // 1) Crisp glowing turquoise vector borders for available-competition countries
    if (compIds && compIds.size > 0) {
      const compFeatures = world.countries
        .filter((c) => compIds.has(c.id) && c.id !== selId)
        .map((c) => c.feature);
      if (compFeatures.length > 0) {
        const compGeo = buildGeoBordersGeometry(
          { type: "FeatureCollection", features: compFeatures },
          GLOBE_RADIUS * 1.0018
        );
        const compMat = new THREE.LineBasicMaterial({
          color: 0x22d3ee,
          transparent: true,
          opacity: 0.82,
          depthWrite: false,
        });
        const compLines = new THREE.LineSegments(compGeo, compMat);
        compLines.renderOrder = 3;
        borderGroup.add(compLines);
      }
    }

    // 2) Luminous border strictly along the clicked/selected country
    let isSelPalestine = false;
    if (selId) {
      const sel = world.countries.find((c) => c.id === selId);
      if (sel) {
        isSelPalestine = Boolean(sel.isPalestine);
        const selGeo = buildGeoBordersGeometry(sel.feature, GLOBE_RADIUS * 1.0014);
        const selMat = new THREE.LineBasicMaterial({
          color: isSelPalestine ? 0xffffff : 0x7deaff,
          transparent: true,
          opacity: animateFade ? 0.2 : 1.0,
          depthWrite: false,
        });
        const selLines = new THREE.LineSegments(selGeo, selMat);
        selLines.renderOrder = 4;
        selectedBorderMatRef.current = selMat;
        borderGroup.add(selLines);
      }
    }

    psFlagSelectedRef.current = isSelPalestine;
    highlightFadeRef.current = animateFade ? 0.15 : 1.0;
    if (earthMatRef.current) {
      earthMatRef.current.uniforms.uHighlightFade.value = highlightFadeRef.current;
      earthMatRef.current.uniforms.uShowPsFlag.value = isSelPalestine
        ? highlightFadeRef.current
        : 0.0;
    }
    requestRenderRef.current();
  });

  // Sync country highlights whenever real DB venues or selected competition/country changes
  const refreshHighlights = () => {
    const world = worldRef.current;
    if (!world) return;
    const compIds = new Set();
    let matchedSelectedCountryId = selectedCountryId;

    for (const v of venues) {
      if (!v) continue;
      const country = findCountryForVenue(world.countries, v);
      if (!country) continue;
      if (v.available) {
        compIds.add(country.id);
      }
      if (selectedId && v.competitionId === selectedId) {
        matchedSelectedCountryId = country.id;
      }
    }

    updateCountryHighlights.current(compIds, matchedSelectedCountryId, true);
  };

  useEffect(() => {
    refreshHighlights();
  }, [venues, selectedId, selectedCountryId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Smooth fly-to when parent selects a competition venue
  useEffect(() => {
    if (!selectedId) return;
    const match = venues.find((v) => v.competitionId === selectedId);
    if (!match) return;
    const lat = Number(match.lat);
    const lng = Number(match.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const targetDist = Math.max(
      2.9,
      Math.min(cameraRef.current?.position.length() || 3.7, 3.7)
    );
    focusGoalRef.current = latLngToVector3(lat, lng, targetDist);
    requestRenderRef.current();
  }, [selectedId, venues]);

  // One-time WebGL setup — pure black minimalist digital globe ONLY
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer;
    let scene;
    let camera;
    let controls;
    let baseTexture = null;
    let highlightTex = null;
    let frameId = 0;
    let disposed = false;
    let abortCtrl = null;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 480;
    const isSoftwareGl = detectSoftwareWebGL();
    isSoftwareGlRef.current = isSoftwareGl;

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: "high-performance",
        alpha: false,
      });
    } catch (err) {
      console.error("[EarthGlobe3D] WebGL initialization failed:", err);
      setWebglError(true);
      return;
    }

    setWebglError(false);
    setMapError(false);

    const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const onContextLost = (e) => {
      e.preventDefault();
      if (!disposed) setWebglError(true);
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);

    camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 50);
    camera.position.copy(latLngToVector3(DEFAULT_LAT, DEFAULT_LNG, DEFAULT_DIST));
    cameraRef.current = camera;

    controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.rotateSpeed = 0.58;
    controls.zoomSpeed = 0.78;
    controls.minDistance = 1.76;
    controls.maxDistance = 7.2;
    controls.autoRotate = Boolean(autoRotate && !isSoftwareGl);
    controls.autoRotateSpeed = 0.28;
    controlsRef.current = controls;

    // 1) Main sphere (balanced geometry — crisp borders render in vector LineSegments & GLSL mask)
    const earthGeo = new THREE.SphereGeometry(
      GLOBE_RADIUS,
      isSoftwareGl ? 64 : 144,
      isSoftwareGl ? 48 : 96
    );

    const maxTex = renderer.capabilities.maxTextureSize || 2048;
    const hasLargeRam =
      typeof navigator !== "undefined" ? (navigator.deviceMemory || 4) >= 4 : true;
    const use4K =
      !isSoftwareGl && window.innerWidth >= 900 && maxTex >= 4096 && hasLargeRam;
    const fixedTexW = use4K ? 4096 : maxTex >= 2048 ? 2048 : 1024;
    const fixedTexH = fixedTexW / 2;
    const maxAniso = renderer.capabilities.getMaxAnisotropy?.() || 1;

    // Allocate highlight CanvasTexture at FINAL immutable dimensions (prevents WebGL2 texStorage2D errors)
    const hlCanvas = document.createElement("canvas");
    hlCanvas.width = fixedTexW;
    hlCanvas.height = fixedTexH;
    highlightCanvasRef.current = hlCanvas;

    highlightTex = new THREE.CanvasTexture(hlCanvas);
    highlightTex.colorSpace = THREE.SRGBColorSpace;
    // Disable mipmaps so border highlights NEVER bleed onto adjacent countries
    highlightTex.generateMipmaps = false;
    highlightTex.minFilter = THREE.LinearFilter;
    highlightTex.magFilter = THREE.LinearFilter;
    highlightTex.anisotropy = Math.max(1, Math.min(16, maxAniso));
    highlightTexRef.current = highlightTex;

    const earthMat = new THREE.ShaderMaterial({
      uniforms: {
        uBaseMap: { value: null },
        uHighlightMap: { value: highlightTex },
        uPsMaskMap: { value: null },
        uPsBounds: {
          value: new THREE.Vector4(
            PALESTINE_DETAIL_BOUNDS.minLng,
            PALESTINE_DETAIL_BOUNDS.minLat,
            PALESTINE_DETAIL_BOUNDS.maxLng,
            PALESTINE_DETAIL_BOUNDS.maxLat
          ),
        },
        uHasMap: { value: 0.0 },
        uHasPsMask: { value: 0.0 },
        uHighlightFade: { value: 1.0 },
        uShowPsFlag: { value: 0.0 },
      },
      vertexShader: GLOBE_VERTEX_SHADER,
      fragmentShader: GLOBE_FRAGMENT_SHADER,
    });
    earthMatRef.current = earthMat;

    const earthMesh = new THREE.Mesh(earthGeo, earthMat);
    earthMesh.renderOrder = 0;
    scene.add(earthMesh);

    // 2) Crisp white country borders vector layer group (populated once TopoJSON loads)
    const bordersGroup = new THREE.Group();
    scene.add(bordersGroup);

    // 3) Turquoise country highlight borders group
    const highlightBordersGroup = new THREE.Group();
    highlightBordersGroupRef.current = highlightBordersGroup;
    scene.add(highlightBordersGroup);

    // 5) Subtle soft white outer rim illumination around the globe perimeter
    const rimGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.065, 64, 48);
    const rimMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          float ndv = dot(normalize(vNormal), normalize(vViewPos));
          float t = clamp(-ndv * 2.1, 0.0, 1.0);
          float alpha = pow(t, 3.8) * 0.32;
          gl_FragColor = vec4(1.0, 1.0, 1.0, alpha);
        }
      `,
    });
    scene.add(new THREE.Mesh(rimGeo, rimMat));

    // Coalesced render loop with offscreen/hidden-tab pause & software-WebGL pacing
    let renderBusy = false;
    let renderDirty = false;
    let keepAnimating = false;
    let isInViewport = true;
    let isPageVisible = typeof document !== "undefined" ? !document.hidden : true;

    const afterDraw = (cb) => {
      try {
        const gl = renderer.getContext();
        if (typeof gl.fenceSync === "function") {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          const poll = () => {
            if (disposed) {
              if (sync) gl.deleteSync(sync);
              return;
            }
            const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
            if (state === gl.UNSIGNALED) {
              frameId = window.setTimeout(poll, 5);
            } else {
              if (sync) gl.deleteSync(sync);
              frameId = window.setTimeout(cb, 80);
            }
          };
          frameId = window.setTimeout(poll, 5);
          return;
        }
      } catch {
        // Fallback timer below
      }
      frameId = window.setTimeout(cb, 80);
    };

    const requestRender = () => {
      if (disposed || !isInViewport || !isPageVisible) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed || !isInViewport || !isPageVisible) {
          renderBusy = false;
          return;
        }
        renderDirty = false;
        keepAnimating = false;

        // Smooth camera focus transition
        if (focusGoalRef.current) {
          camera.position.lerp(focusGoalRef.current, isSoftwareGl ? 1 : 0.09);
          camera.position.setLength(
            THREE.MathUtils.clamp(
              camera.position.length(),
              controls.minDistance,
              controls.maxDistance
            )
          );
          if (camera.position.distanceTo(focusGoalRef.current) < 0.02) {
            focusGoalRef.current = null;
          } else {
            keepAnimating = true;
          }
        }

        // Smooth country highlight & Palestinian flag fade-in
        if (highlightFadeRef.current < 1.0) {
          highlightFadeRef.current = Math.min(
            1.0,
            highlightFadeRef.current + (isSoftwareGl ? 1.0 : 0.1)
          );
          earthMat.uniforms.uHighlightFade.value = highlightFadeRef.current;
          earthMat.uniforms.uShowPsFlag.value = psFlagSelectedRef.current
            ? highlightFadeRef.current
            : 0.0;
          if (selectedBorderMatRef.current) {
            selectedBorderMatRef.current.opacity = 0.98 * highlightFadeRef.current;
          }
          if (highlightFadeRef.current < 1.0) keepAnimating = true;
        }

        if (controls.update()) keepAnimating = true;
        if (controls.autoRotate) keepAnimating = true;

        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || keepAnimating)) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };
    requestRenderRef.current = requestRender;

    let isDragging = false;
    const onControlStart = () => {
      isDragging = true;
      focusGoalRef.current = null;
    };
    const onControlEnd = () => {
      isDragging = false;
    };
    controls.addEventListener("change", requestRender);
    controls.addEventListener("start", onControlStart);
    controls.addEventListener("end", onControlEnd);

    // Load Natural Earth TopoJSON & build crisp monochrome base + white vector borders + ultra-HD Palestine mask
    const loadMap = async () => {
      if (abortCtrl) abortCtrl.abort();
      abortCtrl = new AbortController();
      const localCtrl = abortCtrl;
      setMapError(false);

      try {
        const topology = await loadWorldTopology(localCtrl.signal, false);
        if (disposed || localCtrl.signal.aborted) return;

        const world = prepareWorldData(topology);
        worldRef.current = world;

        const built = buildDarkGlobeBaseTexture(
          world.landGeo,
          world.countries,
          world.countriesMeshGeo,
          fixedTexW,
          fixedTexH,
          maxAniso
        );
        if (disposed || localCtrl.signal.aborted) {
          built.baseMap.dispose();
          return;
        }

        const psEntry = world.countries.find((c) => c.isPalestine);
        const psMaskTex = buildPalestineDetailMaskTexture(psEntry, maxAniso);
        if (disposed || localCtrl.signal.aborted) {
          built.baseMap.dispose();
          psMaskTex?.dispose();
          return;
        }

        baseTexture?.dispose();
        baseTexture = built.baseMap;
        earthMat.uniforms.uBaseMap.value = baseTexture;
        earthMat.uniforms.uHasMap.value = 1.0;

        psMaskTexRef.current?.dispose();
        psMaskTexRef.current = psMaskTex;
        if (psMaskTex) {
          earthMat.uniforms.uPsMaskMap.value = psMaskTex;
          earthMat.uniforms.uHasPsMask.value = 1.0;
        }

        // Rebuild crisp pure-white subdivided 3D country borders (#FFFFFF)
        while (bordersGroup.children.length > 0) {
          const child = bordersGroup.children[0];
          child.geometry?.dispose();
          child.material?.dispose();
          bordersGroup.remove(child);
        }
        const bordersGeo = buildGeoBordersGeometry(
          world.countriesMeshGeo,
          GLOBE_RADIUS * 1.0008
        );
        const bordersMat = new THREE.LineBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
        });
        const whiteBorders = new THREE.LineSegments(bordersGeo, bordersMat);
        whiteBorders.renderOrder = 2;
        bordersGroup.add(whiteBorders);

        // Initial highlight pass from real DB venues
        const compIds = new Set();
        let initialSel = null;
        for (const v of venuesRef.current || []) {
          const country = findCountryForVenue(world.countries, v);
          if (!country) continue;
          if (v.available) compIds.add(country.id);
          if (selectedId && v.competitionId === selectedId) initialSel = country.id;
        }
        lastHighlightSigRef.current = "";
        updateCountryHighlights.current(compIds, initialSel, false);
        requestRender();
      } catch (err) {
        if (err?.name === "AbortError" || disposed) return;
        console.error("[EarthGlobe3D] Failed to load world map:", err);
        setMapError(true);
        requestRender();
      }
    };
    loadMapRef.current = loadMap;

    requestRender();
    loadMap();

    // Pointer interaction: O(1) analytic ray-sphere hit test + throttled hover
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const globeSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), GLOBE_RADIUS);
    const hitPoint = new THREE.Vector3();
    let downX = 0;
    let downY = 0;
    let lastTapTime = 0;
    let lastHoverTime = 0;
    let lastCursor = "grab";

    const getEarthHit = (e) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.ray.intersectSphere(globeSphere, hitPoint);
      return hit || null;
    };

    const onPointerDown = (e) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;

      // Double-click / double-tap smoothly resets view angle without adding any UI button
      const now = Date.now();
      if (now - lastTapTime < 280) {
        lastTapTime = 0;
        focusGoalRef.current = latLngToVector3(DEFAULT_LAT, DEFAULT_LNG, DEFAULT_DIST);
        requestRender();
        return;
      }
      lastTapTime = now;

      const world = worldRef.current;
      if (!world) return;
      const hitPt = getEarthHit(e);
      if (!hitPt) {
        setSelectedCountryId(null);
        if (onSelectRef.current) onSelectRef.current(null);
        return;
      }

      const [lng, lat] = vector3ToLngLat(hitPt);
      const hitCountry = findCountryAtLngLat(world.countries, lng, lat);

      if (!hitCountry) {
        setSelectedCountryId(null);
        if (onSelectRef.current) onSelectRef.current(null);
        return;
      }

      setSelectedCountryId(hitCountry.id);

      // Smoothly center camera on clicked country (zooming comfortably close for Palestine's flag)
      const [cLat, cLng] = getCountryFocusLatLng(hitCountry);
      const dist = hitCountry.isPalestine
        ? Math.min(camera.position.length(), 2.25)
        : THREE.MathUtils.clamp(camera.position.length(), 2.8, 4.4);
      focusGoalRef.current = latLngToVector3(cLat, cLng, dist);
      requestRender();

      // Sync with real DB competitions for that country (clear old card if none exist there)
      if (onSelectRef.current) {
        const matchingVenues = (venuesRef.current || []).filter((v) => {
          const vc = findCountryForVenue(world.countries, v);
          return vc && vc.id === hitCountry.id;
        });
        if (matchingVenues.length > 0) {
          const chosen =
            matchingVenues.find((v) => v.available) || matchingVenues[0];
          onSelectRef.current(chosen.competitionId);
        } else {
          onSelectRef.current(null);
        }
      }
    };

    const onPointerMove = (e) => {
      if (isDragging) {
        if (lastCursor !== "grabbing") {
          lastCursor = "grabbing";
          renderer.domElement.style.cursor = "grabbing";
        }
        return;
      }
      const now = performance.now();
      if (now - lastHoverTime < 45) return;
      lastHoverTime = now;

      const world = worldRef.current;
      if (!world) {
        if (lastCursor !== "grab") {
          lastCursor = "grab";
          renderer.domElement.style.cursor = "grab";
        }
        return;
      }
      const hitPt = getEarthHit(e);
      if (!hitPt) {
        if (lastCursor !== "grab") {
          lastCursor = "grab";
          renderer.domElement.style.cursor = "grab";
        }
        return;
      }
      const [lng, lat] = vector3ToLngLat(hitPt);
      const hitCountry = findCountryAtLngLat(world.countries, lng, lat);
      const nextCursor = hitCountry ? "pointer" : "grab";
      if (nextCursor !== lastCursor) {
        lastCursor = nextCursor;
        renderer.domElement.style.cursor = nextCursor;
      }
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointermove", onPointerMove, { passive: true });

    const onVisibilityChange = () => {
      isPageVisible = !document.hidden;
      if (isPageVisible && isInViewport) requestRender();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    let viewObs = null;
    if (typeof IntersectionObserver !== "undefined") {
      viewObs = new IntersectionObserver(
        (entries) => {
          const visible = entries.some((entry) => entry.isIntersecting);
          isInViewport = visible;
          if (visible && isPageVisible) requestRender();
        },
        { threshold: 0.01 }
      );
      viewObs.observe(container);
    }

    const resizeObs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(200, Math.floor(entry.contentRect.width));
        const h = Math.max(240, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      }
    });
    resizeObs.observe(container);

    return () => {
      disposed = true;
      if (abortCtrl) abortCtrl.abort();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      viewObs?.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      controls.removeEventListener("change", requestRender);
      controls.removeEventListener("start", onControlStart);
      controls.removeEventListener("end", onControlEnd);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      controls.dispose();
      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      baseTexture?.dispose();
      highlightTex?.dispose();
      psMaskTexRef.current?.dispose();
      psMaskTexRef.current = null;
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [sceneKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (webglError || mapError) {
    return (
      <div className="w-full h-full min-h-[400px] flex flex-col items-center justify-center bg-[#000000] rounded-2xl text-center gap-3 p-6">
        <p className="text-xs text-white/70">
          {webglError
            ? t.globeWebglError || "تعذر تشغيل العرض ثلاثي الأبعاد على هذا الجهاز"
            : t.globeMapError || "تعذر تحميل بيانات خريطة الكرة الأرضية"}
        </p>
        <button
          type="button"
          onClick={() => (webglError ? setSceneKey((k) => k + 1) : loadMapRef.current())}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-white/20 text-white text-xs hover:bg-white/10 transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          {t.globeRetry || "إعادة المحاولة"}
        </button>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full min-h-[400px] select-none overflow-hidden rounded-2xl bg-[#000000]">
      <div
        ref={mountRef}
        className="w-full h-full"
        aria-label={t.globeAriaLabel || "كرة أرضية رقمية تفاعلية ثلاثية الأبعاد"}
      />
    </div>
  );
}
