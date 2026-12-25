/**
 * settingsStore — permanent settings management
 * 
 * Flow:
 *  1. On app start → load from DB → apply + cache in localStorage
 *  2. On change    → apply instantly + save to DB with debounce
 *  3. On DB save   → dispatch "app-settings-changed" event so all components re-render
 *  4. If DB fails  → localStorage backup keeps it working + retry
 */
import { entities } from "@/lib/dataSource";
import { toast } from "sonner";
import { TRANSLATIONS } from "@/lib/i18n";
import { apiUrl } from "@/lib/apiBase";

// ─── Default settings (initialized from the user's saved AppSettings export) ─
export const DEFAULT_SETTINGS = {
  app_name:          "DAR AL TAWHID",
  app_subtitle:      ".",
  logo_url:          "/assets/app-logo.png",
  // Colors (HSL strings)
  color_bg:          "210 40% 98%",
  color_fg:          "222 47% 11%",
  color_primary:     "194 70% 27%",
  color_secondary:   "192 91% 36%",
  color_accent:      "186 94% 82%",
  color_card:        "0 0% 100%",
  color_border:      "214 32% 91%",
  color_button:      "194 70% 27%",
  // Dark mode colors (HSL strings — DAR AL TAWHID signature dark slate & teal)
  color_dark_bg:        "207 36% 5%",
  color_dark_fg:        "210 40% 98%",
  color_dark_primary:   "194 70% 27%",
  color_dark_secondary: "203 28% 15%",
  color_dark_accent:    "186 94% 82%",
  color_dark_card:      "203 35% 10%",
  color_dark_border:    "203 25% 20%",
  color_dark_button:    "192 91% 36%",
  // Fonts per role
  font_body:         "IBM Plex Sans Arabic",
  font_heading:      "IBM Plex Sans Arabic",
  font_title:        "Gulzar",
  font_nav:          "Cairo",
  font_button:       "IBM Plex Sans Arabic",
  // Hero background
  hero_bg_type:      "islamic_pattern",
  hero_bg_url:       "https://images.unsplash.com/photo-1542816417-0983c9c9ad53?w=1600&auto=format&fit=crop",
  hero_bg_opacity:   "100",
  hero_bg_blur:      "30",
  hero_bg_brightness:"150",
  hero_bg_contrast:  "200",
  hero_bg_saturation:"200",
  hero_overlay_color:"#000000",
  hero_overlay_alpha:"30",
  hero_anim_speed:   "6",
  hero_zoom:         "false",
  hero_parallax:     "false",
  hero_title:        "",
  hero_subtitle:     "",
  hero_btn_text:     "",
  hero_btn_link:     "/books",
  hero_grad_from:    "#00494a",
  hero_grad_to:      "#00e0f0",
  hero_slideshow_urls:"[]",
  hero_slide_transition:"fade",
  hero_slide_duration:"4",
  hero_video_autoplay:"true",
  hero_video_loop:   "true",
  hero_video_mute:   "true",
  hero_video_brightness:"100",
  hero_video_mobile: "true",
  hero_video_speed:  "1",
  hero_lottie_url:   "",
  hero_custom_html:  "",
  hero_bg_preset:    "islamic_blue",
  // Fonts
  font_size:         "16",
  line_height:       "1.4",
  letter_spacing:    "0",
  custom_fonts:      "[]",
  // Cards
  card_radius:       "16",
  card_padding:      "16",
  card_gap:          "16",
  card_style:        "luxury",
  card_shadow:       "md",
  card_hover:        "tilt",
  // UI
  ui_radius:         "12",
  // Nav
  nav_items:         "[{\"id\":\"home\",\"path\":\"/\",\"icon\":\"Home\",\"labelKey\":\"navHome\",\"label\":\"الرئيسية\",\"visible\":true},{\"id\":\"books\",\"path\":\"/books\",\"icon\":\"BookOpen\",\"labelKey\":\"navBooks\",\"label\":\"المكتبة\",\"visible\":true},{\"id\":\"videos\",\"path\":\"/videos\",\"icon\":\"Video\",\"labelKey\":\"navVideos\",\"label\":\"الفيديوهات\",\"visible\":true},{\"id\":\"favorites\",\"path\":\"/favorites\",\"icon\":\"Heart\",\"labelKey\":\"navFav\",\"label\":\"المفضلة\",\"visible\":true},{\"id\":\"settings\",\"path\":\"/settings\",\"icon\":\"Settings\",\"labelKey\":\"navSettings\",\"label\":\"الإعدادات\",\"visible\":true},{\"id\":\"about\",\"path\":\"/about\",\"icon\":\"Info\",\"labelKey\":\"aboutTitle\",\"label\":\"من نحن\",\"visible\":false},{\"id\":\"contact\",\"path\":\"/contact\",\"icon\":\"MessageCircle\",\"labelKey\":\"contactTitle\",\"label\":\"تواصل معنا\",\"visible\":false}]",
  // Misc
  youtube_url:       "",
  youtube_label:     "قناتنا على يوتيوب",
  youtube_sub:       "تابعونا على قناتنا لمزيد من المحتوى الإسلامي",
  app_lang:          "ar",
  dark_mode:         "true",
  theme_mode:        "dark",  // light | dark | auto
  show_dev_nav:      "false",
  categories:        "[\"القرآن وعلومه\",\"الحديث الشريف\",\"الفقه الإسلامي\",\"السيرة النبوية\",\"العقيدة\",\"التزكية والرقائق\",\"التاريخ الإسلامي\",\"أخرى\",\"أردو\"]",
  offline_mode:      "true",
  // Contact page
  contact_email:       "daraltawhid25@gmail.com",
  contact_phone:       "",
  contact_address:     "",
  contact_intro:       "",
  contact_show_form:   "true",
  whatsapp_url:        "",
  contact_telegram_url:"",
  contact_instagram_url:"",
  // Background layers & presets
  custom_bg_presets:   "[]",
  hero_extra_layers:   "[\"islamic_pattern\"]",
  hero_custom_layers:  "[]",
  // Translation settings
  translation_model:          "automatic",
  translation_preserve_terms: "true",
  // Video section visibility
  videos_enabled:      "true",
  videos_show_info:    "true",
};

// End-user local preference keys that stay per-device (language selection).
// Theme, colors, hero banner, and branding set in the Developer Panel ARE synced and persisted.
const USER_LOCAL_PREF_KEYS = new Set(["app_lang"]);

const VISITOR_THEME_COLOR_KEYS = new Set([
  "theme_mode",
  "dark_mode",
  "theme_preset",
  "color_preset_id",
  "color_primary",
  "color_button",
  "color_accent",
  "color_bg",
  "color_fg",
  "color_card",
  "color_muted",
  "color_muted_fg",
  "color_border",
  "color_secondary",
  "color_destructive",
  "color_dark_bg",
  "color_dark_fg",
  "color_dark_primary",
  "color_dark_secondary",
  "color_dark_accent",
  "color_dark_card",
  "color_dark_border",
  "color_dark_button",
  "offline_mode",
]);

function isVisitorLocalThemeChange(key) {
  if (!VISITOR_THEME_COLOR_KEYS.has(key)) return false;
  try {
    if (typeof window !== "undefined" && window.location?.pathname) {
      // Only sync theme/color changes to global cloud AppSettings when edited inside Developer Panel (/dev)
      return !window.location.pathname.startsWith("/dev");
    }
  } catch {}
  return false;
}

// ─── localStorage helpers ─────────────────────────────────────────────────────
const LS_PREFIX = "devs_";
const DIRTY_KEYS_LS = "devs__dirty_keys";
const SAVED_KEYS_LS = "devs__saved_keys";
const SETTINGS_SCHEMA_VER_KEY = "devs__schema_v6";

function normalizeLegacyAppName(val) {
  if (val === undefined || val === null) return "";
  const trimmed = String(val).trim();
  if (!trimmed) return "";
  const upper = trimmed.toUpperCase();
  if (
    upper === "DAR AL ULOOM" ||
    upper === "DAR AL-ULOOM" ||
    trimmed === "دار العلوم"
  ) {
    return "DAR AL TAWHID";
  }
  return String(val);
}

// One-time cleanup of stale generic defaults that previously overwrote the user's exported settings
try {
  if (typeof localStorage !== "undefined" && localStorage.getItem(SETTINGS_SCHEMA_VER_KEY) !== "1") {
    Object.keys(DEFAULT_SETTINGS).forEach((k) => {
      if (k !== "app_lang") {
        localStorage.removeItem(LS_PREFIX + k);
      }
    });
    localStorage.removeItem(SAVED_KEYS_LS);
    localStorage.removeItem("dau_app_settings_v1");
    localStorage.removeItem("dau_app_settings_initialized");
    localStorage.removeItem("dev_app_name");
    localStorage.removeItem("dev_app_subtitle");
    localStorage.removeItem("dev_logo_url");
    localStorage.setItem(SETTINGS_SCHEMA_VER_KEY, "1");
  }
  // Upgrade stale "auto" / "false" theme values and refresh non-saved cache keys from deduplicated AppSettings.json
  if (typeof localStorage !== "undefined" && localStorage.getItem("devs__dark_fix_v2") !== "1") {
    let savedSet = new Set();
    try {
      const rawSaved = localStorage.getItem(SAVED_KEYS_LS);
      const parsedSaved = rawSaved ? JSON.parse(rawSaved) : [];
      if (Array.isArray(parsedSaved)) savedSet = new Set(parsedSaved);
    } catch {}
    Object.keys(DEFAULT_SETTINGS).forEach((k) => {
      if (k !== "app_lang" && !savedSet.has(k)) {
        localStorage.removeItem(LS_PREFIX + k);
      }
    });
    const curMode = localStorage.getItem("devs_theme_mode");
    if (!curMode || curMode === "auto") {
      localStorage.setItem("devs_theme_mode", "dark");
    }
    const curDark = localStorage.getItem("devs_dark_mode");
    if (!curDark || curDark === "false") {
      localStorage.setItem("devs_dark_mode", "true");
    }
    localStorage.setItem("devs__dark_fix_v2", "1");
  }
  // Hide Developer Panel button from navigation bar by default (user can still open /dev directly or re-enable in Dev Panel)
  if (typeof localStorage !== "undefined" && localStorage.getItem("devs__hide_dev_nav_v5") !== "1") {
    const nowIso = new Date().toISOString();
    localStorage.setItem("devs_show_dev_nav", "false");
    try {
      const rawSaved = localStorage.getItem(SAVED_KEYS_LS);
      const parsedSaved = rawSaved ? JSON.parse(rawSaved) : [];
      const nextSaved = Array.isArray(parsedSaved) ? parsedSaved : [];
      if (!nextSaved.includes("show_dev_nav")) nextSaved.push("show_dev_nav");
      localStorage.setItem(SAVED_KEYS_LS, JSON.stringify(nextSaved));
    } catch {}
    try {
      const rawTs = localStorage.getItem("devs__key_ts");
      const parsedTs = rawTs && !rawTs.startsWith("[") ? JSON.parse(rawTs) : {};
      const nextTs = parsedTs && typeof parsedTs === "object" ? parsedTs : {};
      nextTs.show_dev_nav = nowIso;
      localStorage.setItem("devs__key_ts", JSON.stringify(nextTs));
    } catch {}
    try {
      const rawDirty = localStorage.getItem(DIRTY_KEYS_LS);
      const parsedDirty = rawDirty ? JSON.parse(rawDirty) : {};
      if (parsedDirty && typeof parsedDirty === "object" && !Array.isArray(parsedDirty) && "show_dev_nav" in parsedDirty) {
        delete parsedDirty.show_dev_nav;
        if (Object.keys(parsedDirty).length === 0) {
          localStorage.removeItem(DIRTY_KEYS_LS);
        } else {
          localStorage.setItem(DIRTY_KEYS_LS, JSON.stringify(parsedDirty));
        }
      }
    } catch {}
    try {
      const rawBundle = localStorage.getItem("dau_live_catalog_bundle_cache_v1");
      if (rawBundle) {
        const parsedBundle = JSON.parse(rawBundle);
        const appSettings = parsedBundle?.collections?.app_settings;
        if (Array.isArray(appSettings)) {
          let updated = false;
          parsedBundle.collections.app_settings = appSettings.map((item) => {
            if (item && (item.setting_key === "show_dev_nav" || item.id === "show_dev_nav")) {
              updated = true;
              return { ...item, setting_value: "false", updated_date: nowIso };
            }
            return item;
          });
          if (updated) {
            localStorage.setItem("dau_live_catalog_bundle_cache_v1", JSON.stringify(parsedBundle));
          }
        }
      }
    } catch {}
    localStorage.setItem("devs__show_dev_nav_v2", "1");
    localStorage.setItem("devs__show_dev_nav_v3", "1");
    localStorage.setItem("devs__show_dev_nav_v4", "1");
    localStorage.setItem("devs__hide_dev_nav_v5", "1");
  }
  // One-time repair if the old buggy default preset saved emerald green/gold dark colors
  if (typeof localStorage !== "undefined" && localStorage.getItem("devs__dark_default_fix_v3") !== "1") {
    const curDarkPrimary = localStorage.getItem("devs_color_dark_primary");
    const curLightPrimary = localStorage.getItem("devs_color_primary");
    if (
      curDarkPrimary === "158 94% 33%" &&
      (!curLightPrimary || curLightPrimary === DEFAULT_SETTINGS.color_primary)
    ) {
      localStorage.setItem("devs_color_dark_primary", DEFAULT_SETTINGS.color_dark_primary);
      localStorage.setItem("devs_color_dark_button", DEFAULT_SETTINGS.color_dark_button);
      localStorage.setItem("devs_color_dark_accent", DEFAULT_SETTINGS.color_dark_accent);
      localStorage.setItem("devs_color_dark_bg", DEFAULT_SETTINGS.color_dark_bg);
      localStorage.setItem("devs_color_dark_card", DEFAULT_SETTINGS.color_dark_card);
      localStorage.setItem("devs_color_dark_border", DEFAULT_SETTINGS.color_dark_border);
    }
    localStorage.setItem("devs__dark_default_fix_v3", "1");
  }
} catch {}

const KEY_TIMESTAMPS_LS = "devs__key_ts";

function readKeyTimestamps() {
  try {
    const raw = localStorage.getItem(KEY_TIMESTAMPS_LS);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function recordKeyTimestamp(key, iso) {
  try {
    const map = readKeyTimestamps();
    const prevMs = map[key] ? Date.parse(String(map[key])) : 0;
    const candidateMs = iso ? Date.parse(String(iso)) : Date.now();
    let nextMs = Number.isFinite(candidateMs) ? candidateMs : Date.now();
    if (Number.isFinite(prevMs) && prevMs >= nextMs) {
      nextMs = prevMs + 1;
    }
    map[key] = new Date(nextMs).toISOString();
    localStorage.setItem(KEY_TIMESTAMPS_LS, JSON.stringify(map));
  } catch {}
}

function readSavedKeysSet() {
  try {
    const raw = localStorage.getItem(SAVED_KEYS_LS);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function markKeyLocallySaved(key, explicitIso) {
  try {
    const set = readSavedKeysSet();
    set.add(key);
    localStorage.setItem(SAVED_KEYS_LS, JSON.stringify(Array.from(set)));
    recordKeyTimestamp(key, explicitIso);
  } catch {}
}

function readDirtyMap() {
  try {
    const raw = localStorage.getItem(DIRTY_KEYS_LS);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeDirtyMap(map) {
  try {
    if (!map || Object.keys(map).length === 0) {
      localStorage.removeItem(DIRTY_KEYS_LS);
    } else {
      localStorage.setItem(DIRTY_KEYS_LS, JSON.stringify(map));
    }
  } catch {}
}

function markDirtyKey(key, value) {
  const map = readDirtyMap();
  map[key] = String(value ?? "");
  writeDirtyMap(map);
}

function clearDirtyKey(key, savedValue) {
  const map = readDirtyMap();
  if (key in map && (savedValue === undefined || map[key] === String(savedValue ?? ""))) {
    delete map[key];
    writeDirtyMap(map);
  }
}

const ls = {
  get: (k)    => { try { return localStorage.getItem(LS_PREFIX + k); } catch(e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(LS_PREFIX + k, String(v ?? "")); } catch(e) {} },
  getAll: ()  => {
    const result = {};
    Object.keys(DEFAULT_SETTINGS).forEach(k => {
      const v = ls.get(k);
      if (v !== null) result[k] = v;
    });
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const rawKey = localStorage.key(i);
        if (rawKey && rawKey.startsWith(LS_PREFIX)) {
          const k = rawKey.slice(LS_PREFIX.length);
          if (
            k &&
            k !== "_migrated" &&
            k !== "_dirty_keys" &&
            k !== "_saved_keys" &&
            k !== "_key_ts" &&
            k !== "_schema_v3" &&
            k !== "_schema_v4" &&
            k !== "_schema_v5" &&
            k !== "_schema_v6" &&
            !(k in result)
          ) {
            const v = localStorage.getItem(rawKey);
            if (v !== null) result[k] = v;
          }
        }
      }
    } catch {}
    if ("app_name" in result) {
      result.app_name = normalizeLegacyAppName(result.app_name);
    }
    if (
      "logo_url" in result &&
      result.logo_url &&
      (String(result.logo_url).includes("d46293c8d_C06AC024") ||
        String(result.logo_url).includes("679b37a0c_C06AC024") ||
        String(result.logo_url).includes("54dd14ec4_generated_image"))
    ) {
      result.logo_url = "/assets/app-logo.png";
    }
    return result;
  },
  setAll: (obj) => { Object.entries(obj).forEach(([k,v]) => ls.set(k, v)); },
};

// ─── DB helpers ───────────────────────────────────────────────────────────────
async function dbGetAllWithMeta(forceRemote = false) {
  try {
    let rows;
    if (forceRemote && typeof entities.AppSettings.syncFromServer === "function") {
      rows = await entities.AppSettings.syncFromServer();
      if (Array.isArray(rows)) {
        rows = [...rows].sort((a, b) =>
          String(b?.updated_date || "").localeCompare(String(a?.updated_date || ""))
        );
      }
    } else {
      rows = await entities.AppSettings.list('-updated_date', 1000);
    }
    const map = {};
    const timestamps = {};
    // rows are sorted newest-first (-updated_date): only take the first (newest) entry per setting_key
    (rows || []).forEach((r) => {
      if (
        r &&
        r.setting_key &&
        !String(r.setting_key).startsWith("__live_") &&
        !String(r.setting_key).startsWith("set___live_") &&
        !(r.setting_key in map)
      ) {
        let val =
          r.setting_key === "app_name"
            ? normalizeLegacyAppName(r.setting_value ?? "")
            : (r.setting_value ?? "");
        if (
          r.setting_key === "logo_url" &&
          val &&
          (String(val).includes("d46293c8d_C06AC024") ||
            String(val).includes("679b37a0c_C06AC024") ||
            String(val).includes("54dd14ec4_generated_image"))
        ) {
          val = "/assets/app-logo.png";
        }
        map[r.setting_key] = val;
        if (r.updated_date) {
          timestamps[r.setting_key] = String(r.updated_date);
        }
      }
    });
    return { map, timestamps };
  } catch(e) { return null; }
}

async function dbSet(key, value, previousValue, userEmail) {
  try {
    const saved = await entities.AppSettings.update(key, {
      setting_key: key,
      setting_value: String(value ?? ""),
      setting_type: "text",
      previous_value: previousValue ? String(previousValue) : "",
      changed_by: userEmail || "admin",
    });
    if (saved?.updated_date) {
      recordKeyTimestamp(key, String(saved.updated_date));
    }
    return true;
  } catch (e) {
    console.warn("Failed saving setting:", key, e?.message);
    return false;
  }
}

// ─── In-memory cache ──────────────────────────────────────────────────────────
let _cache = { ...DEFAULT_SETTINGS };
let _userEmail = "";

// ─── Apply settings to DOM ────────────────────────────────────────────────────
import { FONT_PRESETS, FONT_ROLES } from "@/lib/fontConstants";

function applyColorVar(cssVar, hslValue) {
  if (hslValue) document.documentElement.style.setProperty(cssVar, hslValue);
  else document.documentElement.style.removeProperty(cssVar);
}

function isSafeFontUrl(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s || /['"()\r\n\\<>]/.test(s)) return false;
  if (s.startsWith("/")) return true;
  if (/^data:(font\/|application\/(font|x-font|vnd\.ms-fontobject|octet-stream))/i.test(s)) return true;
  try {
    const parsed = new URL(s);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function sanitizeFontName(rawName) {
  return String(rawName || "")
    .replace(/['"\\;{}()<>@\r\n]/g, "")
    .trim()
    .slice(0, 80);
}

function syncCustomFontFaces(customFonts) {
  customFonts.forEach((f) => {
    if (!f?.name || !f?.file_url) return;
    const safeName = sanitizeFontName(f.name);
    const safeUrl = String(f.file_url || "").trim();
    if (!safeName || !isSafeFontUrl(safeUrl)) return;
    const styleId = `dff-${safeName.replace(/[^a-zA-Z0-9_\u0600-\u06FF-]+/g, "-")}`;
    let style = document.getElementById(styleId);
    const rule = `@font-face { font-family: '${safeName}'; src: url('${safeUrl}'); font-display: swap; }`;
    if (!style) {
      style = document.createElement("style");
      style.id = styleId;
      style.textContent = rule;
      document.head.appendChild(style);
    } else if (style.textContent !== rule) {
      style.textContent = rule;
    }
  });
}

export function applySettingsToDom(settings) {
  // Dark mode — resolve first so custom colors can be skipped in dark mode
  const rawMode = settings.theme_mode;
  const themeMode =
    rawMode === "light" || rawMode === "dark" || rawMode === "auto"
      ? rawMode
      : settings.dark_mode === "true"
      ? "dark"
      : "light";
  const systemDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  const resolvedDark = themeMode === "dark" ? true : themeMode === "light" ? false : systemDark;
  document.documentElement.classList.toggle("dark", resolvedDark);

  // Colors — only apply custom overrides in light mode; in dark mode apply dark overrides
  if (!resolvedDark) {
    applyColorVar("--background",      settings.color_bg);
    applyColorVar("--foreground",      settings.color_fg);
    applyColorVar("--card",            settings.color_card);
    applyColorVar("--popover",         settings.color_card);
    applyColorVar("--accent",          settings.color_accent);
    applyColorVar("--secondary",       settings.color_secondary);
    applyColorVar("--border",          settings.color_border);
    applyColorVar("--input",           settings.color_border);
    applyColorVar("--primary",         settings.color_primary);
    applyColorVar("--ring",            settings.color_primary);
    applyColorVar("--sidebar-primary", settings.color_primary);
  } else {
    // Dark mode — apply the dark custom overrides (removed automatically when empty)
    applyColorVar("--background",      settings.color_dark_bg);
    applyColorVar("--foreground",      settings.color_dark_fg);
    applyColorVar("--card",            settings.color_dark_card);
    applyColorVar("--popover",         settings.color_dark_card);
    applyColorVar("--accent",          settings.color_dark_accent);
    applyColorVar("--secondary",       settings.color_dark_secondary);
    applyColorVar("--border",          settings.color_dark_border);
    applyColorVar("--input",           settings.color_dark_border);
    applyColorVar("--primary",         settings.color_dark_primary);
    applyColorVar("--ring",            settings.color_dark_primary);
    applyColorVar("--sidebar-primary", settings.color_dark_primary);
  }

  // Custom uploaded fonts
  let customFonts = [];
  try {
    const parsed = JSON.parse(settings.custom_fonts || "[]");
    if (Array.isArray(parsed)) customFonts = parsed;
  } catch {}
  syncCustomFontFaces(customFonts);
  const allFonts = [...FONT_PRESETS, ...customFonts];

  // Fonts per role
  const activeLang = (() => {
    try {
      return localStorage.getItem("dev_app_lang") || settings.app_lang || "ar";
    } catch {
      return settings.app_lang || "ar";
    }
  })();
  FONT_ROLES.forEach(role => {
    const fontKey = `font_${role.key}`;
    const fontName = settings[fontKey];
    if (activeLang !== "ar") {
      // Let the active language's font (--font-app) govern non-Arabic UI
      document.documentElement.style.setProperty(role.cssVar, "var(--font-app)");
      return;
    }
    if (fontName) {
      const preset = allFonts.find(f => f.name === fontName);
      if (preset) {
        if (preset.url) {
          const linkId = `sf-font-${preset.name.replace(/\s+/g,"-")}`;
          if (!document.getElementById(linkId)) {
            const link = document.createElement("link");
            link.id = linkId; link.rel = "stylesheet"; link.href = preset.url;
            document.head.appendChild(link);
          }
        }
        document.documentElement.style.setProperty(role.cssVar, preset.value);
      }
    } else {
      document.documentElement.style.removeProperty(role.cssVar);
    }
  });

  // Typography
  const size = settings.font_size;
  if (size && size !== "16") document.documentElement.style.setProperty("font-size", `${size}px`);
  else document.documentElement.style.removeProperty("font-size");

  const lineHeight = settings.line_height;
  if (lineHeight && lineHeight !== "1.6") document.documentElement.style.setProperty("line-height", String(lineHeight));
  else document.documentElement.style.removeProperty("line-height");

  const letterSpacing = settings.letter_spacing;
  if (letterSpacing && letterSpacing !== "0") document.documentElement.style.setProperty("letter-spacing", `${letterSpacing}em`);
  else document.documentElement.style.removeProperty("letter-spacing");

  // Layout & Card dimensions
  if (settings.ui_radius) document.documentElement.style.setProperty("--radius", `${settings.ui_radius}px`);
  else document.documentElement.style.removeProperty("--radius");

  if (settings.card_radius) document.documentElement.style.setProperty("--card-radius", `${settings.card_radius}px`);
  else document.documentElement.style.removeProperty("--card-radius");

  if (settings.card_padding) document.documentElement.style.setProperty("--card-padding", `${settings.card_padding}px`);
  else document.documentElement.style.removeProperty("--card-padding");

  if (settings.card_gap) document.documentElement.style.setProperty("--card-gap", `${settings.card_gap}px`);
  else document.documentElement.style.removeProperty("--card-gap");

  // Sync legacy i18n keys used by useT()
  try {
    if (settings.app_name !== undefined) {
      localStorage.setItem("dev_app_name", String(settings.app_name ?? ""));
    }
    if (settings.app_subtitle !== undefined) {
      localStorage.setItem("dev_app_subtitle", String(settings.app_subtitle ?? ""));
    }
    if (settings.app_lang) {
      const prevLang = localStorage.getItem("dev_app_lang");
      if (!prevLang) {
        localStorage.setItem("dev_app_lang", settings.app_lang);
        window.dispatchEvent(new Event("app-lang-change"));
      }
    }
  } catch {}
}

// ─── Dispatch change event ────────────────────────────────────────────────────
function dispatchChange() {
  window.dispatchEvent(new CustomEvent("app-settings-changed", { detail: { ..._cache } }));
  // Also fire storage event for Layout compatibility
  window.dispatchEvent(new Event("storage"));
}

// ─── Debounce save queue ──────────────────────────────────────────────────────
const _saveTimers = {};
const _pendingSaves = {};
const _inFlightSaves = new Map();
let _saveStatus = "idle"; // idle | saving | saved | error
const _statusListeners = [];
let _lastErrorToastAt = 0;

function emitStatus(s) {
  _saveStatus = s;
  _statusListeners.forEach(fn => fn(s));
}

export function onSaveStatus(fn) {
  _statusListeners.push(fn);
  return () => { const i = _statusListeners.indexOf(fn); if (i>=0) _statusListeners.splice(i,1); };
}

export function getSaveStatus() { return _saveStatus; }

const _prevValues = {};

function flushSave(key) {
  if (USER_LOCAL_PREF_KEYS.has(key)) {
    clearDirtyKey(key);
    delete _pendingSaves[key];
    return Promise.resolve(true);
  }
  if (_pendingSaves[key] === undefined) {
    const existingFlight = _inFlightSaves.get(key);
    if (existingFlight) return existingFlight;
    const dirty = readDirtyMap();
    if (!(key in dirty)) return Promise.resolve(true);
    _pendingSaves[key] = dirty[key];
  }
  const value = _pendingSaves[key];
  delete _pendingSaves[key];
  clearTimeout(_saveTimers[key]);
  const previous = _prevValues[key] ?? ls.get(key) ?? "";
  ls.set(key, value);
  markKeyLocallySaved(key);
  emitStatus("saving");

  // Serialize writes to the same setting key so rapid edits never land out of order
  const prevFlight = _inFlightSaves.get(key);
  const run = (async () => {
    if (prevFlight) {
      await prevFlight.catch(() => {});
    }
    let ok = await dbSet(key, value, previous, _userEmail);
    if (!ok) {
      await new Promise(r => setTimeout(r, 400));
      ok = await dbSet(key, value, previous, _userEmail);
    }
    if (ok) {
      clearDirtyKey(key, value);
    }
    if (!ok) {
      emitStatus("error");
      const now = Date.now();
      if (now - _lastErrorToastAt > 6000) {
        _lastErrorToastAt = now;
        try {
          const activeLang = localStorage.getItem("dev_app_lang") || "ar";
          const msg = TRANSLATIONS[activeLang]?.cloudSaveError || TRANSLATIONS.ar.cloudSaveError;
          toast.error(msg);
        } catch {}
      }
    } else if (Object.keys(_pendingSaves).length === 0 && Object.keys(readDirtyMap()).length === 0) {
      emitStatus("saved");
      setTimeout(() => { if (_saveStatus === "saved") emitStatus("idle"); }, 2000);
    }
    return ok;
  })().finally(() => {
    if (_inFlightSaves.get(key) === run) {
      _inFlightSaves.delete(key);
    }
  });

  _inFlightSaves.set(key, run);
  return run;
}

/** Immediately flush every pending debounced setting and dirty key, awaiting all persistent saves */
export async function flushAllPendingSettings({ silent = false } = {}) {
  const dirty = readDirtyMap();
  Object.entries(dirty).forEach(([k, v]) => {
    if (USER_LOCAL_PREF_KEYS.has(k) || isVisitorLocalThemeChange(k)) {
      clearDirtyKey(k);
      return;
    }
    if (_pendingSaves[k] === undefined) {
      _pendingSaves[k] = v;
    }
  });
  const pendingKeys = Object.keys(_pendingSaves);
  pendingKeys.forEach((k) => clearTimeout(_saveTimers[k]));

  const existingFlights = Array.from(_inFlightSaves.entries())
    .filter(([k]) => !pendingKeys.includes(k))
    .map(([key, promise]) => ({ key, promise }));

  // Fast atomic batch path when multiple keys are queued at once (Branding, Colors, Backgrounds, etc.)
  if (pendingKeys.length > 0 && typeof entities.AppSettings.batchUpdate === "function") {
    const batchEntries = [];
    const batchValues = {};
    for (const k of pendingKeys) {
      const value = _pendingSaves[k];
      delete _pendingSaves[k];
      const previous = _prevValues[k] ?? ls.get(k) ?? "";
      ls.set(k, value);
      markKeyLocallySaved(k);
      batchValues[k] = value;
      batchEntries.push({
        id: k,
        setting_key: k,
        setting_value: String(value ?? ""),
        setting_type: "text",
        previous_value: previous ? String(previous) : "",
        changed_by: _userEmail || "admin",
      });
    }
    emitStatus("saving");
    let batchOk = false;
    let batchErrorMessage = "";
    try {
      const savedList = await entities.AppSettings.batchUpdate(batchEntries);
      if (Array.isArray(savedList)) {
        for (const row of savedList) {
          if (row?.setting_key && row?.updated_date) {
            recordKeyTimestamp(row.setting_key, String(row.updated_date));
          }
        }
      }
      batchOk = true;
    } catch (e) {
      batchErrorMessage = String(e?.message || "");
      const isAuthMissing =
        batchErrorMessage.includes("لم يتم تسجيل دخول") ||
        batchErrorMessage.includes("صلاحيات المشرف") ||
        batchErrorMessage.includes("401");
      if (isAuthMissing) {
        // Admin is not authenticated in Firebase/server yet — keep dirty keys queued without spamming errors
        batchOk = false;
      } else {
        if (!silent) {
          console.warn("Batch settings save failed, falling back to per-key save:", batchErrorMessage);
        }
        // Fallback: save individually
        const fallbackResults = await Promise.all(
          batchEntries.map((entry) =>
            dbSet(entry.setting_key, entry.setting_value, entry.previous_value, entry.changed_by)
          )
        );
        batchOk = fallbackResults.every(Boolean);
      }
    }

    if (batchOk) {
      Object.entries(batchValues).forEach(([k, v]) => clearDirtyKey(k, v));
    }

    const otherResults = await Promise.all(
      existingFlights.map(async ({ key, promise }) => ({ key, ok: (await promise) !== false }))
    );
    const failedKeys = [
      ...(batchOk ? [] : pendingKeys),
      ...otherResults.filter((r) => !r.ok).map((r) => r.key),
    ];

    if (failedKeys.length === 0) {
      emitStatus("saved");
      setTimeout(() => { if (_saveStatus === "saved") emitStatus("idle"); }, 2000);
    } else {
      emitStatus("error");
    }

    return {
      ok: failedKeys.length === 0,
      failedKeys,
      error:
        failedKeys.length > 0
          ? batchErrorMessage || `Failed to persist keys: ${failedKeys.join(", ")}`
          : undefined,
    };
  }

  const tracked = [
    ...pendingKeys.map((k) => ({ key: k, promise: flushSave(k) })),
    ...existingFlights,
  ];
  if (tracked.length === 0) return { ok: true, failedKeys: [] };

  const results = await Promise.all(
    tracked.map(async ({ key, promise }) => ({ key, ok: (await promise) !== false }))
  );
  const failedKeys = results.filter((r) => !r.ok).map((r) => r.key);
  return {
    ok: failedKeys.length === 0,
    failedKeys,
    error: failedKeys.length > 0 ? `Failed to persist keys: ${failedKeys.join(", ")}` : undefined,
  };
}

if (typeof window !== "undefined") {
  const flushOnLeave = () => {
    if (Object.keys(_pendingSaves).length > 0 || Object.keys(readDirtyMap()).length > 0) {
      flushAllPendingSettings({ silent: true }).catch(() => {});
    }
  };
  window.addEventListener("pagehide", flushOnLeave);
  window.addEventListener("beforeunload", flushOnLeave);
  window.addEventListener("online", flushOnLeave);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushOnLeave();
  });
}

// ─── Public API ───────────────────────────────────────────────────────────────

/** Get a setting value */
export function getSetting(key) {
  if (key in _cache && _cache[key] !== undefined && _cache[key] !== null) {
    return _cache[key];
  }
  return DEFAULT_SETTINGS[key] ?? "";
}

let _batchFlushTimer = null;
function scheduleBatchFlush(delayMs = 120) {
  if (_batchFlushTimer) clearTimeout(_batchFlushTimer);
  _batchFlushTimer = setTimeout(() => {
    _batchFlushTimer = null;
    flushAllPendingSettings().catch(() => {});
  }, delayMs);
}

/** Update a setting: applies instantly + persists locally & saves to DB */
export function setSetting(key, value) {
  const strVal = String(value ?? "");
  if (key === "app_lang") {
    try {
      localStorage.setItem("dev_app_lang", strVal);
    } catch {}
    _prevValues[key] = _cache[key] ?? "";
    _cache[key] = strVal;
    ls.set(key, strVal);
    clearDirtyKey(key);
    applySettingsToDom(_cache);
    try {
      window.dispatchEvent(new Event("app-lang-change"));
    } catch {}
    dispatchChange();
    return;
  }

  _prevValues[key] = _cache[key] ?? "";
  _cache[key] = strVal;
  ls.set(key, strVal);
  markKeyLocallySaved(key);

  // End-user local display preferences stay on-device and do not write to global AppSettings
  if (USER_LOCAL_PREF_KEYS.has(key) || isVisitorLocalThemeChange(key)) {
    if (isVisitorLocalThemeChange(key)) {
      try {
        localStorage.setItem("dau_user_local_theme_override", "1");
      } catch {}
    }
    clearDirtyKey(key);
    applySettingsToDom(_cache);
    dispatchChange();
    return;
  }

  markDirtyKey(key, strVal);
  applySettingsToDom(_cache);
  dispatchChange();

  // Unified debounced batch save to server catalog store + IndexedDB + Firestore
  clearTimeout(_saveTimers[key]);
  _pendingSaves[key] = strVal;
  scheduleBatchFlush(120);
}

/** Update multiple settings at once */
export function setSettings(obj) {
  const changed = [];
  let hasAnyChange = false;
  Object.entries(obj || {}).forEach(([k, v]) => {
    const strVal = String(v ?? "");
    _prevValues[k] = _cache[k] ?? "";
    _cache[k] = strVal;
    ls.set(k, strVal);
    markKeyLocallySaved(k);
    hasAnyChange = true;
    if (k === "app_lang") {
      try {
        localStorage.setItem("dev_app_lang", strVal);
        window.dispatchEvent(new Event("app-lang-change"));
      } catch {}
    }
    if (USER_LOCAL_PREF_KEYS.has(k) || isVisitorLocalThemeChange(k)) {
      if (isVisitorLocalThemeChange(k)) {
        try {
          localStorage.setItem("dau_user_local_theme_override", "1");
        } catch {}
      }
      clearDirtyKey(k);
      return;
    }
    markDirtyKey(k, strVal);
    changed.push([k, strVal]);
  });
  if (!hasAnyChange) return;
  applySettingsToDom(_cache);
  dispatchChange();
  changed.forEach(([k, strVal]) => {
    clearTimeout(_saveTimers[k]);
    _pendingSaves[k] = strVal;
  });
  if (changed.length > 0) {
    scheduleBatchFlush(120);
  }
}

/** Load settings on app start — DB is authoritative for synced config, local developer edits always win */
export async function loadSettings(userEmail) {
  _userEmail = userEmail || "";
  USER_LOCAL_PREF_KEYS.forEach((k) => clearDirtyKey(k));
  Object.keys(readDirtyMap()).forEach((k) => {
    if (isVisitorLocalThemeChange(k)) clearDirtyKey(k);
  });

  // 1. Apply localStorage immediately (fast path before DB resolves)
  const cached = ls.getAll();
  const dirty = readDirtyMap();
  const savedKeys = readSavedKeysSet();
  let legacyLang = "";
  try { legacyLang = localStorage.getItem("dev_app_lang") || ""; } catch {}
  if (legacyLang) cached.app_lang = legacyLang;

  _cache = { ...DEFAULT_SETTINGS, ...cached, ...dirty };
  applySettingsToDom(_cache);
  dispatchChange();

  // 2. Load from DB (force fresh Firestore bundle read so secondary devices get latest DevPanel edits immediately)
  const dbRes = await dbGetAllWithMeta(true);
  const dbData = dbRes?.map;
  if (dbData && Object.keys(dbData).length > 0) {
    const merged = { ...DEFAULT_SETTINGS, ...dbData };
    const latestLocal = ls.getAll();
    const latestSavedKeys = readSavedKeysSet();
    let latestLang = "";
    try { latestLang = localStorage.getItem("dev_app_lang") || ""; } catch {}
    if (latestLang) latestLocal.app_lang = latestLang;

    // Preserve device-local user display preferences if previously set
    USER_LOCAL_PREF_KEYS.forEach((k) => {
      const localVal = latestLocal[k] ?? cached[k];
      if (localVal !== undefined && localVal !== null && localVal !== "") {
        merged[k] = String(localVal);
      }
    });
    try {
      if (localStorage.getItem("dau_user_local_theme_override") === "1") {
        VISITOR_THEME_COLOR_KEYS.forEach((k) => {
          const localVal = latestLocal[k] ?? cached[k];
          if (localVal !== undefined) {
            merged[k] = String(localVal);
          }
        });
      }
    } catch {}

    // Only preserve locally saved developer edits if their recorded local timestamp is strictly newer than the DB record
    const localTsMap = readKeyTimestamps();
    const dbTsMap = dbRes?.timestamps || {};
    const allLocalSavedKeys = new Set([...Array.from(savedKeys), ...Array.from(latestSavedKeys)]);
    allLocalSavedKeys.forEach((k) => {
      if (k in latestLocal && latestLocal[k] !== undefined && latestLocal[k] !== null) {
        const localTs = localTsMap[k] || "";
        const dbTs = dbTsMap[k] || "";
        if (!dbTs || (localTs && localTs > dbTs)) {
          merged[k] = String(latestLocal[k]);
        } else if (dbTs) {
          recordKeyTimestamp(k, dbTs);
        }
      }
    });

    // Overlay persisted dirty edits + in-flight RAM edits so unsynced local changes are NEVER overwritten
    Object.entries(readDirtyMap()).forEach(([k, v]) => {
      merged[k] = String(v);
    });
    Object.entries(_pendingSaves).forEach(([k, v]) => {
      merged[k] = String(v);
    });
    _cache = merged;
    ls.setAll(_cache);
    applySettingsToDom(_cache);
    dispatchChange();
  }

  if (Object.keys(readDirtyMap()).length > 0 && (typeof navigator === "undefined" || navigator.onLine !== false)) {
    flushAllPendingSettings({ silent: true }).catch(() => {});
  }

  return _cache;
}

let _isRefreshingRemoteSettings = false;
export async function refreshSettingsFromRemote(forceRemote = false) {
  if (_isRefreshingRemoteSettings) return false;
  _isRefreshingRemoteSettings = true;
  try {
    const dbRes = await dbGetAllWithMeta(forceRemote);
    const dbData = dbRes?.map;
    if (!dbData || Object.keys(dbData).length === 0) return false;
    const merged = { ...DEFAULT_SETTINGS, ...dbData };
    const latestLocal = ls.getAll();
    const savedKeys = readSavedKeysSet();
    let latestLang = "";
    try { latestLang = localStorage.getItem("dev_app_lang") || ""; } catch {}
    if (latestLang) latestLocal.app_lang = latestLang;

    USER_LOCAL_PREF_KEYS.forEach((k) => {
      const localVal = latestLocal[k];
      if (localVal !== undefined && localVal !== null && localVal !== "") {
        merged[k] = String(localVal);
      }
    });
    try {
      if (localStorage.getItem("dau_user_local_theme_override") === "1") {
        VISITOR_THEME_COLOR_KEYS.forEach((k) => {
          const localVal = latestLocal[k];
          if (localVal !== undefined) {
            merged[k] = String(localVal);
          }
        });
      }
    } catch {}
    const localTsMap = readKeyTimestamps();
    const dbTsMap = dbRes?.timestamps || {};
    savedKeys.forEach((k) => {
      if (k in latestLocal && latestLocal[k] !== undefined && latestLocal[k] !== null) {
        const localTs = localTsMap[k] || "";
        const dbTs = dbTsMap[k] || "";
        if ((localTs && dbTs && localTs > dbTs) || _inFlightSaves.has(k)) {
          merged[k] = String(latestLocal[k]);
        } else if (dbTs) {
          recordKeyTimestamp(k, dbTs);
        }
      }
    });
    Object.entries(readDirtyMap()).forEach(([k, v]) => {
      merged[k] = String(v);
    });
    Object.entries(_pendingSaves).forEach(([k, v]) => {
      merged[k] = String(v);
    });

    const changed = Object.keys(merged).some((k) => (_cache[k] ?? "") !== (merged[k] ?? "")) ||
      Object.keys(_cache).some((k) => !(k in merged));
    if (!changed) return false;

    _cache = merged;
    ls.setAll(_cache);
    applySettingsToDom(_cache);
    dispatchChange();
    return true;
  } catch {
    // ignore refresh failures
    return false;
  } finally {
    _isRefreshingRemoteSettings = false;
  }
}

if (typeof window !== "undefined") {
  const onRemoteSettingsSignal = (e) => {
    if (e?.detail?.entity === "app_settings") {
      refreshSettingsFromRemote(false);
    }
  };
  window.addEventListener("dau_content_changed", onRemoteSettingsSignal);
  window.addEventListener("dau_bundle_remote_updated", onRemoteSettingsSignal);
}

/** Get all current settings */
export function getAllSettings() { return { ..._cache }; }

// ─── Subscribe to settings changes ────────────────────────────────────────────
export function subscribeToSettings(callback) {
  const handler = (e) => callback(e.detail || getAllSettings());
  window.addEventListener("app-settings-changed", handler);
  return () => window.removeEventListener("app-settings-changed", handler);
}

// ─── Legacy localStorage keys migration ───────────────────────────────────────
// Migrate old dev_* keys to new system on first run
export function migrateLegacySettings() {
  const legacyMap = {
    "dev_app_name":      "app_name",
    "dev_app_subtitle":  "app_subtitle",
    "dev_logo_url":      "logo_url",
    "dev_bg":            "color_bg",
    "dev_fg":            "color_fg",
    "dev_primary":       "color_primary",
    "dev_accent":        "color_accent",
    "dev_card":          "color_card",
    "dev_font_body":     "font_body",
    "dev_font_heading":  "font_heading",
    "dev_font_title":    "font_title",
    "dev_font_nav":      "font_nav",
    "dev_font_button":   "font_button",
    "dev_font_size":     "font_size",
    "dev_youtube_url":   "youtube_url",
    "dev_youtube_label": "youtube_label",
    "dev_youtube_sub":   "youtube_sub",
    "dev_app_lang":      "app_lang",
    "dev_dark_mode":     "dark_mode",
    "dev_show_dev_nav":  "show_dev_nav",
    "dev_categories":    "categories",
  };
  let migrated = false;
  Object.entries(legacyMap).forEach(([oldKey, newKey]) => {
    try {
      const v = localStorage.getItem(oldKey);
      if (v !== null && !ls.get(newKey)) {
        ls.set(newKey, v);
        migrated = true;
      }
    } catch(e) {}
  });
  if (migrated) ls.set("_migrated", "1");
}