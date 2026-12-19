import { useState, useEffect } from "react";
import {
  Bell,
  Download,
  HardDrive,
  Trash2,
  Check,
} from "lucide-react";
import { toast } from "sonner";
import { appClient } from "@/api/appClient";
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
      await appClient.auth.updateMe(patch);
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
