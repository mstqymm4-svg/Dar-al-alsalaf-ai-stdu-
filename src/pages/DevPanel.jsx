import { useState, useEffect, useMemo } from "react";
import {
  Shield, Lock,
  LayoutDashboard, BookOpen, Type, Palette, Layers, Sliders,
  Navigation, Image, Users, HardDrive, Archive, Activity, Zap, Settings, ChevronRight, Moon, Sun, Menu, X,
  ImagePlay, GalleryHorizontal, Paintbrush, Share2, WifiOff, Wrench, FlaskConical, MessageCircle, Search,
  Cloud, RefreshCw, AlertTriangle, Trophy
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { subscribeToSettings, flushAllPendingSettings, getSaveStatus, onSaveStatus } from "@/lib/settingsStore";
import { setThemeMode, getThemeState } from "@/lib/themeEngine";
import { auth, appClient } from "@/api/appClient";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { forceSyncNow } from "@/lib/contentSyncEngine";
import { apiUrl, getAuthHeaders } from "@/lib/apiBase";
import { useDevT } from "@/lib/i18n-dev";
import DevAutoTranslate from "@/components/dev/DevAutoTranslate";

// ─── Section Components ───────────────────────────────────────────────────────
import DevDashboard from "@/components/dev/DevDashboard";
import DevBooks from "@/components/dev/DevBooks";
import DevFonts from "@/components/dev/DevFonts";
import DevColors from "@/components/dev/DevColors";
import DevCards from "@/components/dev/DevCards";
import DevAppDesign from "@/components/dev/DevAppDesign";
import DevNavigation from "@/components/dev/DevNavigation";
import DevBranding from "@/components/dev/DevBranding";
import DevUsers from "@/components/dev/DevUsers";
import DevStorage from "@/components/dev/DevStorage";
import DevBackup from "@/components/dev/DevBackup";
import DevLogs from "@/components/dev/DevLogs";
import DevSecurity from "@/components/dev/DevSecurity";
import DevPerformance from "@/components/dev/DevPerformance";
import DevSystemSettings from "@/components/dev/DevSystemSettings";
import DevBackgroundLibrary from "@/components/dev/DevBackgroundLibrary";
import DevBackgroundManager from "@/components/dev/DevBackgroundManager";
import DevTheme from "@/components/dev/DevTheme";
import DevSocialChannels from "@/components/dev/DevSocialChannels";
import DevContactSettings from "@/components/dev/DevContactSettings";
import DevOffline from "@/components/dev/DevOffline";
import DevMaintenance from "@/components/dev/DevMaintenance";
import DevTesting from "@/components/dev/DevTesting";
import AdminCompetitionsPanel from "@/components/competitions/AdminCompetitionsPanel";

// ─── Font / Color exports (used by settingsStore) ─────────────────────────────
export { FONT_PRESETS, FONT_ROLES } from "@/lib/fontConstants";

// Developer Panel entry requires a verified Firebase Admin account so all Firestore & server edits work seamlessly.
const DEV_ADMIN_EMAILS = new Set(["daraltawhid25@gmail.com", "mstqymm4@gmail.com"]);
const isVerifiedFirebaseAdmin = (user) =>
  Boolean(user && user.emailVerified && DEV_ADMIN_EMAILS.has(String(user.email || "").toLowerCase().trim()));

// ─── Tab Definitions ──────────────────────────────────────────────────────────
const TAB_DEFS = [
  { id: "dashboard",    icon: LayoutDashboard },
  { id: "books",        icon: BookOpen },
  { id: "fonts",        icon: Type },
  { id: "colors",       icon: Palette },
  { id: "cards",        icon: Layers },
  { id: "app_design",   icon: Sliders },
  { id: "navigation",   icon: Navigation },
  { id: "branding",     icon: Image },
  { id: "users",        icon: Users },
  { id: "storage",      icon: HardDrive },
  { id: "backup",       icon: Archive },
  { id: "logs",         icon: Activity },
  { id: "security",     icon: Shield },
  { id: "performance",  icon: Zap },
  { id: "system",       icon: Settings },
  { id: "theme",        icon: Paintbrush },
  { id: "background",   icon: ImagePlay },
  { id: "bg_library",   icon: GalleryHorizontal },
  { id: "social",       icon: Share2 },
  { id: "competitions", icon: Trophy, labelFallback: "المسابقات" },
  { id: "contact",      icon: MessageCircle },
  { id: "offline",      icon: WifiOff },
  { id: "maintenance",  icon: Wrench },
  { id: "testing",      icon: FlaskConical },
];

const TAB_GROUP_DEFS = [
  { titleKey: "devGrpContent", ids: ["books", "competitions", "social", "contact"] },
  { titleKey: "devGrpDesign", ids: ["fonts", "colors", "cards", "app_design", "theme", "branding", "navigation", "background", "bg_library"] },
  { titleKey: "devGrpSystem", ids: ["users", "storage", "backup", "logs", "security", "performance", "system", "offline", "maintenance", "testing"] },
];

export default function DevPanel() {
  const dt = useDevT();
  const [unlocked, setUnlocked]           = useState(() => isVerifiedFirebaseAdmin(auth.currentUser));
  const [activeTab, setActiveTab]         = useState(() => {
    try {
      const t = new URLSearchParams(window.location.search).get("tab");
      if (t && TAB_DEFS.some((d) => d.id === t)) return t;
    } catch {}
    return "dashboard";
  });
  const [sidebarOpen, setSidebarOpen]     = useState(() => typeof window !== "undefined" && window.innerWidth >= 768);
  const [tabSearch, setTabSearch]         = useState("");
  const [darkMode, setDarkMode]           = useState(() => getThemeState().isDark);
  const [fbUser, setFbUser]               = useState(() => auth.currentUser);
  const [firebaseSigningIn, setFirebaseSigningIn] = useState(false);
  const [syncingCloud, setSyncingCloud]   = useState(false);
  const [saveStatus, setSaveStatus]       = useState(() => getSaveStatus());
  const [cloudSaveWarning, setCloudSaveWarning] = useState("");

  const tabs = useMemo(
    () => TAB_DEFS.map((t) => ({ ...t, label: dt[`tab_${t.id}`] || t.labelFallback || t.id })),
    [dt]
  );

  const tabGroups = useMemo(
    () => TAB_GROUP_DEFS.map((g) => ({ title: dt[g.titleKey], ids: g.ids })),
    [dt]
  );

  useEffect(() => {
    let active = true;
    const ensureServerSession = async (user) => {
      try {
        if (!user || typeof user.getIdToken !== "function") return;
        const idToken = await user.getIdToken();
        if (!idToken) return;
        const res = await fetch(apiUrl("/api/auth/exchange-firebase-token"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ idToken }),
        });
        const data = await res.json().catch(() => ({}));
        if (active && res.ok && data?.ok && data?.sessionToken) {
          try {
            localStorage.setItem("dau_session_token", data.sessionToken);
          } catch {}
        }
      } catch {}
    };

    const unsub = onAuthStateChanged(auth, (u) => {
      if (!active) return;
      setFbUser(u);
      if (isVerifiedFirebaseAdmin(u)) {
        setUnlocked(true);
        setCloudSaveWarning("");
        ensureServerSession(u);
      } else {
        setUnlocked(false);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    const unsub = subscribeToSettings(() => setDarkMode(getThemeState().isDark));
    const unsubStatus = onSaveStatus((s) => setSaveStatus(s));
    return () => { unsub(); unsubStatus(); };
  }, []);

  useEffect(() => {
    let lastWarnToastAt = 0;
    const onWarn = (e) => {
      const reason = e?.detail?.reason || "تعذر حفظ التعديلات في Firestore حالياً.";
      setCloudSaveWarning(reason);
      const now = Date.now();
      if (now - lastWarnToastAt > 6000) {
        lastWarnToastAt = now;
        toast.warning(reason);
      }
    };
    const onOk = () => setCloudSaveWarning("");
    const onOpenTab = (e) => {
      const targetTab = String(e?.detail?.tab || "").trim();
      if (targetTab && TAB_DEFS.some((d) => d.id === targetTab)) {
        setActiveTab(targetTab);
      }
    };
    window.addEventListener("dau_cloud_save_warning", onWarn);
    window.addEventListener("dau_cloud_save_ok", onOk);
    window.addEventListener("dau_open_dev_tab", onOpenTab);
    return () => {
      window.removeEventListener("dau_cloud_save_warning", onWarn);
      window.removeEventListener("dau_cloud_save_ok", onOk);
      window.removeEventListener("dau_open_dev_tab", onOpenTab);
    };
  }, []);

  const handleFirebaseSignIn = async () => {
    if (firebaseSigningIn) return;
    setFirebaseSigningIn(true);
    try {
      await appClient.auth.signInWithGoogle();
      const signed = auth.currentUser;
      setFbUser(signed);
      if (isVerifiedFirebaseAdmin(signed)) {
        setCloudSaveWarning("");
        setUnlocked(true);
        toast.success("تم تسجيل الدخول بحساب المشرف بنجاح — كل التعديلات تُحفظ تلقائياً في Firestore ✓");
      } else if (signed && !signed.emailVerified) {
        setUnlocked(false);
        toast.warning("بريد الحساب غير موثّق بعد. يرجى استخدام حساب مشرف موثّق.");
      } else if (signed) {
        setUnlocked(false);
        toast.error(`الحساب (${signed.email}) لا يملك صلاحية دخول لوحة المطور.`);
      }
    } catch (err) {
      toast.error(err?.message || "تعذر تسجيل الدخول بحساب Google حالياً.");
    } finally {
      setFirebaseSigningIn(false);
    }
  };

  const handleSyncCloud = async () => {
    setSyncingCloud(true);
    try {
      const settingsRes = await flushAllPendingSettings();
      await Promise.allSettled([
        appClient.entities.Book.flushPending?.(),
        appClient.entities.SocialChannel.flushPending?.(),
      ]);
      await forceSyncNow();
      if (settingsRes?.ok === false) {
        toast.warning(dt.devSyncPartialWarn);
      } else {
        toast.success(dt.devSyncSuccess);
      }
    } catch (e) {
      toast.error(dt.devSyncError + (e?.message || ""));
    } finally {
      setSyncingCloud(false);
    }
  };




  const handleToggleDark = () => {
    setThemeMode(getThemeState().isDark ? "light" : "dark");
  };

  // ── Lock screen (Firestore / Firebase Admin required on entry) ──
  if (!unlocked) return (
    <div className="min-h-[80vh] flex items-center justify-center px-4" dir="rtl">
      <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
        className="bg-card border border-border rounded-2xl p-8 w-full max-w-sm shadow-2xl">
        <div className="flex flex-col items-center mb-6">
          <div className="bg-primary/10 mb-4 rounded-2xl w-20 h-20 flex items-center justify-center ring-4 ring-primary/20">
            <Shield className="w-10 h-10 text-primary" />
          </div>
          <h1 className="text-2xl font-black">{dt.devCenterTitle}</h1>
          <p className="text-sm text-muted-foreground mt-1.5 text-center leading-relaxed">
            يتطلب دخول لوحة المطور تسجيل الدخول بحساب المشرف الموثّق في Firebase (Firestore)، وبعدها تُحفظ جميع تعديلاتك تلقائياً.
          </p>
        </div>
        <div className="space-y-3">
          {fbUser && !isVerifiedFirebaseAdmin(fbUser) && (
            <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive text-center leading-relaxed">
              الحساب الحالي (<strong>{fbUser.email}</strong>) لا يملك صلاحية دخول لوحة المطور. سجّل بحساب المشرف (mstqymm4@gmail.com أو daraltawhid25@gmail.com).
            </div>
          )}
          <Button
            onClick={handleFirebaseSignIn}
            disabled={firebaseSigningIn}
            className="w-full h-12 rounded-xl font-bold text-sm gap-2"
          >
            {firebaseSigningIn ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Cloud className="w-4 h-4" />
            )}
            تسجيل الدخول بحساب المشرف (Google)
          </Button>
          {fbUser && !isVerifiedFirebaseAdmin(fbUser) && (
            <Button
              variant="outline"
              onClick={async () => {
                try { await signOut(auth); } catch {}
              }}
              className="w-full h-10 rounded-xl text-xs"
            >
              تسجيل الخروج من الحساب الحالي
            </Button>
          )}
        </div>
      </motion.div>
    </div>
  );

  const ActiveSection = {
    dashboard:   DevDashboard,
    books:       DevBooks,
    fonts:       DevFonts,
    colors:      DevColors,
    cards:       DevCards,
    app_design:  DevAppDesign,
    navigation:  DevNavigation,
    branding:    DevBranding,
    users:       DevUsers,
    storage:     DevStorage,
    backup:      DevBackup,
    logs:        DevLogs,
    security:    DevSecurity,
    performance:  DevPerformance,
    system:       DevSystemSettings,
    theme:        DevTheme,
    background:   DevBackgroundManager,
    bg_library:   DevBackgroundLibrary,
    social:        DevSocialChannels,
    competitions:  AdminCompetitionsPanel,
    contact:       DevContactSettings,
    offline:       DevOffline,
    maintenance:   DevMaintenance,
    testing:       DevTesting,
  }[activeTab] || DevDashboard;

  return (
    <div className="flex min-h-[calc(100dvh-3.5rem)] md:h-[calc(100dvh-4rem)] md:overflow-hidden bg-background" dir="rtl">
      {/* Sidebar */}
      <AnimatePresence>
        {sidebarOpen && (
          <motion.aside
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 256, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="shrink-0 fixed md:relative top-14 md:top-0 bottom-0 right-0 max-w-[85vw] bg-card border-l border-border flex flex-col overflow-hidden z-40 shadow-2xl md:shadow-none"
            style={{ width: 256 }}
          >
            {/* Sidebar Header */}
            <div className="p-4 border-b border-border">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center shrink-0">
                  <Shield className="w-5 h-5 text-primary-foreground" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-black truncate">{dt.devCenterTitle}</p>
                  <p className="text-[10px] text-muted-foreground">{dt.devEnterpriseEdition}</p>
                </div>
              </div>
            </div>

            {/* Tab Search */}
            <div className="px-3 pt-3 pb-1">
              <div className="relative">
                <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <input
                  value={tabSearch}
                  onChange={(e) => setTabSearch(e.target.value)}
                  placeholder={dt.devQuickSearch}
                  className="w-full h-9 rounded-lg bg-muted border border-border pr-9 pl-3 text-xs outline-none focus:ring-1 focus:ring-primary/40 text-right" />
              </div>
            </div>

            {/* Nav Items */}
            <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
              {(() => {
                const q = tabSearch.trim().toLowerCase();
                const select = (id) => {
                  flushAllPendingSettings().catch(() => {});
                  setActiveTab(id);
                  if (window.innerWidth < 768) setSidebarOpen(false);
                };
                const TabBtn = ({ tab }) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button onClick={() => select(tab.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all text-right ${
                        isActive
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted"
                      }`}>
                      <tab.icon className="w-4 h-4 shrink-0" />
                      <span className="flex-1 text-right truncate">{tab.label}</span>
                      {isActive && <ChevronRight className="w-3 h-3 shrink-0 rotate-180" />}
                    </button>
                  );
                };
                if (q) {
                  const found = tabs.filter(tab => tab.label.toLowerCase().includes(q));
                  return found.length > 0
                    ? found.map(tab => <TabBtn key={tab.id} tab={tab} />)
                    : <p className="text-center text-xs text-muted-foreground py-6">{dt.devNoResults}</p>;
                }
                return (
                  <>
                    <TabBtn tab={tabs[0]} />
                    {tabGroups.map(group => (
                      <div key={group.title}>
                        <p className="text-[10px] font-bold text-muted-foreground/70 px-3 pt-4 pb-1">{group.title}</p>
                        {group.ids.map(id => {
                          const tab = tabs.find(t => t.id === id);
                          return tab ? <TabBtn key={tab.id} tab={tab} /> : null;
                        })}
                      </div>
                    ))}
                  </>
                );
              })()}
            </nav>

            {/* Sidebar Footer */}
            <div className="p-3 border-t border-border space-y-2">
              <button onClick={handleToggleDark}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm text-muted-foreground hover:text-foreground hover:bg-muted transition-colors">
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                <span>{darkMode ? dt.devDayMode : dt.devNightMode}</span>
              </button>
              <button onClick={async () => {
                  try {
                    await fetch(apiUrl("/api/dev/logout"), {
                      method: "POST",
                      headers: getAuthHeaders({ "Content-Type": "application/json" }),
                    });
                  } catch {}
                  try {
                    localStorage.removeItem("dau_session_token");
                  } catch {}
                  try {
                    await signOut(auth);
                  } catch {}
                  setUnlocked(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors">
                <Lock className="w-4 h-4" />
                <span>{dt.devLockPanel}</span>
              </button>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div className="md:hidden fixed inset-0 bg-black/40 z-30" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col md:overflow-hidden">
        {/* Top bar */}
        <header className="sticky top-14 md:static z-20 bg-card border-b border-border px-2.5 sm:px-4 py-2.5 sm:py-3 flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
          <button onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-2 rounded-lg hover:bg-muted transition-colors shrink-0">
            {sidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
          <div className="flex items-center gap-2 min-w-0">
            {(() => {
              const cur = tabs.find(t => t.id === activeTab);
              return cur ? (
                <>
                  <cur.icon className="w-4 h-4 text-primary shrink-0" />
                  <h1 className="font-bold text-sm truncate">{cur.label}</h1>
                </>
              ) : null;
            })()}
          </div>
          <div className="flex-1 min-w-[8px]" />
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleSyncCloud}
              disabled={syncingCloud}
              className="h-8 text-xs gap-1.5"
              title={dt.devSyncCloudTip}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingCloud ? "animate-spin text-primary" : ""}`} />
              <span className="hidden sm:inline">{dt.devSyncCloudBtn}</span>
            </Button>
            {fbUser && (
              <span className="text-[11px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-2.5 py-1 rounded-lg border border-emerald-500/20 flex items-center gap-1.5 font-medium">
                <Cloud className="w-3.5 h-3.5 text-emerald-600" />
                <span className="hidden md:inline">{fbUser.email}</span>
                <span className="md:hidden">{dt.devCloudConnectedShort}</span>
              </span>
            )}
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground px-1">
              <div className={`w-2 h-2 rounded-full ${
                saveStatus === "saving" ? "bg-amber-500 animate-pulse" :
                saveStatus === "error"  ? "bg-red-500" :
                cloudSaveWarning        ? "bg-amber-500" :
                saveStatus === "saved"  ? "bg-emerald-500" :
                "bg-emerald-500/80"
              }`} />
              <span className="hidden sm:inline">
                {saveStatus === "saving" ? dt.devSaving :
                 saveStatus === "error"  ? dt.devWaitingConnection :
                 cloudSaveWarning        ? "حفظ محلي فقط" :
                 saveStatus === "saved"  ? dt.devSavedCheck :
                 dt.devAutoSync}
              </span>
            </div>
          </div>
        </header>

        {/* Section Content */}
        <div className="flex-1 md:overflow-y-auto p-4 sm:p-6 pb-10">
          {(cloudSaveWarning || !fbUser || !fbUser.emailVerified) && (
            <div
              dir="rtl"
              className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed text-amber-800 dark:text-amber-200 flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="space-y-1">
                {cloudSaveWarning ? (
                  <p className="font-semibold">{cloudSaveWarning}</p>
                ) : (
                  <p className="font-semibold">
                    {!fbUser
                      ? "تنبيه: أنت داخل بكلمة مرور لوحة المطور فقط دون تسجيل دخول Firebase."
                      : "تنبيه: بريد حساب Firebase الحالي غير موثّق."}
                  </p>
                )}
                {(!fbUser || !fbUser.emailVerified) && (
                  <div className="space-y-2 pt-0.5">
                    <p className="opacity-90">
                      للحفظ الدائم في Firestore، سجّل الدخول مباشرة بحساب مشرف موثّق في Google (مثل mstqymm4@gmail.com).
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      disabled={firebaseSigningIn}
                      onClick={handleFirebaseSignIn}
                      className="h-8 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white"
                    >
                      {firebaseSigningIn ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin ml-1.5" />
                      ) : (
                        <Cloud className="w-3.5 h-3.5 ml-1.5" />
                      )}
                      تسجيل الدخول بـ Google (Firebase)
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}
          <DevAutoTranslate lang={dt.langCode}>
            <ActiveSection />
          </DevAutoTranslate>
        </div>
      </div>
    </div>
  );
}