import * as THREE from "three";
import {
  geoArea,
  geoBounds,
  geoContains,
  geoEquirectangular,
  geoPath,
  geoTransform,
} from "d3-geo";
import { feature, merge, mesh, neighbors } from "topojson-client";

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/** Tight geographic bounds around unified Palestine for ultra-HD regional mask & shader flag */
export const PALESTINE_DETAIL_BOUNDS = {
  minLng: 34.15,
  maxLng: 35.98,
  minLat: 29.42,
  maxLat: 33.48,
};

/**
 * Exact spherical conversion matching Three.js SphereGeometry UV mapping
 * for equirectangular maps (u = (lng + 180) / 360, v = (lat + 90) / 180).
 */
export function latLngToVector3(lat, lng, radius) {
  const phi = (90 - lat) * DEG2RAD;
  const theta = (lng + 180) * DEG2RAD;
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return new THREE.Vector3(x, y, z);
}

/** Exact mathematical inverse of latLngToVector3 for raycast country picking */
export function vector3ToLngLat(vec) {
  const len = vec.length() || 1;
  const nx = vec.x / len;
  const ny = THREE.MathUtils.clamp(vec.y / len, -1, 1);
  const nz = vec.z / len;
  const lat = 90 - Math.acos(ny) * RAD2DEG;
  let theta = Math.atan2(nz, -nx);
  if (theta < 0) theta += Math.PI * 2;
  const lng = theta * RAD2DEG - 180;
  return [lng, lat];
}

function createCanvas2d(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context is unavailable");
  return { canvas, ctx };
}

/** Normalize Arabic & English country names for coastal venue fallback matching */
function normalizeName(str) {
  return String(str || "")
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[\u064B-\u065F]/g, "")
    .replace(/\s+/g, " ");
}

const ARABIC_COUNTRY_ALIASES = {
  "المملكه العربيه السعوديه": "saudi arabia",
  السعوديه: "saudi arabia",
  مصر: "egypt",
  الامارات: "united arab emirates",
  "الامارات العربيه المتحده": "united arab emirates",
  الكويت: "kuwait",
  قطر: "qatar",
  البحرين: "bahrain",
  عمان: "oman",
  "سلطنه عمان": "oman",
  اليمن: "yemen",
  الاردن: "jordan",
  فلسطين: "palestine",
  لبنان: "lebanon",
  سوريا: "syria",
  العراق: "iraq",
  تركيا: "turkey",
  المغرب: "morocco",
  الجزائر: "algeria",
  تونس: "tunisia",
  ليبيا: "libya",
  السودان: "sudan",
  موريتانيا: "mauritania",
  الصومال: "somalia",
  جيبوتي: "djibouti",
  اندونيسيا: "indonesia",
  ماليزيا: "malaysia",
  باكستان: "pakistan",
  الهند: "india",
  فرنسا: "france",
  المانيا: "germany",
  بريطانيا: "united kingdom",
  "المملكه المتحده": "united kingdom",
  امريكا: "united states of america",
  "الولايات المتحده": "united states of america",
  "الولايات المتحده الامريكيه": "united states of america",
  اسبانيا: "spain",
  ايطاليا: "italy",
  اليابان: "japan",
  الصين: "china",
  روسيا: "russia",
  كندا: "canada",
  استراليا: "australia",
  البرازيل: "brazil",
  نيجيريا: "nigeria",
  "جنوب افريقيا": "south africa",
  كينيا: "kenya",
  اثيوبيا: "ethiopia",
  ايران: "iran",
  afghanistan: "afghanistan",
  افغانستان: "afghanistan",
  بنغلاديش: "bangladesh",
};

/** Compute focus center from the primary mainland polygon so antimeridian nations center cleanly */
function computePrimaryFocusLatLng(geom, fallbackBounds) {
  let coords = null;
  if (geom?.type === "Polygon") {
    coords = geom.coordinates?.[0];
  } else if (geom?.type === "MultiPolygon" && Array.isArray(geom.coordinates)) {
    let bestArea = -1;
    for (const poly of geom.coordinates) {
      const a = geoArea({ type: "Polygon", coordinates: poly });
      if (a > bestArea) {
        bestArea = a;
        coords = poly[0];
      }
    }
  }
  if (Array.isArray(coords) && coords.length > 0) {
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [lng, lat] of coords) {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    if (maxLng - minLng < 170) {
      return [
        THREE.MathUtils.clamp((minLat + maxLat) * 0.5, -70, 75),
        (minLng + maxLng) * 0.5,
      ];
    }
  }
  const [[minLng, minLat], [maxLng, maxLat]] = fallbackBounds;
  let lng =
    minLng > maxLng
      ? minLng + (maxLng + 360 - minLng) * 0.5
      : (minLng + maxLng) * 0.5;
  if (lng > 180) lng -= 360;
  return [THREE.MathUtils.clamp((minLat + maxLat) * 0.5, -70, 75), lng];
}

const isIsraelGeom = (g) =>
  Boolean(
    g && (String(g.id) === "376" || /\bisrael\b/i.test(String(g.properties?.name || "")))
  );

const isPalestineGeom = (g) =>
  Boolean(
    g && (String(g.id) === "275" || /palest/i.test(String(g.properties?.name || "")))
  );

/**
 * Extract all country polygons with:
 * - Israel completely removed and merged seamlessly into unified Palestine (no internal split)
 * - Strictly unique IDs (`isoId-index`)
 * - Graph-colored charcoal shade index (so touching neighbors NEVER share a gray tone)
 * - Exact primary-landmass focus centroid
 * - Smallest-area-first sorting for pinpoint single-country clicking
 */
export function prepareWorldData(topology) {
  const geoms = topology.objects.countries.geometries;
  const adj = neighbors(geoms);

  // Merge Israel + Palestine topologically into ONE unified Palestine geometry
  const ilIndices = [];
  const psIndices = [];
  for (let i = 0; i < geoms.length; i++) {
    if (isIsraelGeom(geoms[i])) ilIndices.push(i);
    else if (isPalestineGeom(geoms[i])) psIndices.push(i);
  }
  const primaryPsIdx = psIndices.length > 0 ? psIndices[0] : ilIndices[0] ?? -1;
  const ilAndPsGeoms = [...psIndices, ...ilIndices].map((idx) => geoms[idx]);
  const unifiedPalestineGeometry =
    ilAndPsGeoms.length > 0 ? merge(topology, ilAndPsGeoms) : null;

  // Compute unified neighbor adjacency (union of all Palestine+Israel neighbors)
  const mergedNeighborMap = adj.map((list) => [...list]);
  if (primaryPsIdx >= 0) {
    const union = new Set();
    for (const idx of [...psIndices, ...ilIndices]) {
      for (const n of adj[idx] || []) {
        if (!ilIndices.includes(n) && !psIndices.includes(n)) union.add(n);
      }
    }
    mergedNeighborMap[primaryPsIdx] = [...union];
    for (const n of union) {
      mergedNeighborMap[n] = [
        ...(mergedNeighborMap[n] || []).filter(
          (x) => !ilIndices.includes(x) && !psIndices.includes(x)
        ),
        primaryPsIdx,
      ];
    }
  }

  // Greedy graph coloring across 5 charcoal shades so adjacent nations never blend visually
  const shadeCount = 5;
  const shadeIndices = new Array(geoms.length).fill(-1);
  for (let i = 0; i < geoms.length; i++) {
    if (ilIndices.includes(i) && i !== primaryPsIdx) continue;
    const used = new Set();
    for (const nIdx of mergedNeighborMap[i] || []) {
      if (shadeIndices[nIdx] >= 0) used.add(shadeIndices[nIdx]);
    }
    let chosen = (i * 3) % shadeCount;
    for (let s = 0; s < shadeCount; s++) {
      const candidate = (i + s) % shadeCount;
      if (!used.has(candidate)) {
        chosen = candidate;
        break;
      }
    }
    shadeIndices[i] = chosen;
  }

  const countries = [];
  for (let index = 0; index < geoms.length; index++) {
    const g = geoms[index];
    // Skip removed Israel entry and duplicate Palestine pieces (all merged into primaryPsIdx)
    if (ilIndices.includes(index) && index !== primaryPsIdx) continue;
    if (psIndices.includes(index) && index !== primaryPsIdx) continue;

    const isPalestine = index === primaryPsIdx;
    const feat =
      isPalestine && unifiedPalestineGeometry
        ? {
            type: "Feature",
            id: "275",
            properties: { name: "Palestine" },
            geometry: unifiedPalestineGeometry,
          }
        : feature(topology, g);

    const rawId = isPalestine
      ? "275"
      : feat.id !== undefined && feat.id !== null && feat.id !== ""
      ? String(feat.id)
      : "x";
    const name = isPalestine ? "Palestine" : String(feat.properties?.name || "");
    const id = `${rawId}-${index}`;
    const rawBounds = geoBounds(feat);
    const [[minLng, minLat], [maxLng, maxLat]] = rawBounds;
    const area = geoArea(feat);
    const focusLatLng = computePrimaryFocusLatLng(feat.geometry, rawBounds);

    countries.push({
      id,
      isoId: rawId,
      name,
      isPalestine,
      normName: normalizeName(name),
      feature: feat,
      area,
      shadeIndex: shadeIndices[index],
      focusLatLng,
      bounds: { minLng, minLat, maxLng, maxLat },
      crossesAntimeridian: minLng > maxLng,
    });
  }

  // Sort smallest-area countries first so small states always pick cleanly before larger neighbors
  countries.sort((a, b) => a.area - b.area);

  // Exclude internal border arcs between merged Israel & Palestine while preserving all external borders
  const countriesMeshGeo = mesh(topology, topology.objects.countries, (a, b) => {
    const aUnified = isIsraelGeom(a) || isPalestineGeom(a);
    const bUnified = isIsraelGeom(b) || isPalestineGeom(b);
    if (aUnified && bUnified && a !== b) return false;
    return true;
  });
  const landGeo = feature(topology, topology.objects.land);

  return { countries, countriesMeshGeo, landGeo };
}

function insideBounds(entry, lng, lat) {
  const { minLng, minLat, maxLng, maxLat } = entry.bounds;
  if (lat < minLat - 0.12 || lat > maxLat + 0.12) return false;
  if (entry.crossesAntimeridian) {
    return lng >= minLng - 0.12 || lng <= maxLng + 0.12;
  }
  return lng >= minLng - 0.12 && lng <= maxLng + 0.12;
}

/** Fast exact point-in-polygon single-country lookup on the sphere (smallest area first) */
export function findCountryAtLngLat(countries, lng, lat) {
  if (!countries?.length) return null;
  for (let i = 0; i < countries.length; i++) {
    const c = countries[i];
    if (!insideBounds(c, lng, lat)) continue;
    if (geoContains(c.feature, [lng, lat])) {
      return c;
    }
  }
  return null;
}

/** Match a real DB competition venue to its single exact Natural Earth country polygon */
export function findCountryForVenue(countries, venue) {
  if (!countries?.length || !venue) return null;
  const lat = Number(venue.lat);
  const lng = Number(venue.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    const exact = findCountryAtLngLat(countries, lng, lat);
    if (exact) return exact;
  }
  const rawName = normalizeName(venue.country);
  if (rawName) {
    const aliased = ARABIC_COUNTRY_ALIASES[rawName] || rawName;
    const byName = countries.find((c) => c.normName && c.normName === aliased);
    if (byName) return byName;
  }
  return null;
}

export function getCountryFocusLatLng(entry) {
  if (!entry) return [24, 45];
  return entry.focusLatLng || [24, 45];
}

/**
 * Generates dark charcoal monochrome globe base texture (supports up to 8192x4096 with single-canvas peak RAM):
 * - Oceans: deep black (#030303)
 * - Countries: graph-colored dark charcoal shades (#1b1b1b..#282828 centered at #202020)
 * - Crisp pure-white coastlines & borders backing the 3D vector border mesh
 */
export function buildDarkGlobeBaseTexture(
  landGeo,
  countries,
  countriesMeshGeo,
  width,
  height,
  maxAnisotropy
) {
  const projection = geoEquirectangular()
    .scale(width / (2 * Math.PI))
    .translate([width / 2, height / 2]);

  const { canvas: baseCanvas, ctx } = createCanvas2d(width, height);
  // Deep black oceans (#030303)
  ctx.fillStyle = "#030303";
  ctx.fillRect(0, 0, width, height);

  // Clip strictly inside Natural Earth land geometry on the single canvas
  ctx.save();
  const landPath = geoPath(projection, ctx);
  ctx.beginPath();
  landPath(landGeo);
  ctx.fillStyle = "#202020";
  ctx.fill();
  ctx.clip();

  // Graph-colored charcoal tones so adjacent countries stay visually distinct
  const countryPath = geoPath(projection, ctx);
  const shades = ["#1b1b1b", "#1f1f1f", "#222222", "#252525", "#282828"];
  for (let i = 0; i < countries.length; i++) {
    const c = countries[i];
    ctx.fillStyle = shades[c.shadeIndex % shades.length];
    ctx.beginPath();
    countryPath(c.feature);
    ctx.fill();
  }
  ctx.restore();

  // Crisp anti-aliased white boundary strokes backing the 3D vector borders
  const borderPath = geoPath(projection, ctx);
  ctx.save();
  ctx.beginPath();
  borderPath(countriesMeshGeo);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.56)";
  ctx.lineWidth = Math.max(0.9, width * 0.00038);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.restore();

  const aniso = Math.max(1, Math.min(16, maxAnisotropy || 1));
  const baseMap = new THREE.CanvasTexture(baseCanvas);
  baseMap.colorSpace = THREE.SRGBColorSpace;
  baseMap.anisotropy = aniso;

  return { baseMap, width, height };
}

/**
 * Ultra-HD regional mask for unified Palestine (1024x2048 over a 1.83° x 4.06° box = ~560 px/deg).
 * - R channel: crisp unified Palestine fill mask (0..1, ZERO internal split)
 * - G channel: smooth inner perimeter halo for crisp outer edge contrast
 * - B channel: sharp 1.5px-equivalent inner white frame along the perimeter
 */
export function buildPalestineDetailMaskTexture(palestineEntry, maxAnisotropy) {
  if (!palestineEntry?.feature) return null;
  const w = 1024;
  const h = 2048;
  const { canvas, ctx } = createCanvas2d(w, h);

  ctx.fillStyle = "rgb(0, 0, 0)";
  ctx.fillRect(0, 0, w, h);

  const lngSpan = PALESTINE_DETAIL_BOUNDS.maxLng - PALESTINE_DETAIL_BOUNDS.minLng;
  const latSpan = PALESTINE_DETAIL_BOUNDS.maxLat - PALESTINE_DETAIL_BOUNDS.minLat;
  const proj = geoTransform({
    point(lng, lat) {
      const x = ((lng - PALESTINE_DETAIL_BOUNDS.minLng) / lngSpan) * w;
      const y = ((PALESTINE_DETAIL_BOUNDS.maxLat - lat) / latSpan) * h;
      this.stream.point(x, y);
    },
  });
  const path = geoPath(proj, ctx);

  ctx.save();
  ctx.beginPath();
  path(palestineEntry.feature);
  ctx.fillStyle = "rgb(255, 0, 0)";
  ctx.fill();
  ctx.clip();

  // Inner boundary glow + crisp framing strictly inside unified Palestine
  ctx.globalCompositeOperation = "lighter";
  ctx.strokeStyle = "rgb(0, 95, 0)";
  ctx.lineWidth = 24;
  ctx.lineJoin = "round";
  ctx.stroke();

  ctx.strokeStyle = "rgb(0, 115, 0)";
  ctx.lineWidth = 10;
  ctx.lineJoin = "round";
  ctx.stroke();

  ctx.strokeStyle = "rgb(0, 45, 255)";
  ctx.lineWidth = 5;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = Math.max(1, Math.min(16, maxAnisotropy || 1));
  return tex;
}

/**
 * Redraws ONLY the selected/competition country highlight overlay:
 * - Every fill & inner luminous edge is strictly clipped (`ctx.clip()`) inside its exact country polygon
 * - ZERO mipmaps + ZERO post-upload resize so borders stay surgical with zero neighbor bleed
 * - Available competition countries: Dar Al Tawhid turquoise (#155E75)
 * - Clicked / selected country: Luminous turquoise-blue (#166E8C -> electric sky-blue inner aura #38BDF8)
 * - Note: When unified Palestine is clicked, its razor-sharp Palestinian flag is drawn directly in GLSL!
 */
export function drawCountryHighlightLayer(
  canvas,
  countries,
  competitionCountryIds,
  selectedCountryId
) {
  const width = canvas.width;
  const height = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, width, height);
  if ((!competitionCountryIds || competitionCountryIds.size === 0) && !selectedCountryId) {
    return;
  }

  const projection = geoEquirectangular()
    .scale(width / (2 * Math.PI))
    .translate([width / 2, height / 2]);
  const path = geoPath(projection, ctx);

  // 1) Available competition countries in Dar Al Tawhid turquoise (#155E75)
  if (competitionCountryIds && competitionCountryIds.size > 0) {
    for (let i = 0; i < countries.length; i++) {
      const c = countries[i];
      if (!competitionCountryIds.has(c.id) || c.id === selectedCountryId) continue;
      ctx.save();
      ctx.beginPath();
      path(c.feature);
      ctx.fillStyle = "#155E75";
      ctx.fill();
      ctx.clip();
      ctx.strokeStyle = "rgba(45, 212, 191, 0.88)";
      ctx.lineWidth = Math.max(2.0, width * 0.0012);
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.restore();
    }
  }

  // 2) Clicked / Selected country (Palestine flag rendered separately in resolution-independent GLSL)
  if (selectedCountryId) {
    const sel = countries.find((c) => c.id === selectedCountryId);
    if (sel && !sel.isPalestine) {
      ctx.save();
      ctx.beginPath();
      path(sel.feature);
      ctx.fillStyle = "#166E8C";
      ctx.fill();

      // Strictly isolate ALL inner illumination & blue rim halo inside this ONE country
      ctx.clip();

      ctx.strokeStyle = "rgba(14, 165, 233, 0.34)";
      ctx.lineWidth = Math.max(10.0, width * 0.0056);
      ctx.lineJoin = "round";
      ctx.stroke();

      ctx.strokeStyle = "rgba(56, 189, 248, 0.62)";
      ctx.lineWidth = Math.max(5.0, width * 0.0028);
      ctx.lineJoin = "round";
      ctx.stroke();

      ctx.strokeStyle = "rgba(125, 235, 255, 0.98)";
      ctx.lineWidth = Math.max(2.0, width * 0.0011);
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.restore();
    }
  }
}

/**
 * Extract GeoJSON coordinates into pure 3D spherical LineSegments with tight spherical subdivision
 * (subdivides any chord > 0.22 deg so coastlines & borders stay razor-sharp when zoomed close).
 */
export function buildGeoBordersGeometry(geoObject, radius) {
  const positions = [];
  const maxStepDeg = 0.22;

  const addRing = (coords) => {
    if (!Array.isArray(coords) || coords.length < 2) return;
    for (let i = 0; i < coords.length - 1; i++) {
      const lng0 = coords[i][0];
      const lat0 = coords[i][1];
      const lng1 = coords[i + 1][0];
      const lat1 = coords[i + 1][1];

      // Handle ±180 antimeridian cleanly using shortest longitude delta
      let dLng = lng1 - lng0;
      if (dLng > 180) dLng -= 360;
      else if (dLng < -180) dLng += 360;
      const dLat = lat1 - lat0;

      const span = Math.hypot(dLng, dLat);
      const steps = Math.max(1, Math.ceil(span / maxStepDeg));
      let prev = latLngToVector3(lat0, lng0, radius);
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const cur = latLngToVector3(lat0 + dLat * t, lng0 + dLng * t, radius);
        positions.push(prev.x, prev.y, prev.z, cur.x, cur.y, cur.z);
        prev = cur;
      }
    }
  };

  const processGeometry = (geom) => {
    if (!geom) return;
    if (geom.type === "LineString") {
      addRing(geom.coordinates);
    } else if (geom.type === "MultiLineString") {
      geom.coordinates.forEach(addRing);
    } else if (geom.type === "Polygon") {
      geom.coordinates.forEach(addRing);
    } else if (geom.type === "MultiPolygon") {
      geom.coordinates.forEach((poly) => poly.forEach(addRing));
    } else if (geom.type === "Feature") {
      processGeometry(geom.geometry);
    } else if (geom.type === "FeatureCollection") {
      geom.features.forEach((f) => processGeometry(f.geometry));
    } else if (geom.type === "GeometryCollection") {
      geom.geometries.forEach(processGeometry);
    }
  };

  processGeometry(geoObject);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return geo;
}
