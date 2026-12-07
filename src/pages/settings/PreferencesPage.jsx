import { useState, useEffect } from "react";
import {
  Bell,
  BookOpen,
  Video,
  Download,
  Type,
  HardDrive,
  Trash2,
  Check,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { useT } from "@/lib/i18n";
import { getSetting, setSetting } from "@/lib/settingsStore";
import { getAccountEmail, getDownloadedBookIds } from "@/lib/activeUser";
import { pushAccountData } from "@/lib/accountSync";
import SettingsPageHeader from "@/components/settings/SettingsPageHeader";

const lsGet = (key, fallback) => {
  try {
    const val = localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch {
    return fallback;
  }
};

const lsSet = (key, val) => {
  try {
    localStorage.setItem(key, String(val));
  } catch {}
};

export default function PreferencesPage() {
  const t = useT();

  // A. Notifications
  const [notifEnabled, setNotifEnabled] = useState(
    () => lsGet("dau_notifications_enabled", "1") !== "0"
  );
  const [readingReminders, setReadingReminders] = useState(
    () => lsGet("dau_notif_reading_reminders", "1") !== "0"
  );
  const [newContentNotif, setNewContentNotif] = useState(
    () => lsGet("dau_notif_new_content", "1") !== "0"
  );
  const [announcementsNotif, setAnnouncementsNotif] = useState(
    () => lsGet("dau_notif_announcements", "1") !== "0"
  );

  // B. Reading Preferences
  const [readingLayout, setReadingLayout] = useState(() =>
    lsGet("dau_reader_viewmode", "vertical")
  );
  const [pageFit, setPageFit] = useState(() =>
    lsGet("dau_reader_fitmode", "width")
  );
  const [readerTheme, setReaderTheme] = useState(() =>
    lsGet("dau_reader_theme", "light")
  );
  const [fontSize, setFontSize] = useState(
    () => getSetting("font_size") || "16"
  );
  const [rememberReadingPos, setRememberReadingPos] = useState(
    () => lsGet("dau_remember_reading_pos", "1") !== "0"
  );

  // C. Video Preferences
  const [videoAutoplay, setVideoAutoplay] = useState(
    () => lsGet("dau_video_autoplay", "1") !== "0"
  );
  const [videoSpeed, setVideoSpeed] = useState(() =>
    lsGet("dau_video_default_speed", "1")
  );
  const [videoLoop, setVideoLoop] = useState(
    () => lsGet("dau_video_default_loop", "0") === "1"
  );

  // D. Download & Storage Preferences
  const [offlineCaching, setOfflineCaching] = useState(
    () => getSetting("offline_mode") !== "false"
  );
  const [downloadQuality, setDownloadQuality] = useState(() =>
    lsGet("dau_download_quality", "high")
  );
  const [downloadedCount, setDownloadedCount] = useState(0);
  const [storageEstimateText, setStorageEstimateText] = useState("");
  const [clearingCache, setClearingCache] = useState(false);

  const syncPreferencesToAccount = async (patch = {}) => {
    try {
      await base44.auth.updateMe(patch);
      const email = getAccountEmail();
      if (email) pushAccountData(email).catch(() => {});
    } catch {}
  };

  const inspectStorage = async () => {
    const email = getAccountEmail();
    const dlIds = getDownloadedBookIds(email);
    setDownloadedCount(dlIds.length);
    try {
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        const usedMb = ((est.usage || 0) / (1024 * 1024)).toFixed(1);
        setStorageEstimateText(`${usedMb} MB`);
      }
    } catch {}
  };

  useEffect(() => {
    inspectStorage();
  }, []);

  // Handlers — Notifications
  const toggleMasterNotifications = async (next) => {
    setNotifEnabled(next);
    lsSet("dau_notifications_enabled", next ? "1" : "0");
    await syncPreferencesToAccount({ notifications_enabled: next });
    toast.success(next ? t.notificationsEnabled : t.notificationsDisabled);
  };

  const toggleSubNotification = (key, setter, next) => {
    setter(next);
    lsSet(key, next ? "1" : "0");
    syncPreferencesToAccount({ [key]: next });
  };

  // Handlers — Reading
  const handleSelectLayout = (layout) => {
    setReadingLayout(layout);
    lsSet("dau_reader_viewmode", layout);
    syncPreferencesToAccount({ reader_viewmode: layout });
  };

  const handleSelectPageFit = (fit) => {
    setPageFit(fit);
    lsSet("dau_reader_fitmode", fit);
    syncPreferencesToAccount({ reader_fitmode: fit });
  };

  const handleSelectReaderTheme = (th) => {
    setReaderTheme(th);
    lsSet("dau_reader_theme", th);
    syncPreferencesToAccount({ reader_theme: th });
  };

  const handleSelectFontSize = (sz) => {
    setFontSize(sz);
    setSetting("font_size", sz);
    lsSet("dau_reader_fontsize", sz);
  };

  const handleToggleRememberPos = (next) => {
    setRememberReadingPos(next);
    lsSet("dau_remember_reading_pos", next ? "1" : "0");
    syncPreferencesToAccount({ remember_reading_pos: next });
  };

  // Handlers — Video
  const handleToggleAutoplay = (next) => {
    setVideoAutoplay(next);
    lsSet("dau_video_autoplay", next ? "1" : "0");
    syncPreferencesToAccount({ video_autoplay: next });
  };

  const handleSelectVideoSpeed = (spd) => {
    setVideoSpeed(spd);
    lsSet("dau_video_default_speed", spd);
    syncPreferencesToAccount({ video_default_speed: spd });
  };

  const handleToggleVideoLoop = (next) => {
    setVideoLoop(next);
    lsSet("dau_video_default_loop", next ? "1" : "0");
    syncPreferencesToAccount({ video_default_loop: next });
  };

  // Handlers — Downloads
  const handleToggleOfflineCaching = (next) => {
    setOfflineCaching(next);
    setSetting("offline_mode", String(next));
  };

  const handleSelectDownloadQuality = (q) => {
    setDownloadQuality(q);
    lsSet("dau_download_quality", q);
    syncPreferencesToAccount({ download_quality: q });
  };

  const handleClearOfflineCache = async () => {
    setClearingCache(true);
    try {
      const email = getAccountEmail();
      try {
        localStorage.removeItem(`dau_downloads_${email || "guest@local"}`);
        localStorage.removeItem("dau_downloads_guest@local");
      } catch {}
      if (window.caches) {
        const keys = await window.caches.keys();
        await Promise.all(
          keys
            .filter((k) => k.includes("pdf") || k.includes("media"))
            .map((k) => window.caches.delete(k))
        );
      }
      await inspectStorage();
      toast.success(t.prefCacheClearedToast);
    } finally {
      setClearingCache(false);
    }
  };

  const readerThemeStyles = {
    light: { bg: "#FFFFFF", text: "#0F172A", border: "#E2E8F0" },
    sepia: { bg: "#FBF0D9", text: "#433422", border: "#E6D5B8" },
    dusk: { bg: "#1E293B", text: "#E2E8F0", border: "#334155" },
    dark: { bg: "#0F172A", text: "#F8FAFC", border: "#1E293B" },
  };
  const activePreviewStyle =
    readerThemeStyles[readerTheme] || readerThemeStyles.light;

  const layoutLabelMap = {
    vertical: t.prefLayoutVertical,
    single: t.prefLayoutSingle,
    spread: t.prefLayoutSpread,
  };
  const fitLabelMap = {
    width: t.prefFitWidth,
    page: t.prefFitPage,
  };

  return (
    <div
      dir="rtl"
      className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6"
    >
      <SettingsPageHeader
        title={t.preferencesPageTitle}
        subtitle={t.preferencesPageSub}
      />

      {/* A. Notifications Section */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <h2 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
          <Bell className="w-5 h-5 text-primary" />
          <span>{t.prefNotificationsSection}</span>
        </h2>

        <div className="divide-y divide-border/70">
          {/* Master Toggle */}
          <div className="py-3 first:pt-1 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-foreground">
                {t.prefEnableNotifications}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t.prefEnableNotificationsDesc}
              </p>
            </div>
            <SwitchToggle
              checked={notifEnabled}
              onChange={toggleMasterNotifications}
            />
          </div>

          {/* Reading Reminders */}
          <div
            className={`py-3 flex items-center justify-between gap-4 transition-opacity ${
              !notifEnabled ? "opacity-50 pointer-events-none" : ""
            }`}
          >
            <div>
              <p className="text-sm font-semibold text-foreground">
                {t.prefReadingReminders}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t.prefReadingRemindersDesc}
              </p>
            </div>
            <SwitchToggle
              checked={readingReminders}
              onChange={(next) =>
                toggleSubNotification(
                  "dau_notif_reading_reminders",
                  setReadingReminders,
                  next
                )
              }
            />
          </div>

          {/* New Content Notifications */}
          <div
            className={`py-3 flex items-center justify-between gap-4 transition-opacity ${
              !notifEnabled ? "opacity-50 pointer-events-none" : ""
            }`}
          >
            <div>
              <p className="text-sm font-semibold text-foreground">
                {t.prefNewContentNotif}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t.prefNewContentNotifDesc}
              </p>
            </div>
            <SwitchToggle
              checked={newContentNotif}
              onChange={(next) =>
                toggleSubNotification(
                  "dau_notif_new_content",
                  setNewContentNotif,
                  next
                )
              }
            />
          </div>

          {/* Application Announcements */}
          <div
            className={`py-3 last:pb-1 flex items-center justify-between gap-4 transition-opacity ${
              !notifEnabled ? "opacity-50 pointer-events-none" : ""
            }`}
          >
            <div>
              <p className="text-sm font-semibold text-foreground">
                {t.prefAnnouncementsNotif}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t.prefAnnouncementsNotifDesc}
              </p>
            </div>
            <SwitchToggle
              checked={announcementsNotif}
              onChange={(next) =>
                toggleSubNotification(
                  "dau_notif_announcements",
                  setAnnouncementsNotif,
                  next
                )
              }
            />
          </div>
        </div>
      </div>

      {/* B. Reading Preferences Section */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
        <h2 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
          <BookOpen className="w-5 h-5 text-primary" />
          <span>{t.prefReadingSection}</span>
        </h2>

        {/* Default Reading Layout */}
        <div className="space-y-2">
          <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wide">
            {t.prefDefaultLayout}
          </label>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { id: "vertical", label: t.prefLayoutVertical },
              { id: "single", label: t.prefLayoutSingle },
              { id: "spread", label: t.prefLayoutSpread },
            ].map((opt) => {
              const active = readingLayout === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectLayout(opt.id)}
                  className={`py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-semibold transition-all ${
                    active
                      ? "bg-primary text-primary-foreground border-primary shadow-xs"
                      : "bg-muted/40 text-foreground border-border hover:border-primary/40"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Page Fit Mode */}
        <div className="space-y-2">
          <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wide">
            {t.prefPageFit}
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            {[
              { id: "width", label: t.prefFitWidth },
              { id: "page", label: t.prefFitPage },
            ].map((opt) => {
              const active = pageFit === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectPageFit(opt.id)}
                  className={`py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-semibold transition-all ${
                    active
                      ? "bg-primary text-primary-foreground border-primary shadow-xs"
                      : "bg-muted/40 text-foreground border-border hover:border-primary/40"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Reading Paper Theme */}
        <div className="space-y-2">
          <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wide">
            {t.prefReaderTheme}
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {[
              {
                id: "light",
                label: t.prefReaderThemeLight,
                swatch: "#FFFFFF",
                fg: "#0F172A",
              },
              {
                id: "sepia",
                label: t.prefReaderThemeSepia,
                swatch: "#FBF0D9",
                fg: "#433422",
              },
              {
                id: "dusk",
                label: t.prefReaderThemeDusk,
                swatch: "#1E293B",
                fg: "#E2E8F0",
              },
              {
                id: "dark",
                label: t.prefReaderThemeDark,
                swatch: "#0F172A",
                fg: "#F8FAFC",
              },
            ].map((opt) => {
              const active = readerTheme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectReaderTheme(opt.id)}
                  className={`p-2.5 rounded-xl border-2 flex items-center gap-2.5 transition-all ${
                    active
                      ? "border-primary bg-primary/5 shadow-xs"
                      : "border-border bg-card hover:border-primary/40"
                  }`}
                >
                  <span
                    className="w-6 h-6 rounded-lg border border-black/15 shrink-0 flex items-center justify-center text-[11px] font-bold"
                    style={{ backgroundColor: opt.swatch, color: opt.fg }}
                  >
                    Aa
                  </span>
                  <span className="text-xs font-semibold text-foreground truncate">
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Font Size */}
        <div className="space-y-2">
          <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
            <Type className="w-3.5 h-3.5 text-primary" />
            <span>{t.fontSize}</span>
          </label>
          <div className="grid grid-cols-4 gap-2.5">
            {[
              { size: "14", label: t.fontSmall },
              { size: "16", label: t.fontMedium },
              { size: "18", label: t.fontLarge },
              { size: "20", label: t.fontXLarge },
            ].map((opt) => {
              const active = fontSize === opt.size;
              return (
                <button
                  key={opt.size}
                  type="button"
                  onClick={() => handleSelectFontSize(opt.size)}
                  className={`py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-semibold transition-all ${
                    active
                      ? "bg-primary text-primary-foreground border-primary shadow-xs"
                      : "bg-muted/40 text-foreground border-border hover:border-primary/40"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Remember Last Reading Position */}
        <div className="pt-2 border-t border-border/70 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-foreground">
              {t.prefRememberPosition}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t.prefRememberPositionDesc}
            </p>
          </div>
          <SwitchToggle
            checked={rememberReadingPos}
            onChange={handleToggleRememberPos}
          />
        </div>

        {/* Live Reading Preview */}
        <div className="pt-2">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-primary" />
              <span>{t.prefReadingLivePreview}</span>
            </span>
            <span className="text-[11px] font-mono text-muted-foreground">
              {layoutLabelMap[readingLayout] || readingLayout} • {fitLabelMap[pageFit] || pageFit} • {fontSize}px
            </span>
          </div>
          <div
            className="p-4 rounded-2xl border transition-all"
            style={{
              backgroundColor: activePreviewStyle.bg,
              color: activePreviewStyle.text,
              borderColor: activePreviewStyle.border,
              fontSize: `${fontSize}px`,
            }}
          >
            <p className="font-bold mb-1">{t.prefPreviewHeading}</p>
            <p className="opacity-85 leading-relaxed text-[0.92em]">
              {t.prefPreviewBody}
            </p>
          </div>
        </div>
      </div>

      {/* C. Video Preferences Section */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <h2 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
          <Video className="w-5 h-5 text-primary" />
          <span>{t.prefVideoSection}</span>
        </h2>

        <div className="divide-y divide-border/70">
          {/* Autoplay */}
          <div className="py-3 first:pt-1 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-foreground">
                {t.prefVideoAutoplay}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t.prefVideoAutoplayDesc}
              </p>
            </div>
            <SwitchToggle
              checked={videoAutoplay}
              onChange={handleToggleAutoplay}
            />
          </div>

          {/* Loop by Default */}
          <div className="py-3 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-foreground">
                {t.prefVideoDefaultLoop}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t.prefVideoDefaultLoopDesc}
              </p>
            </div>
            <SwitchToggle
              checked={videoLoop}
              onChange={handleToggleVideoLoop}
            />
          </div>

          {/* Default Playback Speed */}
          <div className="py-3 last:pb-1 space-y-2.5">
            <p className="text-sm font-semibold text-foreground">
              {t.prefVideoDefaultSpeed}
            </p>
            <div className="grid grid-cols-5 gap-2">
              {["0.75", "1", "1.25", "1.5", "2"].map((spd) => {
                const active = videoSpeed === spd;
                return (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => handleSelectVideoSpeed(spd)}
                    className={`py-2 rounded-xl border text-xs font-bold font-mono transition-all ${
                      active
                        ? "bg-primary text-primary-foreground border-primary shadow-xs"
                        : "bg-muted/40 text-foreground border-border hover:border-primary/40"
                    }`}
                  >
                    <span dir="ltr">{spd}x</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* D. Download & Storage Preferences Section */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <h2 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
          <Download className="w-5 h-5 text-primary" />
          <span>{t.prefDownloadSection}</span>
        </h2>

        <div className="divide-y divide-border/70">
          {/* Automatic Offline Caching */}
          <div className="py-3 first:pt-1 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-foreground">
                {t.prefOfflineCaching}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t.prefOfflineCachingDesc}
              </p>
            </div>
            <SwitchToggle
              checked={offlineCaching}
              onChange={handleToggleOfflineCaching}
            />
          </div>

          {/* Download Quality */}
          <div className="py-3 space-y-2.5">
            <p className="text-sm font-semibold text-foreground">
              {t.prefDownloadQuality}
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { id: "high", label: t.prefQualityHigh },
                { id: "standard", label: t.prefQualityStandard },
              ].map((q) => {
                const active = downloadQuality === q.id;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => handleSelectDownloadQuality(q.id)}
                    className={`py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-semibold transition-all flex items-center justify-center gap-2 ${
                      active
                        ? "bg-primary text-primary-foreground border-primary shadow-xs"
                        : "bg-muted/40 text-foreground border-border hover:border-primary/40"
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5" />}
                    <span>{q.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Storage Summary & Clear Cache */}
          <div className="pt-4 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <HardDrive className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">
                  {t.prefStorageSummary}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {(t.prefBooksSavedOfflineCount || "{count}").replace(
                    "{count}",
                    String(downloadedCount)
                  )}
                  {storageEstimateText ? ` • ${storageEstimateText}` : ""}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={clearingCache}
              onClick={handleClearOfflineCache}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-border hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive text-xs font-semibold text-foreground transition-colors shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t.prefClearCacheBtn}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SwitchToggle({ checked, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
        checked ? "bg-primary" : "bg-muted-foreground/30"
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
          checked ? "-translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}
