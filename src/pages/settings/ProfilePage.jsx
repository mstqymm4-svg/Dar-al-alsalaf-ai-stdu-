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
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { useT } from "@/lib/i18n";
import {
  getAccountEmail,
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
  const isRtl = (t.dir || "rtl") === "rtl";

  const coverInputRef = useRef(null);

  const [accountEmail, setAccountEmailState] = useState("");
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [createdAt, setCreatedAt] = useState("");

  // Edit profile state
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [usernameInput, setUsernameInput] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  // Cover state + Preview before saving
  const [coverUrl, setCoverUrlState] = useState(DEFAULT_PROFILE_COVER);
  const [pendingCoverPreview, setPendingCoverPreview] = useState(null);
  const [savingCover, setSavingCover] = useState(false);

  // Sign out confirmation modal
  const [confirmSignOutOpen, setConfirmSignOutOpen] = useState(false);

  const loadProfileAndActivity = async () => {
    try {
      const u = await base44.auth.me().catch(() => null);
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

      const savedUsername = (() => {
        try {
          const customU = localStorage.getItem("dau_username");
          if (customU) return customU;
          if (em && em.includes("@")) return em.split("@")[0];
          return "";
        } catch {
          return "";
        }
      })();
      setUsername(savedUsername);
      setUsernameInput(savedUsername);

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

      setCoverUrlState(getCoverUrl(em));
    } catch {}
  };

  useEffect(() => {
    loadProfileAndActivity();
  }, []);

  const readFileAsDataUrl = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("File read failed"));
      reader.readAsDataURL(file);
    });

  // ── Cover upload & preview ──
  const handleSelectCoverFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error(isRtl ? "يرجى اختيار ملف صورة صالح" : "Please select a valid image file");
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPendingCoverPreview({ file, previewUrl: dataUrl });
    } catch {
      toast.error(isRtl ? "تعذر قراءة الصورة" : "Failed to read image");
    }
  };

  const handleConfirmSaveCover = async () => {
    if (!pendingCoverPreview) return;
    setSavingCover(true);
    try {
      let finalUrl = pendingCoverPreview.previewUrl;
      try {
        const res = await base44.integrations.Core.UploadFile({
          file: pendingCoverPreview.file,
        });
        if (res?.file_url) finalUrl = res.file_url;
      } catch {}

      setCoverUrl(accountEmail, finalUrl);
      setCoverUrlState(finalUrl);
      setPendingCoverPreview(null);
      try {
        await base44.auth.updateMe({ cover_url: finalUrl });
      } catch {}
      if (accountEmail) {
        pushAccountData(accountEmail).catch(() => {});
      }
      toast.success(isRtl ? "تم حفظ صورة الغلاف بنجاح" : "Profile cover saved");
    } finally {
      setSavingCover(false);
    }
  };

  const handleResetCover = async () => {
    const defUrl = resetCoverUrl(accountEmail);
    setCoverUrlState(defUrl);
    setPendingCoverPreview(null);
    try {
      await base44.auth.updateMe({ cover_url: defUrl });
    } catch {}
    toast.success(
      t.profileResetCover ||
        (isRtl ? "تمت استعادة الغلاف الافتراضي" : "Default cover restored")
    );
  };

  // ── Save Name & Username ──
  const handleSaveProfileInfo = async (e) => {
    if (e) e.preventDefault();
    const trimmedName = nameInput.trim();
    const trimmedUser = usernameInput.trim().replace(/^@+/, "");
    if (!trimmedName) {
      toast.error(isRtl ? "يرجى إدخال الاسم" : "Please enter your name");
      return;
    }
    setSavingProfile(true);
    try {
      await base44.auth.updateMe({
        full_name: trimmedName,
        username: trimmedUser,
      });
      try {
        localStorage.setItem("dau_user_full_name", trimmedName);
        localStorage.setItem("dau_full_name", trimmedName);
        if (trimmedUser) localStorage.setItem("dau_username", trimmedUser);
      } catch {}
      setFullName(trimmedName);
      setUsername(trimmedUser);
      setIsEditingProfile(false);
      if (accountEmail) {
        pushAccountData(accountEmail).catch(() => {});
      }
      toast.success(
        t.nameUpdated || (isRtl ? "تم حفظ البيانات بنجاح" : "Profile updated")
      );
    } finally {
      setSavingProfile(false);
    }
  };

  // ── Sign out ──
  const handleConfirmSignOut = () => {
    setConfirmSignOutOpen(false);
    base44.auth.logout("/");
  };

  const formattedCreationDate = (() => {
    if (!createdAt) return "—";
    try {
      const d = new Date(createdAt);
      if (isNaN(d.getTime())) return "—";
      return d.toLocaleDateString(isRtl ? "ar-SA" : "en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
      });
    } catch {
      return "—";
    }
  })();

  const displayedCover = pendingCoverPreview?.previewUrl || coverUrl || DEFAULT_PROFILE_COVER;
  const isCustomCover = coverUrl && coverUrl !== DEFAULT_PROFILE_COVER;

  return (
    <div
      dir={t.dir || "rtl"}
      className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6"
    >
      {/* 1. Page Header */}
      <SettingsPageHeader
        title={t.profilePageTitle || (isRtl ? "الملف الشخصي" : "Profile")}
        subtitle={
          t.profilePageSub ||
          (isRtl ? "إدارة حسابك ونشاطك" : "Manage your account and activity")
        }
      />

      {/* 2. Profile Cover Card */}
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/55 hover:bg-black/75 text-white text-xs font-semibold backdrop-blur-md border border-white/20 transition-all shadow-sm"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>
                  {t.profileChangeCover ||
                    (isRtl ? "تغيير الغلاف" : "Change Cover")}
                </span>
              </button>
              {isCustomCover && !pendingCoverPreview && (
                <button
                  type="button"
                  onClick={handleResetCover}
                  title={
                    t.profileResetCover ||
                    (isRtl ? "استعادة الغلاف الافتراضي" : "Restore Default Cover")
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-black/55 hover:bg-black/75 text-white/90 text-xs font-medium backdrop-blur-md border border-white/20 transition-all"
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
                {t.profilePreviewCover ||
                  (isRtl ? "معاينة الغلاف الجديد" : "Preview New Cover")}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={savingCover}
                  onClick={handleConfirmSaveCover}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90"
                >
                  {savingCover ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {t.profileSaveCover || (isRtl ? "حفظ الغلاف" : "Save Cover")}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setPendingCoverPreview(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{t.cancel || (isRtl ? "إلغاء" : "Cancel")}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Inline Edit Profile Form */}
        {isEditingProfile && (
          <div className="px-5 sm:px-7 py-5">
            <form
              onSubmit={handleSaveProfileInfo}
              className="p-4 rounded-2xl bg-muted/40 border border-border space-y-3.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    {t.profileFullNameLabel ||
                      (isRtl ? "الاسم الكامل" : "Full Name")}
                  </label>
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder={
                      t.enterYourName || (isRtl ? "أدخل اسمك..." : "Enter your name...")
                    }
                    className="w-full h-10 px-3.5 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    {t.profileUsernameLabel ||
                      (isRtl ? "اسم المستخدم" : "Username")}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    placeholder="username"
                    className="w-full h-10 px-3.5 rounded-xl bg-card border border-border text-sm text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsEditingProfile(false)}
                  className="px-3.5 py-1.5 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:text-foreground"
                >
                  {t.cancel || (isRtl ? "إلغاء" : "Cancel")}
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:opacity-90"
                >
                  {savingProfile ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>{t.save || (isRtl ? "حفظ" : "Save")}</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* 4. User Information Card */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
            <User className="w-5 h-5 text-primary" />
            <span>
              {t.profileAccountInfo ||
                (isRtl ? "معلومات الحساب" : "User Information")}
            </span>
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {/* Full Name */}
          <div className="p-3.5 rounded-xl bg-muted/40 border border-border/70 flex items-start gap-3">
            <User className="w-4 h-4 text-primary mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">
                {t.profileFullNameLabel || (isRtl ? "الاسم الكامل" : "Full Name")}
              </p>
              <p className="text-sm font-semibold text-foreground truncate mt-0.5">
                {fullName || (isRtl ? "مستخدم دار التوحيد" : "DAR AL TAWHID User")}
              </p>
            </div>
          </div>

          {/* Login Button */}
          <div className="flex items-stretch">
            <button
              type="button"
              onClick={() => navigate("/login")}
              className="w-full p-3.5 rounded-xl bg-primary text-primary-foreground hover:opacity-95 active:scale-[0.99] shadow-sm transition-all flex items-center justify-center gap-2.5 font-bold text-sm cursor-pointer"
            >
              <LogIn className="w-4 h-4 shrink-0" />
              <span>
                {t.loginTitle || (isRtl ? "تسجيل الدخول" : "Sign In")}
              </span>
            </button>
          </div>

          {/* Email Address & Verification Status */}
          <div className="p-3.5 rounded-xl bg-muted/40 border border-border/70 flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <Mail className="w-4 h-4 text-primary mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">
                  {t.profileEmailLabel ||
                    (isRtl ? "البريد الإلكتروني" : "Email Address")}
                </p>
                <p
                  className="text-sm font-semibold text-foreground truncate mt-0.5"
                  dir="ltr"
                >
                  {accountEmail ||
                    (isRtl ? "لم يتم ربط بريد بعد" : "No email linked yet")}
                </p>
              </div>
            </div>
            {accountEmail ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[11px] font-bold shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {t.profileVerifiedBadge || (isRtl ? "موثق" : "Verified")}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 text-[11px] font-bold shrink-0">
                <AlertCircle className="w-3.5 h-3.5" />
                <span>
                  {t.profileUnverifiedBadge ||
                    (isRtl ? "غير مرتبط" : "Not Linked")}
                </span>
              </span>
            )}
          </div>

          {/* Account Creation Date */}
          <div className="p-3.5 rounded-xl bg-muted/40 border border-border/70 flex items-start gap-3">
            <Calendar className="w-4 h-4 text-primary mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">
                {t.profileCreatedAtLabel ||
                  (isRtl ? "تاريخ إنشاء الحساب" : "Account Created")}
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
          {t.profileAccountManagementTitle ||
            (isRtl ? "إدارة الحساب" : "Account Management")}
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => {
              setNameInput(fullName);
              setUsernameInput(username);
              setIsEditingProfile(true);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className="flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-muted/60 hover:bg-muted text-foreground text-sm font-semibold border border-border transition-colors"
          >
            <Pencil className="w-4 h-4 text-primary" />
            <span>
              {t.profileEditProfileBtn ||
                (isRtl ? "تعديل الملف الشخصي" : "Edit Profile")}
            </span>
          </button>

          <button
            type="button"
            onClick={() => navigate("/settings/security")}
            className="flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-muted/60 hover:bg-muted text-foreground text-sm font-semibold border border-border transition-colors"
          >
            <KeyRound className="w-4 h-4 text-primary" />
            <span>
              {t.profileChangePasswordBtn ||
                (isRtl ? "تغيير كلمة المرور" : "Change Password")}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmSignOutOpen(true)}
            className="flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-destructive/10 hover:bg-destructive/20 text-destructive text-sm font-bold border border-destructive/25 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>
              {t.profileSignOutBtn || (isRtl ? "تسجيل الخروج" : "Sign Out")}
            </span>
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
                {t.profileSignOutConfirmTitle ||
                  (isRtl ? "تأكيد تسجيل الخروج" : "Confirm Sign Out")}
              </h4>
              <p className="text-sm text-muted-foreground mt-1">
                {t.profileSignOutConfirmSub ||
                  (isRtl
                    ? "هل أنت متأكد من رغبتك في تسجيل الخروج من حسابك؟"
                    : "Are you sure you want to sign out of your account?")}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmSignOutOpen(false)}
                className="px-4 py-2 rounded-xl border border-border text-sm font-semibold text-foreground hover:bg-muted"
              >
                {t.cancel || (isRtl ? "إلغاء" : "Cancel")}
              </button>
              <button
                type="button"
                onClick={handleConfirmSignOut}
                className="px-4 py-2 rounded-xl bg-destructive text-destructive-foreground text-sm font-bold hover:opacity-90"
              >
                {t.profileSignOutBtn || (isRtl ? "تسجيل الخروج" : "Sign Out")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
