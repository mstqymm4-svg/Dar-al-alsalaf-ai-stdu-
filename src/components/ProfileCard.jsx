import React, { useState, useRef, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { base44 } from "@/api/base44Client";
import {
  Camera,
  Loader2,
  CheckCircle2,
  ShieldCheck,
  Save,
  LogIn,
  RefreshCw,
  LogOut,
  Heart,
  BookOpen,
  Download,
  PlayCircle,
  Pencil,
  X,
  CloudUpload,
  Check,
} from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  getAccountEmail,
  getAvatarUrl,
  setAvatarUrl,
  getDownloadedBookIds,
  getVideoFavIds,
  getWatchedVideoIds,
} from "@/lib/activeUser";
import { getFavoriteIds } from "@/lib/offlineSync";
import { pushAccountData, getLastSyncAt } from "@/lib/accountSync";
import { toast } from "sonner";
import ProfileStatChip from "@/components/profile/ProfileStatChip";
import ProfileQuickLinks from "@/components/profile/ProfileQuickLinks";
import { useAuth } from "@/lib/AuthContext";

function countBooksInProgress() {
  try {
    let count = 0;
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("lastpage_")) {
        const page = Number(localStorage.getItem(key));
        if (page > 0) count++;
      }
    }
    return count;
  } catch {
    return 0;
  }
}

function formatSyncTime(ts, langCode) {
  if (!ts) return "";
  try {
    const locale =
      langCode === "ar"
        ? "ar"
        : langCode === "ur"
        ? "ur"
        : langCode === "fr"
        ? "fr"
        : langCode === "tr"
        ? "tr"
        : langCode === "hi"
        ? "hi"
        : "en";
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

/**
 * ProfileCard — Refined, collapsible-ready DAR AL TAWHID profile body.
 * Includes Islamic geometric cover header, overlapping avatar with camera upload,
 * inline name editor, live activity stats, quick links, and cloud sync bar.
 * Clean account actions (Sign In / Switch Account & Logout) with no redundant verify button.
 */
export default function ProfileCard({
  user: propUser,
  accountEmail: propAccountEmail,
  onAccountEmailChange,
  onUserNameChange,
  embedded = false,
}) {
  const t = useT();
  const { user: authUser, checkUserAuth, logout } = useAuth();
  const fileRef = useRef(null);
  const nameInputRef = useRef(null);

  const user = propUser || authUser;
  const resolvedEmail =
    propAccountEmail !== undefined
      ? propAccountEmail
      : getAccountEmail(user) ||
        (user?.email !== "guest@local" ? user?.email || "" : "");

  const [localEmail, setLocalEmail] = useState(resolvedEmail);
  useEffect(() => {
    setLocalEmail(resolvedEmail);
  }, [resolvedEmail]);

  const [uploading, setUploading] = useState(false);
  const [avatar, setAvatar] = useState(() => getAvatarUrl(resolvedEmail));

  const [savedName, setSavedName] = useState(() => {
    return (
      localStorage.getItem("dau_user_full_name") ||
      localStorage.getItem("dau_full_name") ||
      user?.full_name ||
      ""
    );
  });
  const [nameInput, setNameInput] = useState(savedName);
  const [editingName, setEditingName] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [isEmailVerified, setIsEmailVerified] = useState(false);

  const [stats, setStats] = useState({
    favorites: 0,
    booksRead: 0,
    offlineBooks: 0,
    watchedVideos: 0,
  });

  const [syncing, setSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState(() => getLastSyncAt());

  const loadActivityStats = useCallback(async (email) => {
    const activeEm = email || "guest@local";
    const [bookFavs] = await Promise.all([
      getFavoriteIds(activeEm).catch(() => []),
    ]);
    const videoFavs = getVideoFavIds(activeEm);
    const offline = getDownloadedBookIds(activeEm);
    const watched = getWatchedVideoIds(activeEm);
    const readCount = countBooksInProgress();

    setStats({
      favorites: (bookFavs?.length || 0) + (videoFavs?.length || 0),
      booksRead: readCount,
      offlineBooks: offline?.length || 0,
      watchedVideos: watched?.length || 0,
    });
  }, []);

  useEffect(() => {
    setAvatar(getAvatarUrl(localEmail));
    const norm = (localEmail || "").toLowerCase().trim();
    if (norm && norm !== "guest@local") {
      const flag = localStorage.getItem(`email_verified_${norm}`);
      setIsEmailVerified(flag === "true" || flag === "1");
    } else {
      setIsEmailVerified(false);
    }
    loadActivityStats(localEmail);
  }, [localEmail, loadActivityStats]);

  useEffect(() => {
    const storedName =
      localStorage.getItem("dau_user_full_name") ||
      localStorage.getItem("dau_full_name");
    if (storedName) {
      setSavedName(storedName);
      setNameInput(storedName);
    } else if (user?.full_name) {
      setSavedName(user.full_name);
      setNameInput(user.full_name);
    }
  }, [user?.full_name]);

  useEffect(() => {
    if (editingName) {
      setTimeout(() => nameInputRef.current?.focus(), 60);
    }
  }, [editingName]);

  const handleSaveName = async (e) => {
    if (e) e.preventDefault();
    const trimmed = (nameInput || "").trim();
    if (!trimmed) {
      toast.error(t.pleaseEnterFullName || "يرجى إدخال الاسم الكامل");
      return;
    }
    setSavingName(true);
    try {
      localStorage.setItem("dau_user_full_name", trimmed);
      localStorage.setItem("dau_full_name", trimmed);
      setSavedName(trimmed);
      setEditingName(false);
      try {
        await base44.auth.updateMe({ full_name: trimmed });
      } catch {}
      if (localEmail) {
        pushAccountData({ email: localEmail }).catch(() => {});
      }
      if (onUserNameChange) {
        onUserNameChange(trimmed);
      }
      if (checkUserAuth) {
        await checkUserAuth();
      }
      toast.success(t.nameSavedSuccess || "تم حفظ الاسم بنجاح ✓");
    } finally {
      setSavingName(false);
    }
  };

  const handlePickPhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const { file_url } = await base44.integrations.Core.UploadFile({ file });
      if (file_url) {
        setAvatarUrl(localEmail, file_url);
        setAvatar(file_url);
        window.dispatchEvent(new Event("dau-avatar-change"));
        if (localEmail) {
          pushAccountData({ email: localEmail }).catch(() => {});
        }
        try {
          await base44.auth.updateMe({ avatar_url: file_url });
        } catch {}
        toast.success(t.photoSavedSuccess || "تم تحديث الصورة الشخصية ✓");
      }
    } catch {
      toast.error(t.uploadFailed || "فشل رفع الصورة");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleManualSync = async () => {
    if (!localEmail || syncing) return;
    setSyncing(true);
    try {
      const ok = await pushAccountData({ email: localEmail });
      if (ok) {
        setLastSyncAt(getLastSyncAt() || Date.now());
        toast.success(t.syncOk || "تم حفظ بياناتك بنجاح");
      } else {
        toast.error(t.syncFail || "فشل حفظ البيانات — تحقق من اتصالك");
      }
    } catch {
      toast.error(t.syncFail || "فشل حفظ البيانات — تحقق من اتصالك");
    } finally {
      setSyncing(false);
    }
  };

  const isSignedIn = Boolean(localEmail && localEmail !== "guest@local");
  const displayName =
    savedName?.trim() ||
    user?.full_name ||
    (isSignedIn
      ? localEmail.split("@")[0]
      : t.userDefaultName || "مستخدم DAR AL TAWHID");
  const initial = (displayName || "U").trim().charAt(0).toUpperCase();

  return (
    <div
      className={
        embedded
          ? "overflow-hidden"
          : "bg-card border border-border/80 rounded-3xl overflow-hidden shadow-sm transition-colors"
      }
    >
      {/* 1. Islamic Heritage Cover Header */}
      <div className="relative h-24 sm:h-28 w-full bg-gradient-to-br from-primary via-primary/90 to-primary/75 overflow-hidden">
        <svg
          aria-hidden="true"
          className="absolute inset-0 w-full h-full opacity-[0.14] text-primary-foreground pointer-events-none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern
              id="dau-profile-geo"
              width="48"
              height="48"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M24 4 L29 19 L44 24 L29 29 L24 44 L19 29 L4 24 L19 19 Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1"
              />
              <circle
                cx="24"
                cy="24"
                r="3"
                fill="none"
                stroke="currentColor"
                strokeWidth="0.9"
              />
              <path
                d="M0 0 L8 8 M48 0 L40 8 M0 48 L8 40 M48 48 L40 40"
                stroke="currentColor"
                strokeWidth="0.7"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#dau-profile-geo)" />
        </svg>

        <div
          aria-hidden="true"
          className="absolute -top-12 -end-12 w-44 h-44 rounded-full bg-accent/25 blur-2xl pointer-events-none"
        />

        {/* Edit Name Action inside Cover */}
        <div className="relative z-10 flex items-center justify-end px-4 sm:px-6 pt-3.5">
          <button
            type="button"
            onClick={() => {
              setNameInput(savedName || displayName);
              setEditingName((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl bg-black/20 hover:bg-black/30 backdrop-blur-sm text-primary-foreground text-xs font-semibold border border-white/15 transition-colors cursor-pointer whitespace-nowrap"
          >
            {editingName ? (
              <X className="w-3.5 h-3.5" />
            ) : (
              <Pencil className="w-3.5 h-3.5" />
            )}
            <span>
              {editingName ? t.cancel || "إلغاء" : t.editEmail || "تعديل"}
            </span>
          </button>
        </div>
      </div>

      {/* 2. Avatar + User Identity + Clean Account Actions */}
      <div className="px-4 sm:px-6 pb-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-11 sm:-mt-12 relative z-10">
          {/* Avatar + Name/Email */}
          <div className="flex items-end gap-3.5 sm:gap-4 min-w-0">
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                aria-label={t.changePhoto || "تغيير الصورة"}
                title={t.changePhoto || "تغيير الصورة"}
                className="group relative w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden flex items-center justify-center bg-primary text-primary-foreground text-2xl sm:text-3xl font-extrabold ring-4 ring-card shadow-lg cursor-pointer transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98]"
              >
                {avatar ? (
                  <img
                    src={avatar}
                    alt={displayName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span>{initial}</span>
                )}
                <span className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center">
                  <Camera className="w-5 h-5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                aria-label={t.changePhoto || "تغيير الصورة"}
                title={t.changePhoto || "تغيير الصورة"}
                className="absolute -bottom-1.5 -end-1.5 w-8 h-8 rounded-full bg-primary text-primary-foreground ring-2 ring-card flex items-center justify-center shadow-md hover:bg-primary/90 active:scale-95 transition-all cursor-pointer"
              >
                {uploading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4" />
                )}
              </button>

              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                onChange={handlePickPhoto}
                className="hidden"
              />
            </div>

            <div className="min-w-0 pb-0.5 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg sm:text-xl font-extrabold text-foreground truncate leading-snug">
                  {displayName}
                </h3>
                {isEmailVerified && isSignedIn && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{t.verifiedBadge || "موثّق"}</span>
                  </span>
                )}
              </div>

              {isSignedIn ? (
                <p
                  className="text-xs sm:text-sm text-muted-foreground truncate mt-0.5 flex items-center gap-1.5"
                  dir="ltr"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span className="truncate">{localEmail}</span>
                </p>
              ) : (
                <p className="text-xs text-muted-foreground mt-0.5">
                  {t.noLinkedEmail || "لم يتم ربط بريد إلكتروني بعد"}
                </p>
              )}
            </div>
          </div>

          {/* Primary Account Actions (Sign In / Switch Account + Sign Out — no Verify Email button) */}
          <div className="flex items-center gap-2 flex-wrap sm:shrink-0">
            <Link
              to="/login"
              className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] rounded-[4px_20px_4px_20px] text-xs sm:text-sm font-bold bg-primary text-primary-foreground hover:bg-primary/92 transition-all shadow-sm whitespace-nowrap shrink-0 active:scale-[0.98]"
            >
              {isSignedIn ? (
                <RefreshCw className="w-4 h-4 shrink-0" />
              ) : (
                <LogIn className="w-4 h-4 shrink-0" />
              )}
              <span>
                {isSignedIn
                  ? t.switchAccount || "تبديل الحساب"
                  : t.loginBtn || "تسجيل الدخول"}
              </span>
            </Link>

            {isSignedIn && (
              <button
                type="button"
                onClick={async () => {
                  await logout(false);
                  setLocalEmail("");
                  if (onAccountEmailChange) onAccountEmailChange("");
                  toast.success(t.logoutSuccess || "تم تسجيل الخروج بنجاح ✓");
                }}
                className="inline-flex items-center justify-center w-11 min-h-[44px] rounded-xl text-destructive bg-destructive/10 hover:bg-destructive/15 border border-destructive/20 transition-colors cursor-pointer shrink-0 active:scale-95"
                title={t.logout || "تسجيل الخروج"}
                aria-label={t.logout || "تسجيل الخروج"}
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Inline Name Editor (expandable) */}
        <AnimatePresence initial={false}>
          {editingName && (
            <motion.form
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.22 }}
              onSubmit={handleSaveName}
              className="overflow-hidden"
            >
              <div className="mt-5 pt-4 border-t border-border/70 space-y-2">
                <label
                  htmlFor="profile-fullname-input"
                  className="block text-xs font-bold text-foreground"
                >
                  {t.fullName || "الاسم الكامل"}
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="profile-fullname-input"
                    ref={nameInputRef}
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder={
                      t.fullNamePlaceholder || "اكتب اسمك الكامل..."
                    }
                    className="flex-1 rounded-xl px-3.5 py-2.5 min-h-[44px] text-sm font-medium bg-muted/40 border border-border text-foreground placeholder:text-muted-foreground focus:border-primary focus:bg-background outline-none transition-all"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="submit"
                      disabled={savingName}
                      className="flex-1 sm:flex-none px-4 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold bg-primary text-primary-foreground hover:bg-primary/92 transition-all flex items-center justify-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap"
                    >
                      {savingName ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Save className="w-4 h-4" />
                      )}
                      <span>{t.saveName || "حفظ الاسم"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNameInput(savedName);
                        setEditingName(false);
                      }}
                      className="px-3.5 min-h-[44px] rounded-xl text-xs font-bold bg-muted hover:bg-muted/80 text-muted-foreground transition-colors cursor-pointer"
                    >
                      {t.cancel || "إلغاء"}
                    </button>
                  </div>
                </div>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        {/* 3. My Activity — 4-Metric Stats Strip */}
        <div className="mt-6 pt-5 border-t border-border/70 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-muted-foreground tracking-wide">
              {t.myActivity || "نشاطي"}
            </h4>
            {isSignedIn && (
              <span className="text-[11px] text-muted-foreground inline-flex items-center gap-1">
                <Check className="w-3.5 h-3.5 text-emerald-500" />
                {t.loggedInStatus || "تم تسجيل الدخول"}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <ProfileStatChip
              icon={<Heart className="w-4 h-4" />}
              value={stats.favorites}
              label={t.accFavorites || "المفضلة"}
              tone="accent"
              to="/favorites"
              delay={0.02}
            />
            <ProfileStatChip
              icon={<BookOpen className="w-4 h-4" />}
              value={stats.booksRead}
              label={t.booksRead || "كتب مقروءة"}
              tone="primary"
              to="/books"
              delay={0.06}
            />
            <ProfileStatChip
              icon={<Download className="w-4 h-4" />}
              value={stats.offlineBooks}
              label={t.accOfflineBooks || "كتب بدون إنترنت"}
              tone="success"
              to="/books"
              delay={0.1}
            />
            <ProfileStatChip
              icon={<PlayCircle className="w-4 h-4" />}
              value={stats.watchedVideos}
              label={t.watchedVideos || "فيديوهات مشاهدة"}
              tone="muted"
              to="/videos"
              delay={0.14}
            />
          </div>
        </div>

        {/* 4. Quick Links */}
        <div className="mt-4">
          <ProfileQuickLinks
            counts={{
              favorites: stats.favorites,
              books: stats.booksRead,
              videos: stats.watchedVideos,
            }}
          />
        </div>

        {/* 5. Cloud Backup & Sync Bar */}
        <div className="mt-5 pt-4 border-t border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0 mt-0.5">
              <CloudUpload className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-foreground">
                {isSignedIn
                  ? t.syncTitle || "النسخ الاحتياطي السحابي"
                  : t.loginToSyncTitle || "سجّل دخولك إلى حسابك"}
              </p>
              <p className="text-[11px] sm:text-xs text-muted-foreground leading-relaxed mt-0.5">
                {isSignedIn
                  ? lastSyncAt
                    ? `${t.syncLastAt || "آخر نسخة"}: ${formatSyncTime(
                        lastSyncAt,
                        t.langCode
                      )}`
                    : t.accHint || "بريدك الذي ترتبط به مفضلتك وكتبك المنزّلة"
                  : t.loginToSyncSub ||
                    "اربط حسابك بالبريد الإلكتروني لحفظ مفضلاتك وسجل قراءاتك واستعادتها في أي وقت"}
              </p>
            </div>
          </div>

          {isSignedIn ? (
            <button
              type="button"
              onClick={handleManualSync}
              disabled={syncing}
              className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] rounded-xl text-xs font-bold bg-primary/10 hover:bg-primary/15 text-primary border border-primary/20 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 active:scale-[0.98]"
            >
              {syncing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudUpload className="w-3.5 h-3.5" />
              )}
              <span>{t.syncNowBtn || "نسخ بياناتي الآن"}</span>
            </button>
          ) : (
            <Link
              to="/login"
              className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] rounded-xl text-xs font-bold bg-primary/10 hover:bg-primary/15 text-primary border border-primary/20 transition-colors whitespace-nowrap shrink-0 active:scale-[0.98]"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>{t.loginBtn || "تسجيل الدخول"}</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
