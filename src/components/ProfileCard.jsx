import React, { useState, useRef, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { appClient } from "@/api/appClient";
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
  DEFAULT_PROFILE_COVER,
} from "@/lib/activeUser";
import { getFavoriteIds } from "@/lib/offlineSync";
import { pushAccountData } from "@/lib/accountSync";
import { toast } from "sonner";
import ProfileStatChip from "@/components/profile/ProfileStatChip";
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

function readStoredName(fallback = "") {
  try {
    return (
      localStorage.getItem("dau_user_full_name") ||
      localStorage.getItem("dau_full_name") ||
      fallback ||
      ""
    );
  } catch {
    return fallback || "";
  }
}

/**
 * ProfileCard — Clean, focused DAR AL TAWHID profile card.
 * - Custom geometric cover image with precise concentric rounded corners
 * - Avatar with one-tap photo upload
 * - Direct, always-accessible Full Name editor that saves reliably (guest & signed-in)
 * - Live 4-metric reading/watching activity row
 * - Single clean account action footer (no duplicate buttons or clutter)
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

  const initialName = readStoredName(user?.full_name || "");
  const [savedName, setSavedName] = useState(initialName);
  const [nameInput, setNameInput] = useState(initialName);
  const [savingName, setSavingName] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [stats, setStats] = useState({
    favorites: 0,
    booksRead: 0,
    offlineBooks: 0,
    watchedVideos: 0,
  });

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

  // Sync name only when external user changes and user isn't mid-edit
  useEffect(() => {
    const next = readStoredName(user?.full_name || "");
    if (next && next !== savedName) {
      setSavedName(next);
      setNameInput(next);
    }
  }, [user?.full_name]);

  const handleSaveName = async (e) => {
    if (e) e.preventDefault();
    const trimmed = (nameInput || "").trim();
    if (!trimmed) {
      toast.error(t.pleaseEnterFullName || "يرجى إدخال الاسم الكامل");
      return;
    }
    setSavingName(true);
    try {
      try {
        localStorage.setItem("dau_user_full_name", trimmed);
        localStorage.setItem("dau_full_name", trimmed);
      } catch {}

      setSavedName(trimmed);
      setNameInput(trimmed);

      if (onUserNameChange) {
        onUserNameChange(trimmed);
      }

      try {
        await appClient.auth.updateMe({ full_name: trimmed });
      } catch {}

      if (localEmail && localEmail !== "guest@local") {
        pushAccountData({ email: localEmail }).catch(() => {});
      }

      try {
        window.dispatchEvent(new Event("dau-profile-change"));
      } catch {}

      if (checkUserAuth) {
        await checkUserAuth({ silent: true }).catch(() => {});
      }

      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2000);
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
      const { file_url } = await appClient.integrations.Core.UploadFile({ file });
      if (file_url) {
        setAvatarUrl(localEmail, file_url);
        setAvatar(file_url);
        window.dispatchEvent(new Event("dau-avatar-change"));
        if (localEmail && localEmail !== "guest@local") {
          pushAccountData({ email: localEmail }).catch(() => {});
        }
        try {
          await appClient.auth.updateMe({ avatar_url: file_url });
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
  const isNameDirty = (nameInput || "").trim() !== (savedName || "").trim();

  return (
    <div
      className={
        embedded
          ? "overflow-hidden"
          : "bg-card border border-border/80 rounded-3xl overflow-hidden shadow-sm transition-colors"
      }
    >
      {/* 1. Custom Geometric Cover Banner — Clean Concentric Corners */}
      <div className={embedded ? "px-3 pt-3 sm:px-4 sm:pt-4" : "p-2.5 sm:p-3 pb-0"}>
        <div className="relative h-28 sm:h-36 w-full rounded-2xl overflow-hidden border border-border/70 bg-muted">
          <img
            src={DEFAULT_PROFILE_COVER}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover object-center select-none pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-black/5 dark:from-black/40 dark:via-black/10 dark:to-black/15 pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-2xl ring-1 ring-inset ring-black/10 dark:ring-white/15 pointer-events-none"
          />
        </div>
      </div>

      {/* 2. Avatar + Identity */}
      <div className="px-4 sm:px-6 pb-5 sm:pb-6 space-y-5">
        <div className="flex items-end gap-3.5 sm:gap-4 -mt-10 sm:-mt-12 px-1 sm:px-2 relative z-10">
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              aria-label={t.changePhoto || "تغيير الصورة"}
              title={t.changePhoto || "تغيير الصورة"}
              className="group relative w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden flex items-center justify-center bg-primary text-primary-foreground text-2xl sm:text-3xl font-extrabold ring-4 ring-card shadow-lg cursor-pointer transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98]"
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
              className="absolute bottom-0 end-0 w-8 h-8 rounded-full bg-primary text-primary-foreground ring-2 ring-card flex items-center justify-center shadow-md hover:bg-primary/90 active:scale-95 transition-all cursor-pointer"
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

        {/* 3. Direct Full Name Editor — Always Visible & Working */}
        <form onSubmit={handleSaveName} className="space-y-1.5">
          <label
            htmlFor="profile-fullname-input"
            className="block text-xs font-bold text-foreground"
          >
            {t.fullName || "الاسم الكامل"}
          </label>
          <div className="flex items-center gap-2">
            <input
              id="profile-fullname-input"
              type="text"
              value={nameInput}
              onChange={(e) => {
                setNameInput(e.target.value);
                if (justSaved) setJustSaved(false);
              }}
              placeholder={t.fullNamePlaceholder || "اكتب اسمك الكامل..."}
              className="flex-1 min-w-0 rounded-xl px-3.5 py-2.5 min-h-[44px] text-sm font-medium bg-muted/40 border border-border text-foreground placeholder:text-muted-foreground focus:border-primary focus:bg-background outline-none transition-all"
            />
            <button
              type="submit"
              disabled={savingName || !nameInput.trim()}
              className={`px-4 min-h-[44px] rounded-[4px_20px_4px_20px] text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer active:scale-[0.98] disabled:opacity-50 ${
                justSaved && !isNameDirty
                  ? "bg-emerald-600 text-white"
                  : "bg-primary text-primary-foreground hover:bg-primary/92 shadow-xs"
              }`}
            >
              {savingName ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : justSaved && !isNameDirty ? (
                <Check className="w-4 h-4" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>{t.saveName || "حفظ الاسم"}</span>
            </button>
          </div>
        </form>

        {/* 4. My Activity — Compact 4-Stat Row */}
        <div className="pt-4 border-t border-border/70 space-y-2.5">
          <h4 className="text-xs font-bold text-muted-foreground tracking-wide">
            {t.myActivity || "نشاطي"}
          </h4>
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
              delay={0.05}
            />
            <ProfileStatChip
              icon={<Download className="w-4 h-4" />}
              value={stats.offlineBooks}
              label={t.accOfflineBooks || "كتب بدون إنترنت"}
              tone="success"
              to="/books"
              delay={0.08}
            />
            <ProfileStatChip
              icon={<PlayCircle className="w-4 h-4" />}
              value={stats.watchedVideos}
              label={t.watchedVideos || "فيديوهات مشاهدة"}
              tone="muted"
              to="/videos"
              delay={0.11}
            />
          </div>
        </div>

        {/* 5. Single Clean Account Footer (Zero Duplicate Buttons) */}
        <div className="pt-4 border-t border-border/70 flex flex-wrap items-center justify-between gap-2.5">
          <Link
            to="/login"
            className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] rounded-[4px_20px_4px_20px] text-xs sm:text-sm font-bold bg-primary text-primary-foreground hover:bg-primary/92 transition-all shadow-xs whitespace-nowrap shrink-0 active:scale-[0.98]"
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
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleManualSync}
                disabled={syncing}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[44px] rounded-xl text-xs font-bold bg-muted/60 hover:bg-muted text-foreground border border-border transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                {syncing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                ) : (
                  <CloudUpload className="w-3.5 h-3.5 text-primary" />
                )}
                <span>{t.syncNowBtn || "نسخ بياناتي الآن"}</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  await logout(false);
                  setLocalEmail("");
                  setSavedName("");
                  setNameInput("");
                  if (onAccountEmailChange) onAccountEmailChange("");
                  if (onUserNameChange) onUserNameChange("");
                  toast.success(t.logoutSuccess || "تم تسجيل الخروج بنجاح ✓");
                }}
                className="inline-flex items-center justify-center w-11 min-h-[44px] rounded-xl text-destructive bg-destructive/10 hover:bg-destructive/15 border border-destructive/20 transition-colors cursor-pointer shrink-0 active:scale-95"
                title={t.logout || "تسجيل الخروج"}
                aria-label={t.logout || "تسجيل الخروج"}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
