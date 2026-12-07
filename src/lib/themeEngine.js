/**
 * Theme Engine — Professional dark/light/auto mode & color preset management
 *
 * Flow:
 * 1. On load → read from DB (via settingsStore) → apply to DOM
 * 2. On change → apply instantly to DOM → persist atomically via setSettings
 * 3. Auto mode → follows system preference in real-time
 * 4. Default preset ("tawhid_teal") always restores the exact DAR AL TAWHID Light & Dark palette
 */
import {
  getSetting,
  setSettings,
  subscribeToSettings,
  DEFAULT_SETTINGS,
} from "@/lib/settingsStore";

// ── Listeners ──────────────────────────────────────────────────────────────────
const _listeners = [];
let _mediaQuery = null;
let _currentMode = "dark"; // light | dark | auto

function notifyListeners(mode, isDark) {
  _listeners.forEach((fn) => fn({ mode, isDark }));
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
  if (mode === "dark") return true;
  if (mode === "light") return false;
  if (mode === "auto") return getSystemIsDark();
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

  // Subscribe to remote/settings changes
  subscribeToSettings((s) => {
    const sDark = s.dark_mode === "true";
    const sMode = s.theme_mode;
    const newMode = normalizeStoredMode(sMode, sDark);
    const dark = resolveIsDark(newMode);
    if (
      newMode !== _currentMode ||
      document.documentElement.classList.contains("dark") !== dark
    ) {
      _currentMode = newMode;
      applyTheme(dark);
      notifyListeners(newMode, dark);
    }
  });

  return { mode: _currentMode, isDark };
}

/** Get current theme mode */
export function getThemeMode() {
  return _currentMode;
}

/** Get resolved isDark boolean */
export function getIsDark() {
  return resolveIsDark(_currentMode);
}

/** Set theme mode: 'light' | 'dark' | 'auto' */
export function setThemeMode(mode) {
  const validMode =
    mode === "light" || mode === "dark" || mode === "auto" ? mode : "dark";
  _currentMode = validMode;
  const isDark =
    validMode === "dark"
      ? true
      : validMode === "light"
      ? false
      : getSystemIsDark();
  applyTheme(isDark);
  notifyListeners(validMode, isDark);

  // Persist both keys atomically so DOM colors & dark class stay in sync
  setSettings({
    theme_mode: validMode,
    dark_mode: String(isDark),
  });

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
    darkPrimary: "194 70% 27%",
    darkButton: "192 91% 36%",
    darkAccent: "186 94% 82%",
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
    darkButton: "158 75% 38%",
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
    darkButton: "192 85% 42%",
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
    darkButton: "217 85% 58%",
    darkAccent: "192 91% 55%",
  },
];

export function getActiveColorPresetId() {
  const isDark = getIsDark();
  const currentDarkPrimary = getSetting("color_dark_primary") || "";
  const currentDarkAccent = getSetting("color_dark_accent") || "";
  const currentLightPrimary = getSetting("color_primary") || "";

  if (isDark) {
    const darkMatch = THEME_COLOR_PRESETS.find(
      (p) =>
        p.darkPrimary === currentDarkPrimary &&
        (!currentDarkAccent || p.darkAccent === currentDarkAccent)
    );
    return darkMatch ? darkMatch.id : null;
  }

  const lightMatch = THEME_COLOR_PRESETS.find(
    (p) => p.lightPrimary === currentLightPrimary
  );
  return lightMatch ? lightMatch.id : null;
}

export function applyColorPreset(presetId) {
  const preset =
    THEME_COLOR_PRESETS.find((p) => p.id === presetId) || THEME_COLOR_PRESETS[0];

  const updates = {
    color_primary: preset.lightPrimary,
    color_button: preset.lightPrimary,
    color_secondary: preset.lightSecondary,
    color_accent: preset.lightAccent,
    color_dark_primary: preset.darkPrimary,
    color_dark_button: preset.darkButton || preset.darkPrimary,
    color_dark_accent: preset.darkAccent,
  };

  // When returning to the default DAR AL TAWHID preset, also restore exact base light & dark surfaces
  if (preset.id === "tawhid_teal") {
    updates.color_bg = DEFAULT_SETTINGS.color_bg;
    updates.color_fg = DEFAULT_SETTINGS.color_fg;
    updates.color_card = DEFAULT_SETTINGS.color_card;
    updates.color_border = DEFAULT_SETTINGS.color_border;
    updates.color_dark_bg = DEFAULT_SETTINGS.color_dark_bg;
    updates.color_dark_fg = DEFAULT_SETTINGS.color_dark_fg;
    updates.color_dark_card = DEFAULT_SETTINGS.color_dark_card;
    updates.color_dark_border = DEFAULT_SETTINGS.color_dark_border;
    updates.color_dark_secondary = DEFAULT_SETTINGS.color_dark_secondary;
  }

  setSettings(updates);
  return preset;
}

export function resetDefaultAppearanceColors() {
  return applyColorPreset("tawhid_teal");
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