import { useState, useEffect, useMemo } from "react";
import {
  Shield, Lock, Eye, EyeOff,
  LayoutDashboard, BookOpen, Type, Palette, Layers, Sliders,
  Navigation, Image, Users, HardDrive, Archive, Activity, Zap, Settings, ChevronRight, Moon, Sun, Menu, X,
  ImagePlay, GalleryHorizontal, Paintbrush, Share2, Video, WifiOff, Wrench, FlaskConical, MessageCircle, Search,
  Cloud, RefreshCw, Download, Copy, Smartphone, Check, AlertTriangle
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { subscribeToSettings, flushAllPendingSettings, getSaveStatus, onSaveStatus } from "@/lib/settingsStore";
import { setThemeMode, getThemeState } from "@/lib/themeEngine";
import { auth, appClient } from "@/api/appClient";
import { onAuthStateChanged } from "firebase/auth";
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
import DevVideos from "@/components/dev/DevVideos";
import DevContactSettings from "@/components/dev/DevContactSettings";
import DevOffline from "@/components/dev/DevOffline";
import DevMaintenance from "@/components/dev/DevMaintenance";
import DevTesting from "@/components/dev/DevTesting";

// ─── Font / Color exports (used by settingsStore) ─────────────────────────────
export { FONT_PRESETS, FONT_ROLES } from "@/lib/fontConstants";

// Developer authentication is strictly verified server-side via /api/dev/unlock.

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
  { id: "videos",       icon: Video },
  { id: "contact",      icon: MessageCircle },
  { id: "offline",      icon: WifiOff },
  { id: "maintenance",  icon: Wrench },
  { id: "testing",      icon: FlaskConical },
];

const TAB_GROUP_DEFS = [
  { titleKey: "devGrpContent", ids: ["books", "videos", "social", "contact"] },
  { titleKey: "devGrpDesign", ids: ["fonts", "colors", "cards", "app_design", "theme", "branding", "navigation", "background", "bg_library"] },
  { titleKey: "devGrpSystem", ids: ["users", "storage", "backup", "logs", "security", "performance", "system", "offline", "maintenance", "testing"] },
];

export default function DevPanel() {
  const dt = useDevT();
  const [unlocked, setUnlocked]           = useState(false);
  const [passwordInput, setPasswordInput] = useState("");
  const [showPwd, setShowPwd]             = useState(false);
  const [activeTab, setActiveTab]         = useState("dashboard");
  const [sidebarOpen, setSidebarOpen]     = useState(() => typeof window !== "undefined" && window.innerWidth >= 768);
  const [tabSearch, setTabSearch]         = useState("");
  const [darkMode, setDarkMode]           = useState(() => getThemeState().isDark);
  const [fbUser, setFbUser]               = useState(() => auth.currentUser);
  const [firebaseSigningIn, setFirebaseSigningIn] = useState(false);
  const [syncingCloud, setSyncingCloud]   = useState(false);
  const [saveStatus, setSaveStatus]       = useState(() => getSaveStatus());
  const [cloudSaveWarning, setCloudSaveWarning] = useState("");
  const [aabDialogOpen, setAabDialogOpen] = useState(false);
  const [aabInfo, setAabInfo]             = useState(null);
  const [aabDownloading, setAabDownloading] = useState(false);
  const [aabProgress, setAabProgress]     = useState(0);
  const [aabCopied, setAabCopied]         = useState(false);
  const [keystoreFile, setKeystoreFile]   = useState(null);
  const [keystorePass, setKeystorePass]   = useState("");
  const [keyAlias, setKeyAlias]           = useState("");
  const [keyPass, setKeyPass]             = useState("");
  const [resigningAab, setResigningAab]   = useState(false);
  const [customVersionCode, setCustomVersionCode] = useState("");
  const [bumpingVersion, setBumpingVersion] = useState(false);

  const tabs = useMemo(
    () => TAB_DEFS.map((t) => ({ ...t, label: dt[`tab_${t.id}`] || t.id })),
    [dt]
  );

  const tabGroups = useMemo(
    () => TAB_GROUP_DEFS.map((g) => ({ title: dt[g.titleKey], ids: g.ids })),
    [dt]
  );

  const loadAabInfo = async () => {
    try {
      const res = await fetch(apiUrl("/api/aab-info"), {
        cache: "no-store",
        headers: getAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setAabInfo(data);
        if (data?.versionCode) {
          setCustomVersionCode(String(Number(data.versionCode) + 1));
        }
      }
    } catch {}
  };

  const handleBumpAabVersion = async (targetVersionCode) => {
    if (bumpingVersion) return;
    setBumpingVersion(true);
    try {
      const nextCode = Number(targetVersionCode || customVersionCode) || ((Number(aabInfo?.versionCode) || 4) + 1);
      const res = await fetch(apiUrl("/api/update-aab-version"), {
        method: "POST",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          versionCode: nextCode,
          versionName: `1.${nextCode}`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || dt.aabBumpErr);
      }
      await loadAabInfo();
      toast.success(
        (dt.aabBumpSuccess || "")
          .replace("{code}", String(data.versionCode))
          .replace("{name}", String(data.versionName))
      );
    } catch (err) {
      toast.error(err?.message || dt.aabBumpErr);
    } finally {
      setBumpingVersion(false);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(apiUrl("/api/dev/session"), {
          cache: "no-store",
          headers: getAuthHeaders(),
        });
        const data = await res.json().catch(() => ({}));
        if (active && res.ok && data?.isAdmin) {
          setUnlocked(true);
        }
      } catch {}
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (unlocked) {
      loadAabInfo();
    }
  }, [unlocked]);

  useEffect(() => {
    const unsub = subscribeToSettings(() => setDarkMode(getThemeState().isDark));
    const unsubStatus = onSaveStatus((s) => setSaveStatus(s));
    return () => { unsub(); unsubStatus(); };
  }, []);

  useEffect(() => {
    return onAuthStateChanged(auth, (u) => setFbUser(u));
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
    window.addEventListener("dau_cloud_save_warning", onWarn);
    window.addEventListener("dau_cloud_save_ok", onOk);
    return () => {
      window.removeEventListener("dau_cloud_save_warning", onWarn);
      window.removeEventListener("dau_cloud_save_ok", onOk);
    };
  }, []);

  const handleFirebaseSignIn = async () => {
    if (firebaseSigningIn) return;
    setFirebaseSigningIn(true);
    try {
      await appClient.auth.signInWithGoogle();
      const signed = auth.currentUser;
      setFbUser(signed);
      if (signed?.emailVerified) {
        setCloudSaveWarning("");
        toast.success("تم تسجيل الدخول في Firebase بنجاح — الحفظ الدائم في Firestore مفعّل الآن ✓");
      } else if (signed) {
        toast.warning("تم تسجيل الدخول، لكن البريد غير موثّق بعد.");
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
        appClient.entities.Video.flushPending?.(),
        appClient.entities.VideoChannel.flushPending?.(),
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



  const handleUnlock = async () => {
    if (!passwordInput.trim()) {
      toast.error(dt.devWrongPassword);
      return;
    }
    try {
      const res = await fetch(apiUrl("/api/dev/unlock"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok && data?.sessionToken) {
        try {
          localStorage.setItem("dau_session_token", data.sessionToken);
        } catch {}
        setUnlocked(true);
        return;
      }
      toast.error(data?.error || dt.devWrongPassword);
    } catch {
      toast.error("تعذر الاتصال بالخادم للتحقق من كلمة المرور. يرجى التحقق من الاتصال.");
    }
  };

  const handleToggleDark = () => {
    setThemeMode(getThemeState().isDark ? "light" : "dark");
  };

  const getDirectAabUrl = () => {
    const resolved = apiUrl("/api/download-aab");
    if (resolved.startsWith("http")) return resolved;
    return `${window.location.origin}${resolved}`;
  };

  const handleDownloadAabBlob = async () => {
    if (aabDownloading) return;
    setAabDownloading(true);
    setAabProgress(0);
    try {
      const res = await fetch(apiUrl("/api/download-aab"), {
        cache: "no-store",
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        throw new Error(dt.aabUnavailableErr);
      }
      const contentType = (res.headers.get("content-type") || "").toLowerCase();
      if (contentType.includes("text/html")) {
        throw new Error(dt.aabInvalidServerErr);
      }
      const contentLength = Number(res.headers.get("content-length") || 0);
      let blob;
      if (res.body && typeof res.body.getReader === "function") {
        const reader = res.body.getReader();
        const chunks = [];
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.byteLength;
            if (contentLength > 0) {
              setAabProgress(Math.min(100, Math.round((received / contentLength) * 100)));
            }
          }
        }
        blob = new Blob(chunks, { type: "application/octet-stream" });
      } else {
        blob = await res.blob();
      }
      if (!blob || blob.size < 10000) {
        throw new Error(dt.aabIncompleteErr);
      }
      setAabProgress(100);
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = "dar-al-tawhid.aab";
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      setTimeout(() => {
        document.body.removeChild(link);
        URL.revokeObjectURL(blobUrl);
      }, 4000);
      toast.success(dt.aabDownloadStarted);
    } catch (err) {
      toast.error(err?.message || dt.aabDownloadFallbackErr);
    } finally {
      setAabDownloading(false);
    }
  };

  const handleCopyAabUrl = async () => {
    const url = getDirectAabUrl();
    try {
      await navigator.clipboard.writeText(url);
      setAabCopied(true);
      toast.success(dt.aabCopyUrlToast);
      setTimeout(() => setAabCopied(false), 3000);
    } catch {
      toast.info(url);
    }
  };

  const handleResignAab = async (e) => {
    e?.preventDefault?.();
    if (!keystoreFile) {
      toast.error(dt.aabSelectKeystoreErr);
      return;
    }
    if (!keystorePass.trim()) {
      toast.error(dt.aabEnterKeystorePassErr);
      return;
    }
    setResigningAab(true);
    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error(dt.aabReadKeystoreErr));
        reader.readAsDataURL(keystoreFile);
      });
      const res = await fetch(apiUrl("/api/resign-aab"), {
        method: "POST",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          keystoreBase64: base64,
          keystorePassword: keystorePass.trim(),
          keyAlias: keyAlias.trim(),
          keyPassword: (keyPass || keystorePass).trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || dt.aabResignFailed);
      }
      await loadAabInfo();
      if (data.matchesExpectedKey) {
        toast.success(dt.aabResignSuccess);
      } else {
        toast.warning((dt.aabResignShaWarn || "").replace("{sha1}", String(data.sha1 || "")));
      }
    } catch (err) {
      toast.error(err?.message || dt.aabResignFailed);
    } finally {
      setKeystorePass("");
      setKeyPass("");
      setKeystoreFile(null);
      setResigningAab(false);
    }
  };

  // ── Lock screen ──
  if (!unlocked) return (
    <div className="min-h-[80vh] flex items-center justify-center px-4" dir="rtl">
      <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
        className="bg-card border border-border rounded-2xl p-8 w-full max-w-sm shadow-2xl">
        <div className="flex flex-col items-center mb-8">
          <div className="bg-primary/10 mb-4 rounded-2xl w-20 h-20 flex items-center justify-center ring-4 ring-primary/20">
            <Shield className="w-10 h-10 text-primary" />
          </div>
          <h1 className="text-2xl font-black">{dt.devCenterTitle}</h1>
          <p className="text-sm text-muted-foreground mt-1 text-center">{dt.devCenterSub}</p>
        </div>
        <div className="space-y-4">
          <div className="relative">
            <Input type={showPwd ? "text" : "password"} value={passwordInput}
              onChange={e => setPasswordInput(e.target.value)}
              onKeyDown={e => e.key === "Enter" && handleUnlock()}
              placeholder={dt.devPasswordPlaceholder} className="h-12 rounded-xl pl-10 text-center text-lg tracking-widest" />
            <button onClick={() => setShowPwd(!showPwd)}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
              {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <Button onClick={handleUnlock} className="w-full h-12 rounded-xl font-bold text-base gap-2">
            <Shield className="w-4 h-4" /> {dt.devUnlockBtn}
          </Button>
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
    videos:        DevVideos,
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
                  setUnlocked(false);
                  setPasswordInput("");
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
              onClick={() => { loadAabInfo(); setAabDialogOpen(true); }}
              className="h-8 text-xs gap-1.5 border-primary/30 text-primary hover:bg-primary/10"
              title={dt.devAabTitleAttr}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{dt.devAabBtn}</span>
              {aabInfo?.available && (
                <span className="text-[10px] opacity-80 hidden md:inline">({aabInfo.sizeMB} MB)</span>
              )}
            </Button>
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

      {/* AAB Download & Keystore Re-Signing Modal */}
      <Dialog open={aabDialogOpen} onOpenChange={setAabDialogOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" dir="rtl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-primary" />
              {dt.aabModalTitle}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-1">
            {aabInfo?.available ? (
              <>
                <div className="p-3.5 rounded-xl bg-muted/60 border border-border text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{dt.aabFileName}</span>
                    <span className="font-bold font-mono" dir="ltr">dar-al-tawhid.aab</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{dt.aabPackageName}</span>
                    <span className="font-bold font-mono text-primary" dir="ltr">com.daraltawhid.app</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">{dt.aabVersionCode}</span>
                    <span className="font-bold font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" dir="ltr">
                      versionCode {aabInfo.versionCode || 5} (v{aabInfo.versionName || "1.5"})
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{dt.aabSize}</span>
                    <span className="font-bold">{aabInfo.sizeMB} MB</span>
                  </div>
                  <div className="pt-1.5 border-t border-border/60 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">{dt.aabCurrentSha1}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                          aabInfo.matchesExpectedKey
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                            : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {aabInfo.matchesExpectedKey ? dt.aabMatchesPlay : dt.aabTempKey}
                      </span>
                    </div>
                    <div className="font-mono text-[10px] break-all bg-background/80 p-1.5 rounded border border-border/50" dir="ltr">
                      {aabInfo.sha1 || dt.aabUnspecified}
                    </div>
                    {!aabInfo.matchesExpectedKey && aabInfo.expectedSha1 && (
                      <div className="space-y-0.5 pt-1">
                        <span className="text-[10px] text-muted-foreground">{dt.aabExpectedSha1}</span>
                        <div className="font-mono text-[10px] break-all text-emerald-600 dark:text-emerald-400 bg-emerald-500/5 p-1.5 rounded border border-emerald-500/20" dir="ltr">
                          {aabInfo.expectedSha1}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* 1-Click Version Code Bumper */}
                <div className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2 text-xs">
                  <div className="font-bold text-amber-700 dark:text-amber-300 flex items-center justify-between">
                    <span>{dt.aabBumpTitle}</span>
                    <span className="font-mono text-[11px]">
                      {dt.aabCurrentLabel} {aabInfo.versionCode || 5}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {dt.aabBumpDesc}
                  </p>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={2}
                      max={999999}
                      value={customVersionCode}
                      onChange={(e) => setCustomVersionCode(e.target.value)}
                      className="h-9 w-28 text-xs font-bold font-mono bg-background text-center"
                      dir="ltr"
                    />
                    <Button
                      type="button"
                      disabled={bumpingVersion}
                      onClick={() => handleBumpAabVersion(customVersionCode)}
                      className="flex-1 h-9 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold gap-1.5"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${bumpingVersion ? "animate-spin" : ""}`} />
                      {bumpingVersion
                        ? dt.aabBumping
                        : (dt.aabBumpBtn || "").replace(
                            "{code}",
                            String(customVersionCode || Number(aabInfo.versionCode || 5) + 1)
                          )}
                    </Button>
                  </div>
                </div>

                {/* Option A: 1-Click Certificate Download */}
                <div className="p-3.5 rounded-xl border-2 border-emerald-500/40 bg-emerald-500/10 space-y-2.5 text-xs">
                  <div className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center justify-between">
                    <span>{dt.aabResetTitle}</span>
                  </div>
                  <div className="text-[11px] text-foreground space-y-1 leading-relaxed bg-background/80 p-2.5 rounded-lg border border-emerald-500/20">
                    <p className="font-bold text-emerald-700 dark:text-emerald-400">{dt.aabResetWhy}</p>
                    <p>{dt.aabResetDesc}</p>
                    <ol className="list-decimal list-inside space-y-1 pt-1 font-medium">
                      <li>{dt.aabResetStep1}</li>
                      <li>{dt.aabResetStep2}</li>
                      <li>{dt.aabResetStep3}</li>
                      <li>{dt.aabResetStep4}</li>
                    </ol>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await fetch(apiUrl("/api/download-upload-pem"), {
                          cache: "no-store",
                          headers: getAuthHeaders(),
                        });
                        if (!res.ok) throw new Error("تعذر تنزيل الشهادة");
                        const blob = await res.blob();
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = "upload_certificate.pem";
                        document.body.appendChild(a);
                        a.click();
                        setTimeout(() => {
                          document.body.removeChild(a);
                          URL.revokeObjectURL(url);
                        }, 3000);
                      } catch (err) {
                        toast.error(err?.message || "تعذر تنزيل الشهادة");
                      }
                    }}
                    className="w-full h-10 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors flex items-center justify-center gap-1.5 text-xs font-bold shadow-sm"
                  >
                    <Download className="w-4 h-4" />
                    {dt.aabDownloadPemBtn}
                  </button>
                  {aabInfo.hasPersistentKeystore && (
                    <div className="pt-2 border-t border-emerald-500/20 space-y-2">
                      <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium leading-relaxed">
                        احفظ نسخة احتياطية من مفتاح الرفع وبياناته في مكان خاص (ولا تشاركهما أو ترفعهما على GitHub أبداً):
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await fetch(apiUrl("/api/download-upload-keystore"), {
                                cache: "no-store",
                                headers: getAuthHeaders(),
                              });
                              if (!res.ok) throw new Error("تعذر تنزيل ملف المفتاح");
                              const blob = await res.blob();
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement("a");
                              a.href = url;
                              a.download = "release.keystore";
                              document.body.appendChild(a);
                              a.click();
                              setTimeout(() => {
                                document.body.removeChild(a);
                                URL.revokeObjectURL(url);
                              }, 3000);
                            } catch (err) {
                              toast.error(err?.message || "تعذر تنزيل ملف المفتاح");
                            }
                          }}
                          className="h-9 rounded-lg border border-emerald-600/40 bg-background hover:bg-emerald-500/10 text-foreground transition-colors flex items-center justify-center gap-1.5 text-[11px] font-bold"
                        >
                          <Download className="w-3.5 h-3.5" />
                          تحميل المفتاح (release.keystore)
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await fetch(apiUrl("/api/download-upload-keystore-info"), {
                                cache: "no-store",
                                headers: getAuthHeaders(),
                              });
                              if (!res.ok) throw new Error("تعذر تنزيل بيانات المفتاح");
                              const blob = await res.blob();
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement("a");
                              a.href = url;
                              a.download = "upload-key-info.txt";
                              document.body.appendChild(a);
                              a.click();
                              setTimeout(() => {
                                document.body.removeChild(a);
                                URL.revokeObjectURL(url);
                              }, 3000);
                            } catch (err) {
                              toast.error(err?.message || "تعذر تنزيل بيانات المفتاح");
                            }
                          }}
                          className="h-9 rounded-lg border border-emerald-600/40 bg-background hover:bg-emerald-500/10 text-foreground transition-colors flex items-center justify-center gap-1.5 text-[11px] font-bold"
                        >
                          <Download className="w-3.5 h-3.5" />
                          بيانات المفتاح (كلمة المرور)
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Option B: Upload Original Keystore */}
                <form onSubmit={handleResignAab} className="p-3.5 rounded-xl border border-primary/30 bg-primary/5 space-y-2.5 text-xs">
                  <div className="font-bold text-foreground flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-primary" />
                    {dt.aabResignTitle}
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {dt.aabResignDesc}
                  </p>
                  <div className="space-y-2">
                    <Input
                      type="file"
                      accept=".keystore,.jks,.p12,.pfx"
                      onChange={(e) => setKeystoreFile(e.target.files?.[0] || null)}
                      className="h-9 text-xs bg-background cursor-pointer"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <Input
                        type="password"
                        placeholder={dt.aabKeystorePassPh}
                        value={keystorePass}
                        onChange={(e) => setKeystorePass(e.target.value)}
                        className="h-9 text-xs bg-background"
                        dir="ltr"
                      />
                      <Input
                        type="text"
                        placeholder={dt.aabAliasPh}
                        value={keyAlias}
                        onChange={(e) => setKeyAlias(e.target.value)}
                        className="h-9 text-xs bg-background"
                        dir="ltr"
                      />
                    </div>
                    <Input
                      type="password"
                      placeholder={dt.aabKeyPassPh}
                      value={keyPass}
                      onChange={(e) => setKeyPass(e.target.value)}
                      className="h-9 text-xs bg-background"
                      dir="ltr"
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={resigningAab || !keystoreFile || !keystorePass.trim()}
                    variant="secondary"
                    className="w-full h-9 rounded-lg text-xs font-bold gap-1.5 border border-primary/30"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${resigningAab ? "animate-spin" : ""}`} />
                    {resigningAab ? dt.aabResigning : dt.aabResignBtn}
                  </Button>
                </form>

                {aabDownloading && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">{dt.aabDownloadingText}</span>
                      <span className="font-bold text-primary tabular-nums">{aabProgress}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-muted overflow-hidden">
                      <div className="h-full bg-primary transition-all duration-200" style={{ width: `${aabProgress}%` }} />
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <Button
                    onClick={handleDownloadAabBlob}
                    disabled={aabDownloading}
                    className="w-full h-11 rounded-xl font-bold gap-2"
                  >
                    <Download className="w-4 h-4" />
                    {aabDownloading
                      ? (dt.aabDownloadingBtn || "").replace("{progress}", String(aabProgress))
                      : dt.aabDownloadNowBtn}
                  </Button>

                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleDownloadAabBlob}
                      disabled={aabDownloading}
                      className="h-9 rounded-xl text-xs font-bold gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5 text-primary" />
                      {dt.aabDownloadBrowserBtn}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleCopyAabUrl}
                      className="h-9 rounded-xl text-xs font-bold gap-1.5"
                    >
                      {aabCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      {aabCopied ? dt.aabCopiedBtn : dt.aabCopyUrlBtn}
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 leading-relaxed">
                {dt.aabNotReady}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}