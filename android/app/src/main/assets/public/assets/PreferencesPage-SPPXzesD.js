import { j as jsxRuntimeExports } from "./vendor-motion-Twd3POF1.js";
import { a as reactExports, aR as Bell, aj as Download, l as Check, aS as HardDrive, u as Trash2 } from "./vendor-icons-DzZG1Lhe.js";
import { b as useT, x as getSetting, e as getAccountEmail, Z as getDownloadedBookIds, j as toast, N as setSetting, d as base44, J as pushAccountData } from "./index-CeqlJ7fh.js";
import { S as SettingsPageHeader } from "./SettingsPageHeader-CxzIyEO0.js";
import "./vendor-firebase-eDa9uAq2.js";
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
  } catch {
  }
};
function PreferencesPage() {
  const t = useT();
  const [notifEnabled, setNotifEnabled] = reactExports.useState(
    () => lsGet("dau_notifications_enabled", "1") !== "0"
  );
  const [readingReminders, setReadingReminders] = reactExports.useState(
    () => lsGet("dau_notif_reading_reminders", "1") !== "0"
  );
  const [newContentNotif, setNewContentNotif] = reactExports.useState(
    () => lsGet("dau_notif_new_content", "1") !== "0"
  );
  const [announcementsNotif, setAnnouncementsNotif] = reactExports.useState(
    () => lsGet("dau_notif_announcements", "1") !== "0"
  );
  const [offlineCaching, setOfflineCaching] = reactExports.useState(
    () => getSetting("offline_mode") !== "false"
  );
  const [downloadQuality, setDownloadQuality] = reactExports.useState(
    () => lsGet("dau_download_quality", "high")
  );
  const [downloadedCount, setDownloadedCount] = reactExports.useState(0);
  const [storageEstimateText, setStorageEstimateText] = reactExports.useState("");
  const [clearingCache, setClearingCache] = reactExports.useState(false);
  const syncPreferencesToAccount = async (patch = {}) => {
    try {
      await base44.auth.updateMe(patch);
      const email = getAccountEmail();
      if (email) pushAccountData(email).catch(() => {
      });
    } catch {
    }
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
    } catch {
    }
  };
  reactExports.useEffect(() => {
    inspectStorage();
  }, []);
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
      } catch {
      }
      if (window.caches) {
        const keys = await window.caches.keys();
        await Promise.all(
          keys.filter((k) => k.includes("pdf") || k.includes("media")).map((k) => window.caches.delete(k))
        );
      }
      await inspectStorage();
      toast.success(t.prefCacheClearedToast);
    } finally {
      setClearingCache(false);
    }
  };
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "div",
    {
      dir: "rtl",
      className: "max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6",
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          SettingsPageHeader,
          {
            title: t.preferencesPageTitle,
            subtitle: t.preferencesPageSub
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("h2", { className: "text-base sm:text-lg font-bold text-foreground flex items-center gap-2", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Bell, { className: "w-5 h-5 text-primary" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.prefNotificationsSection })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "divide-y divide-border/70", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "py-3 first:pt-1 flex items-center justify-between gap-4", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-semibold text-foreground", children: t.prefEnableNotifications }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: t.prefEnableNotificationsDesc })
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(
                SwitchToggle,
                {
                  checked: notifEnabled,
                  onChange: toggleMasterNotifications
                }
              )
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "div",
              {
                className: `py-3 flex items-center justify-between gap-4 transition-opacity ${!notifEnabled ? "opacity-50 pointer-events-none" : ""}`,
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-semibold text-foreground", children: t.prefReadingReminders }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: t.prefReadingRemindersDesc })
                  ] }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx(
                    SwitchToggle,
                    {
                      checked: readingReminders,
                      onChange: (next) => toggleSubNotification(
                        "dau_notif_reading_reminders",
                        setReadingReminders,
                        next
                      )
                    }
                  )
                ]
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "div",
              {
                className: `py-3 flex items-center justify-between gap-4 transition-opacity ${!notifEnabled ? "opacity-50 pointer-events-none" : ""}`,
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-semibold text-foreground", children: t.prefNewContentNotif }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: t.prefNewContentNotifDesc })
                  ] }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx(
                    SwitchToggle,
                    {
                      checked: newContentNotif,
                      onChange: (next) => toggleSubNotification(
                        "dau_notif_new_content",
                        setNewContentNotif,
                        next
                      )
                    }
                  )
                ]
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "div",
              {
                className: `py-3 last:pb-1 flex items-center justify-between gap-4 transition-opacity ${!notifEnabled ? "opacity-50 pointer-events-none" : ""}`,
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-semibold text-foreground", children: t.prefAnnouncementsNotif }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: t.prefAnnouncementsNotifDesc })
                  ] }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx(
                    SwitchToggle,
                    {
                      checked: announcementsNotif,
                      onChange: (next) => toggleSubNotification(
                        "dau_notif_announcements",
                        setAnnouncementsNotif,
                        next
                      )
                    }
                  )
                ]
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("h2", { className: "text-base sm:text-lg font-bold text-foreground flex items-center gap-2", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Download, { className: "w-5 h-5 text-primary" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.prefDownloadSection })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "divide-y divide-border/70", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "py-3 first:pt-1 flex items-center justify-between gap-4", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-semibold text-foreground", children: t.prefOfflineCaching }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: t.prefOfflineCachingDesc })
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(
                SwitchToggle,
                {
                  checked: offlineCaching,
                  onChange: handleToggleOfflineCaching
                }
              )
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "py-3 space-y-2.5", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-semibold text-foreground", children: t.prefDownloadQuality }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-2 gap-2.5", children: [
                { id: "high", label: t.prefQualityHigh },
                { id: "standard", label: t.prefQualityStandard }
              ].map((q) => {
                const active = downloadQuality === q.id;
                return /* @__PURE__ */ jsxRuntimeExports.jsxs(
                  "button",
                  {
                    type: "button",
                    onClick: () => handleSelectDownloadQuality(q.id),
                    className: `py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-semibold transition-all flex items-center justify-center gap-2 ${active ? "bg-primary text-primary-foreground border-primary shadow-xs" : "bg-muted/40 text-foreground border-border hover:border-primary/40"}`,
                    children: [
                      active && /* @__PURE__ */ jsxRuntimeExports.jsx(Check, { className: "w-3.5 h-3.5" }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: q.label })
                    ]
                  },
                  q.id
                );
              }) })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "pt-4 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-3", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0", children: /* @__PURE__ */ jsxRuntimeExports.jsx(HardDrive, { className: "w-5 h-5" }) }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-semibold text-foreground", children: t.prefStorageSummary }),
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { className: "text-xs text-muted-foreground mt-0.5", children: [
                    (t.prefBooksSavedOfflineCount || "{count}").replace(
                      "{count}",
                      String(downloadedCount)
                    ),
                    storageEstimateText ? ` • ${storageEstimateText}` : ""
                  ] })
                ] })
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs(
                "button",
                {
                  type: "button",
                  disabled: clearingCache,
                  onClick: handleClearOfflineCache,
                  className: "inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-border hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive text-xs font-semibold text-foreground transition-colors shrink-0",
                  children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx(Trash2, { className: "w-3.5 h-3.5" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.prefClearCacheBtn })
                  ]
                }
              )
            ] })
          ] })
        ] })
      ]
    }
  );
}
function SwitchToggle({ checked, onChange }) {
  return /* @__PURE__ */ jsxRuntimeExports.jsx(
    "button",
    {
      type: "button",
      role: "switch",
      "aria-checked": checked,
      onClick: () => onChange(!checked),
      className: `relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${checked ? "bg-primary" : "bg-muted-foreground/30"}`,
      children: /* @__PURE__ */ jsxRuntimeExports.jsx(
        "span",
        {
          className: `pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${checked ? "-translate-x-5" : "translate-x-0"}`
        }
      )
    }
  );
}
export {
  PreferencesPage as default
};
