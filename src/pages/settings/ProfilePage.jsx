import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  User,
  Mail,
  Calendar,
  LogIn,
  CheckCircle2,
  AlertCircle,
  Pencil,
  Check,
  X,
  KeyRound,
  LogOut,
  RotateCcw,
  ImagePlus,
  Camera,
  CloudUpload,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { appClient } from "@/api/appClient";
import { useAuth } from "@/lib/AuthContext";
import { useT } from "@/lib/i18n";
import {
  getAccountEmail,
  getAvatarUrl,
  setAvatarUrl,
  getCoverUrl,
  setCoverUrl,
  resetCoverUrl,
  DEFAULT_PROFILE_COVER,
} from "@/lib/activeUser";
import { pushAccountData } from "@/lib/accountSync";
import SettingsPageHeader from "@/components/settings/SettingsPageHeader";

export default function ProfilePage() {
  const t = useT();
  const navigate = useNavigate();
  const { user: authUser, logout } = useAuth();

  const coverInputRef = useRef(null);
  const avatarInputRef = useRef(null);

  const [accountEmail, setAccountEmailState] = useState("");
  const [fullName, setFullName] = useState("");
  const [createdAt, setCreatedAt] = useState("");

  // Edit profile state
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  // Avatar state + Preview before saving
  const [avatarUrl, setAvatarUrlState] = useState("");
  const [pendingAvatarPreview, setPendingAvatarPreview] = useState(null);
  const [savingAvatar, setSavingAvatar] = useState(false);

  // Cover state + Preview before saving
  const [coverUrl, setCoverUrlState] = useState(DEFAULT_PROFILE_COVER);
  const [pendingCoverPreview, setPendingCoverPreview] = useState(null);
  const [savingCover, setSavingCover] = useState(false);

  // Cloud sync state (replaces Sign In button once logged in)
  const [syncingAccount, setSyncingAccount] = useState(false);

  // Sign out confirmation modal
  const [confirmSignOutOpen, setConfirmSignOutOpen] = useState(false);

  const loadProfileAndActivity = async () => {
    try {
      const u = authUser || (await appClient.auth.me().catch(() => null));
      const em = getAccountEmail(u);
      setAccountEmailState(em);

      const savedName = (() => {
        try {
          return (
            u?.full_name ||
            localStorage.getItem("dau_user_full_name") ||
            localStorage.getItem("dau_full_name") ||
            ""
          );
        } catch {
          return u?.full_name || "";
        }
      })();
      setFullName(savedName);
      setNameInput(savedName);

      const createdDateRaw = (() => {
        try {
          if (u?.created_date) return u.created_date;
          let storedCreated = localStorage.getItem("dau_account_created_date");
          if (!storedCreated) {
            storedCreated = new Date().toISOString();
            localStorage.setItem("dau_account_created_date", storedCreated);
          }
          return storedCreated;
        } catch {
          return new Date().toISOString();
        }
      })();
      setCreatedAt(createdDateRaw);

      setAvatarUrlState(getAvatarUrl(em) || u?.avatar_url || "");
      setCoverUrlState(getCoverUrl(em));
    } catch {}
  };

  useEffect(() => {
    loadProfileAndActivity();
    const onAuthChange = () => loadProfileAndActivity();
    window.addEventListener("dau-email-verified", onAuthChange);
    window.addEventListener("dau-email-change", onAuthChange);
    window.addEventListener("dau-avatar-change", onAuthChange);
    window.addEventListener("dau-profile-change", onAuthChange);
    return () => {
      window.removeEventListener("dau-email-verified", onAuthChange);
      window.removeEventListener("dau-email-change", onAuthChange);
      window.removeEventListener("dau-avatar-change", onAuthChange);
      window.removeEventListener("dau-profile-change", onAuthChange);
    };
  }, [authUser?.email, authUser?.uid, authUser?.full_name]);

  const readFileAsDataUrl = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("File read failed"));
      reader.readAsDataURL(file);
    });

  // ── Avatar upload & preview ──
  const handleSelectAvatarFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error(t.invalidImageFile || "يرجى اختيار ملف صورة صالح");
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPendingAvatarPreview({ file, previewUrl: dataUrl });
    } catch {
      toast.error(t.imageReadFailed || "تعذر قراءة الصورة");
    }
  };

  const handleConfirmSaveAvatar = async () => {
    if (!pendingAvatarPreview) return;
    setSavingAvatar(true);
    try {
      let finalUrl = pendingAvatarPreview.previewUrl;
      try {
        const res = await appClient.integrations.Core.UploadFile({
          file: pendingAvatarPreview.file,
        });
        if (res?.file_url) finalUrl = res.file_url;
      } catch {}

      setAvatarUrl(accountEmail, finalUrl);
      setAvatarUrlState(finalUrl);
      setPendingAvatarPreview(null);
      try {
        await appClient.auth.updateMe({ avatar_url: finalUrl });
      } catch {}
      if (accountEmail) {
        pushAccountData(accountEmail).catch(() => {});
      }
      toast.success(t.photoSavedSuccess || "تم حفظ الصورة بنجاح ✓");
    } finally {
      setSavingAvatar(false);
    }
  };

  // ── Cover upload & preview ──
  const handleSelectCoverFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error(t.invalidImageFile || "يرجى اختيار ملف صورة صالح");
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPendingCoverPreview({ file, previewUrl: dataUrl });
    } catch {
      toast.error(t.imageReadFailed || "تعذر قراءة الصورة");
    }
  };

  const handleConfirmSaveCover = async () => {
    if (!pendingCoverPreview) return;
    setSavingCover(true);
    try {
      let finalUrl = pendingCoverPreview.previewUrl;
      try {
        const res = await appClient.integrations.Core.UploadFile({
          file: pendingCoverPreview.file,
        });
        if (res?.file_url) finalUrl = res.file_url;
      } catch {}

      setCoverUrl(accountEmail, finalUrl);
      setCoverUrlState(finalUrl);
      setPendingCoverPreview(null);
      try {
        await appClient.auth.updateMe({ cover_url: finalUrl });
      } catch {}
      if (accountEmail) {
        pushAccountData(accountEmail).catch(() => {});
      }
      toast.success(t.coverSavedSuccess || "تم حفظ صورة الغلاف بنجاح");
    } finally {
      setSavingCover(false);
    }
  };

  const handleResetCover = async () => {
    const defUrl = resetCoverUrl(accountEmail);
    setCoverUrlState(defUrl);
    setPendingCoverPreview(null);
    try {
      await appClient.auth.updateMe({ cover_url: defUrl });
    } catch {}
    toast.success(t.profileResetCover || "تمت استعادة الغلاف الافتراضي");
  };

  // ── Save Name ──
  const handleSaveProfileInfo = async (e) => {
    if (e) e.preventDefault();
    const trimmedName = nameInput.trim();
    if (!trimmedName) {
      toast.error(t.enterNameRequired || "يرجى إدخال الاسم");
      return;
    }
    setSavingProfile(true);
    try {
      await appClient.auth.updateMe({
        full_name: trimmedName,
      });
      try {
        localStorage.setItem("dau_user_full_name", trimmedName);
        localStorage.setItem("dau_full_name", trimmedName);
      } catch {}
      setFullName(trimmedName);
      setIsEditingProfile(false);
      if (accountEmail) {
        pushAccountData(accountEmail).catch(() => {});
      }
      toast.success(t.nameUpdated || "تم حفظ البيانات بنجاح");
    } finally {
      setSavingProfile(false);
    }
  };

  // ── Cloud Sync Account Data (shown when signed in) ──
  const handleSyncAccountNow = async () => {
    if (!accountEmail || syncingAccount) return;
    setSyncingAccount(true);
    try {
      await pushAccountData(accountEmail);
      toast.success(
        t.securityCloudBackupSuccess || "تم حفظ نسخة احتياطية من بيانات حسابك بنجاح"
      );
    } catch {
      toast.error(t.securityNetworkError || "حدث خطأ في الاتصال بالخادم");
    } finally {
      setSyncingAccount(false);
    }
  };

  // ── Sign out ──
  const handleConfirmSignOut = async () => {
    setConfirmSignOutOpen(false);
    await logout(false);
    setAccountEmailState("");
    setFullName("");
    setNameInput("");
    toast.success(t.logoutSuccess);
  };

  const formattedCreationDate = (() => {
    if (!createdAt) return "—";
    try {
      const d = new Date(createdAt);
      if (isNaN(d.getTime())) return "—";
      return d.toLocaleDateString(t.locale || "ar-SA", {
        year: "numeric",
        month: "long",
        day: "numeric",
      });
    } catch {
      return "—";
    }
  })();

  const displayedAvatar = pendingAvatarPreview?.previewUrl || avatarUrl || "";
  const displayedCover = pendingCoverPreview?.previewUrl || coverUrl || DEFAULT_PROFILE_COVER;
  const isCustomCover = coverUrl && coverUrl !== DEFAULT_PROFILE_COVER;
  const isSignedIn = Boolean(accountEmail);

  return (
    <div
      dir="rtl"
      className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6"
    >
      {/* 1. Page Header */}
      <SettingsPageHeader
        title={t.profilePageTitle || "الملف الشخصي"}
        subtitle={t.profilePageSub || "إدارة حسابك ونشاطك"}
      />

      {/* 2. Profile Cover & Avatar Card */}
      <div className="bg-card border border-border rounded-3xl overflow-hidden shadow-xs">
        {/* Cover Container */}
        <div className="relative w-full h-44 sm:h-56 overflow-hidden bg-primary/20">
          <img
            src={displayedCover}
            alt="Profile Cover"
            className="w-full h-full object-cover object-center select-none"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/15 to-transparent" />

          {/* Cover Action Buttons */}
          <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => coverInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/55 hover:bg-black/75 text-white text-xs font-semibold backdrop-blur-md border border-white/20 transition-all shadow-sm cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>{t.profileChangeCover || "تغيير الغلاف"}</span>
              </button>
              {isCustomCover && !pendingCoverPreview && (
                <button
                  type="button"
                  onClick={handleResetCover}
                  title={t.profileResetCover || "استعادة الغلاف الافتراضي"}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-black/55 hover:bg-black/75 text-white/90 text-xs font-medium backdrop-blur-md border border-white/20 transition-all cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <input
              ref={coverInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleSelectCoverFile}
            />
          </div>

          {/* Cover Preview Confirmation Bar */}
          {pendingCoverPreview && (
            <div className="absolute bottom-3 left-3 right-3 bg-black/80 backdrop-blur-md border border-white/20 rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3 text-white z-20">
              <span className="text-xs font-semibold truncate">
                {t.profilePreviewCover || "معاينة الغلاف الجديد"}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={savingCover}
                  onClick={handleConfirmSaveCover}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 cursor-pointer"
                >
                  {savingCover ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>{t.profileSaveCover || "حفظ الغلاف"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPendingCoverPreview(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{t.cancel || "إلغاء"}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Profile Picture (Avatar) & Change Photo Row */}
        <div className="px-5 sm:px-7 pb-5">
          <div className="flex flex-wrap items-end justify-between gap-3 -mt-10 sm:-mt-12 relative z-10">
            <div className="flex items-end gap-3.5">
              <div className="relative shrink-0">
                <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl border-4 border-card bg-muted overflow-hidden shadow-md flex items-center justify-center">
                  {displayedAvatar ? (
                    <img
                      src={displayedAvatar}
                      alt={fullName || t.userDefaultName || "Profile"}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <User className="w-9 h-9 text-muted-foreground/60" />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  title={t.changePhoto || "تغيير الصورة"}
                  aria-label={t.changePhoto || "تغيير الصورة"}
                  className="absolute -bottom-1.5 -left-1.5 w-8 h-8 rounded-xl bg-primary text-primary-foreground border-2 border-card shadow-md flex items-center justify-center hover:opacity-95 active:scale-95 transition-all cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                </button>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleSelectAvatarFile}
                />
              </div>

              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                className="mb-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-muted/70 hover:bg-muted border border-border text-xs font-bold text-foreground transition-colors cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-primary" />
                <span>{t.changePhoto || "تغيير الصورة"}</span>
              </button>
            </div>
          </div>

          {/* Avatar Preview Confirmation Bar */}
          {pendingAvatarPreview && (
            <div className="mt-4 p-3 rounded-2xl bg-primary/10 border border-primary/25 flex items-center justify-between gap-3">
              <span className="text-xs font-bold text-foreground truncate">
                {t.profilePreviewAvatar || "معاينة الصورة الشخصية"}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={savingAvatar}
                  onClick={handleConfirmSaveAvatar}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 cursor-pointer"
                >
                  {savingAvatar ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>{t.profileSaveAvatar || "حفظ الصورة"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPendingAvatarPreview(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-border bg-card text-foreground text-xs font-semibold hover:bg-muted cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{t.cancel || "إلغاء"}</span>
                </button>
              </div>
            </div>
          )}

          {/* Inline Edit Profile Form */}
          {isEditingProfile && (
            <form
              onSubmit={handleSaveProfileInfo}
              className="mt-4 p-4 rounded-2xl bg-muted/40 border border-border space-y-3.5"
            >
              <div className="grid grid-cols-1 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    {t.profileFullNameLabel || "الاسم الكامل"}
                  </label>
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder={t.enterYourName || "أدخل اسمك..."}
                    className="w-full h-10 px-3.5 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsEditingProfile(false)}
                  className="px-3.5 py-1.5 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  {t.cancel || "إلغاء"}
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 cursor-pointer"
                >
                  {savingProfile ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>{t.save || "حفظ"}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* 4. User Information Card */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
            <User className="w-5 h-5 text-primary" />
            <span>{t.profileAccountInfo || "معلومات الحساب"}</span>
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {/* Full Name */}
          <div className="p-3.5 rounded-xl bg-muted/40 border border-border/70 flex items-start gap-3">
            <User className="w-4 h-4 text-primary mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">
                {t.profileFullNameLabel || "الاسم الكامل"}
              </p>
              <p className="text-sm font-semibold text-foreground truncate mt-0.5">
                {fullName || t.userDefaultName || "مستخدم دار التوحيد"}
              </p>
            </div>
          </div>

          {/* Sign In (when logged out) OR Sync Data Now (when logged in) */}
          <div className="flex items-stretch">
            {isSignedIn ? (
              <button
                type="button"
                disabled={syncingAccount}
                onClick={handleSyncAccountNow}
                className="w-full p-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white active:scale-[0.99] shadow-sm transition-all flex items-center justify-center gap-2.5 font-bold text-sm cursor-pointer disabled:opacity-65"
              >
                {syncingAccount ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <CloudUpload className="w-4 h-4 shrink-0" />
                )}
                <span>{t.syncNowBtn || "نسخ بياناتي الآن"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate("/login")}
                className="w-full p-3.5 rounded-xl bg-primary text-primary-foreground hover:opacity-95 active:scale-[0.99] shadow-sm transition-all flex items-center justify-center gap-2.5 font-bold text-sm cursor-pointer"
              >
                <LogIn className="w-4 h-4 shrink-0" />
                <span>{t.loginTitle || "تسجيل الدخول"}</span>
              </button>
            )}
          </div>

          {/* Email Address & Verification Status */}
          <div className="p-3.5 rounded-xl bg-muted/40 border border-border/70 flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <Mail className="w-4 h-4 text-primary mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">
                  {t.profileEmailLabel || "البريد الإلكتروني"}
                </p>
                <p
                  className="text-sm font-semibold text-foreground truncate mt-0.5"
                  dir="ltr"
                >
                  {accountEmail || t.noEmailLinkedYet || "لم يتم ربط بريد بعد"}
                </p>
              </div>
            </div>
            {accountEmail ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[11px] font-bold shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{t.profileVerifiedBadge || "موثق"}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 text-[11px] font-bold shrink-0">
                <AlertCircle className="w-3.5 h-3.5" />
                <span>{t.profileUnverifiedBadge || "غير مرتبط"}</span>
              </span>
            )}
          </div>

          {/* Account Creation Date */}
          <div className="p-3.5 rounded-xl bg-muted/40 border border-border/70 flex items-start gap-3">
            <Calendar className="w-4 h-4 text-primary mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">
                {t.profileCreatedAtLabel || "تاريخ إنشاء الحساب"}
              </p>
              <p className="text-sm font-semibold text-foreground truncate mt-0.5">
                {formattedCreationDate}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 7. Account Management */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <h3 className="text-base sm:text-lg font-bold text-foreground">
          {t.profileAccountManagementTitle || "إدارة الحساب"}
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => {
              setNameInput(fullName);
              setIsEditingProfile(true);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className="flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-muted/60 hover:bg-muted text-foreground text-sm font-semibold border border-border transition-colors cursor-pointer"
          >
            <Pencil className="w-4 h-4 text-primary" />
            <span>{t.profileEditProfileBtn || "تعديل الملف الشخصي"}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate("/settings/security")}
            className="flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-muted/60 hover:bg-muted text-foreground text-sm font-semibold border border-border transition-colors cursor-pointer"
          >
            <KeyRound className="w-4 h-4 text-primary" />
            <span>{t.profileChangePasswordBtn || "تغيير كلمة المرور"}</span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmSignOutOpen(true)}
            className="flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-destructive/10 hover:bg-destructive/20 text-destructive text-sm font-bold border border-destructive/25 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{t.profileSignOutBtn || "تسجيل الخروج"}</span>
          </button>
        </div>
      </div>

      {/* Sign Out Confirmation Modal */}
      {confirmSignOutOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-card border border-border rounded-2xl p-6 shadow-xl space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-destructive/10 text-destructive flex items-center justify-center">
              <LogOut className="w-6 h-6" />
            </div>
            <div>
              <h4 className="text-lg font-bold text-foreground">
                {t.profileSignOutConfirmTitle || "تأكيد تسجيل الخروج"}
              </h4>
              <p className="text-sm text-muted-foreground mt-1">
                {t.profileSignOutConfirmSub ||
                  "هل أنت متأكد من رغبتك في تسجيل الخروج من حسابك؟"}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmSignOutOpen(false)}
                className="px-4 py-2 rounded-xl border border-border text-sm font-semibold text-foreground hover:bg-muted cursor-pointer"
              >
                {t.cancel || "إلغاء"}
              </button>
              <button
                type="button"
                onClick={handleConfirmSignOut}
                className="px-4 py-2 rounded-xl bg-destructive text-destructive-foreground text-sm font-bold hover:opacity-90 cursor-pointer"
              >
                {t.profileSignOutBtn || "تسجيل الخروج"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
