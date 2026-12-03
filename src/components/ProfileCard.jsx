import React, { useState, useRef, useEffect } from "react";
import { Link } from "react-router-dom";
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
  Mail,
} from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  getAccountEmail,
  getAvatarUrl,
  setAvatarUrl,
  setAccountEmail,
} from "@/lib/activeUser";
import { pushAccountData } from "@/lib/accountSync";
import { getThemeState, subscribeToTheme } from "@/lib/themeEngine";
import { toast } from "sonner";
import EmailVerification from "@/components/EmailVerification";
import { useAuth } from "@/lib/AuthContext";

/**
 * ProfileCard — Clean, theme-native profile card displaying the user's photo,
 * editable full name, active email status, and optional OTP verification panel.
 */
export default function ProfileCard({
  user: propUser,
  accountEmail: propAccountEmail,
  onAccountEmailChange,
  onUserNameChange,
  dark: propDark,
}) {
  const t = useT();
  const { user: authUser, checkUserAuth, logout } = useAuth();
  const fileRef = useRef(null);

  const [themeDark, setThemeDark] = useState(() => getThemeState().isDark);
  useEffect(() => {
    return subscribeToTheme(({ isDark }) => setThemeDark(isDark));
  }, []);
  const dark = propDark !== undefined ? propDark : themeDark;

  const user = propUser || authUser;
  const resolvedEmail =
    propAccountEmail !== undefined
      ? propAccountEmail
      : getAccountEmail(user) || (user?.email !== "guest@local" ? user?.email || "" : "");

  const [localEmail, setLocalEmail] = useState(resolvedEmail);
  useEffect(() => {
    setLocalEmail(resolvedEmail);
  }, [resolvedEmail]);

  const [uploading, setUploading] = useState(false);
  const [avatar, setAvatar] = useState(() => getAvatarUrl(resolvedEmail));

  const [nameInput, setNameInput] = useState(() => {
    return (
      localStorage.getItem("dau_user_full_name") ||
      localStorage.getItem("dau_full_name") ||
      user?.full_name ||
      ""
    );
  });
  const [savingName, setSavingName] = useState(false);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [showEmailVerifyPanel, setShowEmailVerifyPanel] = useState(false);

  useEffect(() => {
    setAvatar(getAvatarUrl(localEmail));
    const norm = (localEmail || "").toLowerCase().trim();
    if (norm && norm !== "guest@local") {
      const flag = localStorage.getItem(`email_verified_${norm}`);
      setIsEmailVerified(flag === "true" || flag === "1");
    } else {
      setIsEmailVerified(false);
    }
  }, [localEmail]);

  useEffect(() => {
    const savedName =
      localStorage.getItem("dau_user_full_name") ||
      localStorage.getItem("dau_full_name");
    if (savedName) {
      setNameInput(savedName);
    } else if (user?.full_name) {
      setNameInput(user.full_name);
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
      localStorage.setItem("dau_user_full_name", trimmed);
      localStorage.setItem("dau_full_name", trimmed);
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

  const displayName =
    nameInput?.trim() ||
    user?.full_name ||
    (localEmail ? localEmail.split("@")[0] : t.userDefaultName || "مستخدم DAR AL TAWHID");
  const initial = (displayName || "U").trim().charAt(0).toUpperCase();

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

  const isSignedIn = Boolean(localEmail && localEmail !== "guest@local");

  return (
    <div className="space-y-5">
      {/* 1. Avatar + Display Name + Email Status */}
      <div className="flex items-center gap-4">
        <div className="relative shrink-0">
          <div
            onClick={() => fileRef.current?.click()}
            className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden cursor-pointer flex items-center justify-center bg-primary text-primary-foreground text-xl sm:text-2xl font-bold shadow-md border-2 border-primary/25 transition-transform hover:scale-105"
            title={t.changePhoto || "تغيير الصورة"}
          >
            {avatar ? (
              <img src={avatar} alt={displayName} className="w-full h-full object-cover" />
            ) : (
              initial
            )}
          </div>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="absolute -bottom-1 -end-1 w-7 h-7 rounded-full bg-primary text-primary-foreground border-2 border-card flex items-center justify-center shadow-sm transition-transform hover:scale-110 cursor-pointer"
            title={t.changePhoto || "تغيير الصورة"}
          >
            {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={handlePickPhoto}
            className="hidden"
          />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-bold text-base sm:text-lg text-foreground truncate">
              {displayName}
            </h3>
            {isEmailVerified && isSignedIn && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                <CheckCircle2 className="w-3 h-3" />
                {t.verifiedBadge || "موثّق"}
              </span>
            )}
          </div>

          {isSignedIn ? (
            <p className="text-xs text-muted-foreground truncate mt-1 flex items-center gap-1.5" dir="ltr">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="truncate">{localEmail}</span>
            </p>
          ) : (
            <p className="text-xs text-muted-foreground mt-1">
              {t.noLinkedEmail || "لم يتم ربط بريد إلكتروني بعد"}
            </p>
          )}
        </div>
      </div>

      {/* 2. Editable Full Name Field */}
      <form onSubmit={handleSaveName} className="space-y-1.5">
        <label className="block text-xs font-bold text-foreground">
          {t.fullName || "الاسم الكامل"}
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder={t.fullNamePlaceholder || "اكتب اسمك الكامل..."}
            className="flex-1 rounded-xl px-3.5 py-2.5 text-sm font-medium bg-muted/40 border border-border text-foreground placeholder:text-muted-foreground focus:border-primary focus:bg-background outline-none transition-all"
          />
          <button
            type="submit"
            disabled={savingName}
            className="px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-bold bg-primary text-primary-foreground hover:bg-primary/95 transition-all flex items-center gap-1.5 shrink-0 shadow-xs cursor-pointer"
          >
            {savingName ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>{t.saveName || "حفظ الاسم"}</span>
          </button>
        </div>
      </form>

      {/* 3. Account & Email Verification Bar */}
      <div className="rounded-2xl p-3.5 sm:p-4 bg-muted/30 border border-border/80 space-y-3">
        <div className="flex items-center justify-between gap-2.5 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              {isSignedIn ? <CheckCircle2 className="w-4 h-4 text-emerald-500" /> : <Mail className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-foreground">
                {isSignedIn
                  ? (t.loggedInStatus || "تم تسجيل الدخول")
                  : (t.loginToSyncTitle || "سجّل الدخول إلى حسابك")}
              </p>
              <p className="text-[11px] text-muted-foreground truncate">
                {isSignedIn
                  ? localEmail
                  : (t.loginToSyncSub || "اربط بريدك الإلكتروني لحفظ مفضلاتك ومزامنتها")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setShowEmailVerifyPanel((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-bold bg-card hover:bg-muted text-foreground border border-border transition-all cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5 text-primary" />
              <span>
                {isSignedIn
                  ? (t.changeEmail || "تغيير البريد")
                  : (t.verifyOtpBadge || "توثيق البريد")}
              </span>
            </button>

            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-bold bg-primary text-primary-foreground hover:bg-primary/95 transition-all shadow-xs"
            >
              {isSignedIn ? <RefreshCw className="w-3.5 h-3.5" /> : <LogIn className="w-3.5 h-3.5" />}
              <span>{isSignedIn ? (t.switchAccount || "تبديل الحساب") : (t.loginBtn || "تسجيل الدخول")}</span>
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
                className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-xl text-xs font-bold bg-destructive/10 hover:bg-destructive/15 text-destructive border border-destructive/20 transition-all cursor-pointer"
                title={t.logout || "تسجيل الخروج"}
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Inline OTP Verification (Only shown when clicked) */}
        {showEmailVerifyPanel && (
          <div className="pt-2 border-t border-border/60">
            <EmailVerification
              userEmail={localEmail}
              dark={dark}
              onEmailVerified={async (verifiedAddr) => {
                setAccountEmail(verifiedAddr);
                setLocalEmail(verifiedAddr);
                setIsEmailVerified(true);
                setShowEmailVerifyPanel(false);
                if (onAccountEmailChange) onAccountEmailChange(verifiedAddr);
                if (checkUserAuth) await checkUserAuth();
              }}
              onEmailUnlinked={async () => {
                setIsEmailVerified(false);
                setLocalEmail("");
                if (onAccountEmailChange) onAccountEmailChange("");
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
