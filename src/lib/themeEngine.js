/**
 * Theme Engine — Professional dark/light/auto mode management
 * 
 * Flow:
 * 1. On load → read from DB (via settingsStore) → apply to DOM
 * 2. On change → apply instantly to DOM → save to DB
 * 3. Auto mode → follows system preference in real-time
 */
import { getSetting, setSetting, subscribeToSettings } from "@/lib/settingsStore";

// ── Listeners ──────────────────────────────────────────────────────────────────
const _listeners = [];
let _mediaQuery = null;
let _currentMode = "light"; // light | dark | auto

function notifyListeners(mode, isDark) {
  _listeners.forEach(fn => fn({ mode, isDark }));
}

function applyTheme(isDark) {
  const root = document.documentElement;
  if (isDark) {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
}

function getSystemIsDark() {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

function resolveIsDark(mode) {
  if (mode === "dark")  return true;
  if (mode === "light") return false;
  if (mode === "auto")  return getSystemIsDark();
  if (getSetting("dark_mode") === "true") return true;
  return getSystemIsDark();
}

function normalizeStoredMode(storedMode, storedDark) {
  if (storedMode === "light" || storedMode === "dark" || storedMode === "auto") {
    return storedMode;
  }
  return storedDark ? "dark" : "light";
}

// ── Media query listener for auto mode ────────────────────────────────────────
function setupMediaQuery() {
  if (_mediaQuery) {
    _mediaQuery.removeEventListener("change", onSystemChange);
  }
  _mediaQuery = window.matchMedia?.("(prefers-color-scheme: dark)");
  _mediaQuery?.addEventListener("change", onSystemChange);
}

function onSystemChange(e) {
  if (_currentMode === "auto") {
    applyTheme(e.matches);
    notifyListeners("auto", e.matches);
  }
}

// ── Public API ─────────────────────────────────────────────────────────────────

/** Initialize — call once on app start */
export function initThemeEngine() {
  setupMediaQuery();

  const storedDark = getSetting("dark_mode") === "true";
  const storedMode = getSetting("theme_mode");
  const rawMode = normalizeStoredMode(storedMode, storedDark);
  _currentMode = rawMode;
  const isDark = resolveIsDark(rawMode);
  applyTheme(isDark);

  // Subscribe to remote changes (e.g. another tab)
  subscribeToSettings((s) => {
    const sDark = s.dark_mode === "true";
    const sMode = s.theme_mode;
    const newMode = normalizeStoredMode(sMode, sDark);
    const dark = resolveIsDark(newMode);
    if (newMode !== _currentMode || document.documentElement.classList.contains("dark") !== dark) {
      _currentMode = newMode;
      applyTheme(dark);
      notifyListeners(newMode, dark);
    }
  });

  return { mode: _currentMode, isDark };
}

/** Get current theme mode */
export function getThemeMode() { return _currentMode; }

/** Get resolved isDark boolean */
export function getIsDark() { return resolveIsDark(_currentMode); }

/** Set theme mode: 'light' | 'dark' | 'auto' */
export function setThemeMode(mode) {
  const validMode = mode === "light" || mode === "dark" || mode === "auto" ? mode : "dark";
  _currentMode = validMode;
  const isDark = validMode === "dark" ? true : validMode === "light" ? false : getSystemIsDark();
  applyTheme(isDark);
  notifyListeners(validMode, isDark);

  // Persist both keys
  setSetting("theme_mode", validMode);
  setSetting("dark_mode", String(isDark));

  return isDark;
}

/** Primary accent color presets consistent with DAR AL TAWHID branding */
export const THEME_COLOR_PRESETS = [
  {
    id: "tawhid_teal",
    nameEn: "Tawhid Teal (Default)",
    nameAr: "الفيروزي الأصيل (الافتراضي)",
    hex: "#155E75",
    secondaryHex: "#0891B2",
    accentHex: "#A5F3FC",
    lightPrimary: "194 70% 27%",
    lightSecondary: "192 91% 36%",
    lightAccent: "186 94% 82%",
    darkPrimary: "158 94% 33%",
    darkAccent: "43 80% 55%",
  },
  {
    id: "islamic_emerald",
    nameEn: "Islamic Emerald",
    nameAr: "الزمردي الإسلامي",
    hex: "#047857",
    secondaryHex: "#10B981",
    accentHex: "#A7F3D0",
    lightPrimary: "160 84% 24%",
    lightSecondary: "160 84% 39%",
    lightAccent: "152 76% 80%",
    darkPrimary: "158 75% 38%",
    darkAccent: "43 80% 55%",
  },
  {
    id: "ocean_cyan",
    nameEn: "Ocean Cyan",
    nameAr: "السماوي المحيطي",
    hex: "#0891B2",
    secondaryHex: "#06B6D4",
    accentHex: "#CFFAFE",
    lightPrimary: "192 91% 36%",
    lightSecondary: "189 94% 43%",
    lightAccent: "185 96% 90%",
    darkPrimary: "192 85% 42%",
    darkAccent: "186 94% 82%",
  },
  {
    id: "royal_navy",
    nameEn: "Royal Navy",
    nameAr: "الكحلي الملكي",
    hex: "#1E3A8A",
    secondaryHex: "#2563EB",
    accentHex: "#BFDBFE",
    lightPrimary: "224 64% 33%",
    lightSecondary: "221 83% 53%",
    lightAccent: "213 94% 87%",
    darkPrimary: "217 85% 58%",
    darkAccent: "192 91% 55%",
  },
];

export function getActiveColorPresetId() {
  const currentPrimary = getSetting("color_primary") || "194 70% 27%";
  const found = THEME_COLOR_PRESETS.find((p) => p.lightPrimary === currentPrimary);
  return found ? found.id : "tawhid_teal";
}

export function applyColorPreset(presetId) {
  const preset = THEME_COLOR_PRESETS.find((p) => p.id === presetId) || THEME_COLOR_PRESETS[0];
  setSetting("color_primary", preset.lightPrimary);
  setSetting("color_button", preset.lightPrimary);
  setSetting("color_secondary", preset.lightSecondary);
  setSetting("color_accent", preset.lightAccent);
  setSetting("color_dark_primary", preset.darkPrimary);
  setSetting("color_dark_accent", preset.darkAccent);
  return preset;
}

/** Subscribe to theme changes */
export function subscribeToTheme(callback) {
  _listeners.push(callback);
  return () => {
    const i = _listeners.indexOf(callback);
    if (i >= 0) _listeners.splice(i, 1);
  };
}

/** Hook-friendly: returns current state */
export function getThemeState() {
  return {
    mode: _currentMode,
    isDark: resolveIsDark(_currentMode),
  };
}