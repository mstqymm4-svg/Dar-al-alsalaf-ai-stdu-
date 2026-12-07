import { useState, useEffect } from "react";
import {
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  Mail,
  Laptop,
  Smartphone,
  LogOut,
  FileText,
  Scale,
  Database,
  Download,
  CloudUpload,
  AlertTriangle,
  Trash2,
  CheckCircle2,
  Loader2,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { useT } from "@/lib/i18n";
import { apiUrl } from "@/lib/apiBase";
import { getAccountEmail, setAccountEmail } from "@/lib/activeUser";
import { pushAccountData, restoreAccountData } from "@/lib/accountSync";
import EmailVerification from "@/components/EmailVerification";
import SettingsPageHeader from "@/components/settings/SettingsPageHeader";

function getOrCreateDeviceSessionId() {
  try {
    let sid = localStorage.getItem("dau_device_session_id");
    if (!sid) {
      sid = `dev_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem("dau_device_session_id", sid);
    }
    return sid;
  } catch {
    return "current_device";
  }
}

export default function SecurityPrivacyPage() {
  const t = useT();
  const isRtl = (t.dir || "rtl") === "rtl";

  const [accountEmail, setAccountEmailState] = useState("");
  const [hasPassword, setHasPassword] = useState(false);
  const [passwordUpdatedAt, setPasswordUpdatedAt] = useState(null);

  // Change Password form state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [pwError, setPwError] = useState("");
  const [savingPw, setSavingPw] = useState(false);

  // Email verification toggle
  const [showEmailVerify, setShowEmailVerify] = useState(false);

  // Active sessions
  const [sessions, setSessions] = useState([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [revokingAll, setRevokingAll] = useState(false);

  // Privacy accordions & sync
  const [openPolicy, setOpenPolicy] = useState(null); // 'privacy' | 'terms' | null
  const [syncingCloud, setSyncingCloud] = useState(false);

  // Delete account state
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);

  const sessionId = getOrCreateDeviceSessionId();

  const loadSecurityData = async () => {
    const u = await base44.auth.me().catch(() => null);
    const em = getAccountEmail(u);
    setAccountEmailState(em);

    // Fetch password status
    if (em) {
      try {
        const pwRes = await fetch(
          apiUrl(`/api/auth/password-status?email=${encodeURIComponent(em)}`)
        );
        const pwData = await pwRes.json().catch(() => ({}));
        if (pwData.ok) {
          setHasPassword(Boolean(pwData.hasPassword));
          setPasswordUpdatedAt(pwData.passwordUpdatedAt || null);
        }
      } catch {}
    }

    // Fetch active sessions
    setLoadingSessions(true);
    try {
      const sRes = await fetch(
        apiUrl(
          `/api/auth/sessions?email=${encodeURIComponent(
            em || "guest@local"
          )}&sessionId=${encodeURIComponent(sessionId)}`
        )
      );
      const sData = await sRes.json().catch(() => ({}));
      if (sData.ok && Array.isArray(sData.sessions)) {
        setSessions(sData.sessions);
      }
    } catch {
    } finally {
      setLoadingSessions(false);
    }
  };

  useEffect(() => {
    loadSecurityData();
  }, []);

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setPwError("");

    if (!accountEmail) {
      const msg = isRtl
        ? "يرجى ربط وتوثيق بريدك الإلكتروني أولاً قبل تعيين كلمة المرور."
        : "Please link and verify your email address first before setting a password.";
      setPwError(msg);
      toast.error(msg);
      return;
    }

    if (hasPassword && !currentPassword) {
      const msg = isRtl
        ? "يرجى إدخال كلمة المرور الحالية."
        : "Please enter your current password.";
      setPwError(msg);
      return;
    }

    if (newPassword.length < 8) {
      const msg =
        t.securityPasswordMinHint ||
        (isRtl
          ? "يجب أن تتكون كلمة المرور من 8 أحرف على الأقل"
          : "Password must be at least 8 characters long");
      setPwError(msg);
      return;
    }

    if (newPassword !== confirmPassword) {
      const msg =
        t.securityPasswordMismatch ||
        (isRtl ? "كلمتا المرور غير متطابقتين" : "Passwords do not match");
      setPwError(msg);
      return;
    }

    setSavingPw(true);
    try {
      const res = await fetch(apiUrl("/api/auth/change-password"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: accountEmail,
          currentPassword,
          newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        const errMsg =
          data.error ||
          (isRtl ? "تعذر تحديث كلمة المرور" : "Failed to update password");
        setPwError(errMsg);
        toast.error(errMsg);
        return;
      }

      setHasPassword(true);
      setPasswordUpdatedAt(data.passwordUpdatedAt || new Date().toISOString());
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success(
        t.securityPasswordUpdated ||
          (isRtl ? "تم تحديث كلمة المرور بنجاح" : "Password updated successfully")
      );
    } catch {
      const errMsg = isRtl
        ? "حدث خطأ في الاتصال بالخادم"
        : "Network error while updating password";
      setPwError(errMsg);
      toast.error(errMsg);
    } finally {
      setSavingPw(false);
    }
  };

  const handleSignOutAllDevices = async () => {
    setRevokingAll(true);
    try {
      const res = await fetch(apiUrl("/api/auth/revoke-sessions"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: accountEmail || "guest@local",
          currentSessionId: sessionId,
          revokeAll: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        await loadSecurityData();
        toast.success(
          t.securitySignOutAllSuccess ||
            (isRtl
              ? "تم إنهاء جميع الجلسات الأخرى بنجاح"
              : "Signed out from all other devices")
        );
      }
    } finally {
      setRevokingAll(false);
    }
  };

  const handleCloudSync = async () => {
    if (!accountEmail) {
      toast.error(
        isRtl
          ? "يرجى ربط بريدك الإلكتروني أولاً لتفعيل النسخ السحابي"
          : "Please link your email first to enable cloud backup"
      );
      return;
    }
    setSyncingCloud(true);
    try {
      await pushAccountData(accountEmail);
      toast.success(
        isRtl
          ? "تم حفظ نسخة احتياطية من بيانات حسابك بنجاح"
          : "Your account data has been backed up to the cloud"
      );
    } finally {
      setSyncingCloud(false);
    }
  };

  const handleExportAccountData = () => {
    try {
      const exportPayload = {
        exportedAt: new Date().toISOString(),
        application: "DAR AL TAWHID",
        email: accountEmail || "guest@local",
        fullName:
          localStorage.getItem("dau_user_full_name") ||
          localStorage.getItem("dau_full_name") ||
          "",
        preferences: {
          language: localStorage.getItem("dev_app_lang") || "ar",
          readerLayout: localStorage.getItem("dau_reader_viewmode") || "vertical",
          readerTheme: localStorage.getItem("dau_reader_theme") || "light",
          videoAutoplay: localStorage.getItem("dau_video_autoplay") !== "0",
        },
      };
      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `dar-al-tawhid-account-data.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(
        isRtl ? "تم تصدير نسخة من بياناتك" : "Account data exported"
      );
    } catch {
      toast.error(isRtl ? "تعذر تصدير البيانات" : "Failed to export data");
    }
  };

  const handleDeleteAccount = async () => {
    const cleanConfirm = deleteConfirmInput.trim().toUpperCase();
    if (cleanConfirm !== "DELETE" && cleanConfirm !== "حذف") {
      toast.error(
        t.securityDeleteConfirmLabel ||
          (isRtl
            ? "يرجى كتابة كلمة حذف أو DELETE للتأكيد"
            : "Please type DELETE to confirm")
      );
      return;
    }

    setDeletingAccount(true);
    try {
      const res = await fetch(apiUrl("/api/auth/delete-account"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: accountEmail,
          confirmText: cleanConfirm,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        toast.error(
          data.error ||
            (isRtl ? "تعذر حذف الحساب" : "Failed to delete account")
        );
        return;
      }

      toast.success(
        t.securityAccountDeletedToast ||
          (isRtl
            ? "تم حذف الحساب وجميع بياناته بنجاح"
            : "Your account and data have been deleted")
      );
      try {
        localStorage.removeItem("dau_account_email");
        localStorage.removeItem("dau_user_full_name");
        localStorage.removeItem("dau_full_name");
        localStorage.removeItem("dau_username");
        localStorage.removeItem("dau_avatar_local");
        localStorage.removeItem("dau_cover_local");
      } catch {}
      base44.auth.logout("/");
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div
      dir={t.dir || "rtl"}
      className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6"
    >
      <SettingsPageHeader
        title={
          t.securityPageTitle ||
          (isRtl ? "الأمان والخصوصية" : "Security & Privacy")
        }
        subtitle={
          t.securityPageSub ||
          (isRtl
            ? "إدارة أمان الحساب والخصوصية"
            : "Manage account security and privacy")
        }
      />

      {/* A. Account Security Section */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary" />
            <span>
              {t.securityAccountSection ||
                (isRtl ? "أمان الحساب" : "Account Security")}
            </span>
          </h2>
          {hasPassword && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{isRtl ? "كلمة المرور مفعّلة" : "Password Active"}</span>
            </span>
          )}
        </div>

        {/* 1. Change Password Form */}
        <form
          onSubmit={handlePasswordSubmit}
          className="p-4 sm:p-5 rounded-2xl bg-muted/35 border border-border space-y-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-foreground flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-primary" />
                <span>
                  {t.securityChangePasswordTitle ||
                    (isRtl ? "تغيير كلمة المرور" : "Change Password")}
                </span>
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t.securityChangePasswordSub ||
                  (isRtl
                    ? "قم بتعيين أو تحديث كلمة مرور حسابك لحمايته"
                    : "Set or update your account password")}
              </p>
            </div>
            {passwordUpdatedAt && (
              <span className="text-[11px] text-muted-foreground">
                {new Date(passwordUpdatedAt).toLocaleDateString(
                  isRtl ? "ar-SA" : "en-US"
                )}
              </span>
            )}
          </div>

          {/* Current Password */}
          <div>
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              {hasPassword
                ? t.securityCurrentPassword ||
                  (isRtl ? "كلمة المرور الحالية" : "Current Password")
                : t.securityCurrentPasswordOptional ||
                  (isRtl
                    ? "كلمة المرور الحالية (اختياري عند التعيين لأول مرة)"
                    : "Current Password (optional if setting for the first time)")}
            </label>
            <div className="relative">
              <input
                type={showCurrentPw ? "text" : "password"}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="••••••••"
                className="w-full h-10 px-3.5 pe-10 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
              <button
                type="button"
                onClick={() => setShowCurrentPw((v) => !v)}
                className="absolute inset-y-0 end-0 px-3 text-muted-foreground hover:text-foreground flex items-center"
              >
                {showCurrentPw ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* New Password & Confirm Password */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">
                {t.securityNewPassword ||
                  (isRtl ? "كلمة المرور الجديدة" : "New Password")}
              </label>
              <div className="relative">
                <input
                  type={showNewPw ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="••••••••"
                  className="w-full h-10 px-3.5 pe-10 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPw((v) => !v)}
                  className="absolute inset-y-0 end-0 px-3 text-muted-foreground hover:text-foreground flex items-center"
                >
                  {showNewPw ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">
                {t.securityConfirmPassword ||
                  (isRtl
                    ? "تأكيد كلمة المرور الجديدة"
                    : "Confirm New Password")}
              </label>
              <div className="relative">
                <input
                  type={showConfirmPw ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="••••••••"
                  className="w-full h-10 px-3.5 pe-10 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPw((v) => !v)}
                  className="absolute inset-y-0 end-0 px-3 text-muted-foreground hover:text-foreground flex items-center"
                >
                  {showConfirmPw ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-muted-foreground">
            {t.securityPasswordMinHint ||
              (isRtl
                ? "يجب أن تتكون كلمة المرور من 8 أحرف على الأقل"
                : "Password must be at least 8 characters long")}
          </p>

          {pwError && (
            <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/25 text-destructive text-xs font-semibold">
              {pwError}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingPw}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs sm:text-sm font-bold hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              {savingPw && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {t.securityUpdatePasswordBtn ||
                  (isRtl ? "حفظ كلمة المرور" : "Update Password")}
              </span>
            </button>
          </div>
        </form>

        {/* 2. Update or Verify Email */}
        <div className="p-4 rounded-2xl bg-muted/35 border border-border space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Mail className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-foreground">
                  {isRtl
                    ? "البريد الإلكتروني المرتبط بالأمان"
                    : "Verified Security Email"}
                </p>
                <p className="text-xs text-muted-foreground truncate" dir="ltr">
                  {accountEmail ||
                    (isRtl ? "لم يتم ربط بريد إلكتروني بعد" : "No email linked")}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowEmailVerify((v) => !v)}
              className="px-3.5 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold shrink-0"
            >
              {accountEmail
                ? t.profileUpdateEmailBtn ||
                  (isRtl ? "تحديث البريد" : "Update Email")
                : t.profileLinkEmailBtn ||
                  (isRtl ? "ربط البريد" : "Verify Email")}
            </button>
          </div>

          {showEmailVerify && (
            <div className="pt-3 border-t border-border">
              <EmailVerification
                currentEmail={accountEmail}
                onVerified={async (verifiedEmail) => {
                  const clean = String(verifiedEmail || "").trim().toLowerCase();
                  setAccountEmail(clean);
                  setAccountEmailState(clean);
                  setShowEmailVerify(false);
                  try {
                    await restoreAccountData(clean);
                  } catch {}
                  await loadSecurityData();
                }}
              />
            </div>
          )}
        </div>

        {/* 3. Active Sessions & Sign Out From All Devices */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-sm sm:text-base font-bold text-foreground">
              {t.securityActiveSessionsTitle ||
                (isRtl ? "الجلسات والأجهزة النشطة" : "Active Sessions")}
            </h3>
            <button
              type="button"
              disabled={revokingAll}
              onClick={handleSignOutAllDevices}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive text-xs font-semibold text-foreground transition-colors self-start sm:self-auto"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>
                {t.securitySignOutAllBtn ||
                  (isRtl
                    ? "تسجيل الخروج من جميع الأجهزة"
                    : "Sign Out From All Devices")}
              </span>
            </button>
          </div>

          {loadingSessions ? (
            <div className="py-6 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-primary" />
            </div>
          ) : (
            <div className="space-y-2.5">
              {sessions.map((sess) => {
                const DevIcon =
                  sess.platform === "mobile" ? Smartphone : Laptop;
                return (
                  <div
                    key={sess.id || sess.sessionId}
                    className="p-3.5 rounded-xl bg-muted/35 border border-border flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <DevIcon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-bold text-foreground truncate">
                            {sess.deviceName || "Browser Session"}
                          </p>
                          {sess.isCurrent && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                              {t.securityCurrentDeviceBadge ||
                                (isRtl ? "هذا الجهاز" : "Current Session")}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {sess.lastActive
                            ? new Date(sess.lastActive).toLocaleString(
                                isRtl ? "ar-SA" : "en-US"
                              )
                            : ""}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* B. Privacy & Data Section */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <h2 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
          <Scale className="w-5 h-5 text-primary" />
          <span>
            {t.securityPrivacySection ||
              (isRtl ? "الخصوصية والبيانات" : "Privacy & Data")}
          </span>
        </h2>

        {/* Privacy Policy Accordion */}
        <div className="rounded-2xl border border-border overflow-hidden">
          <button
            type="button"
            onClick={() =>
              setOpenPolicy(openPolicy === "privacy" ? null : "privacy")
            }
            className="w-full p-4 bg-muted/30 hover:bg-muted/50 flex items-center justify-between gap-3 text-start transition-colors"
          >
            <div className="flex items-center gap-3">
              <FileText className="w-5 h-5 text-primary shrink-0" />
              <span className="text-sm font-bold text-foreground">
                {t.securityPrivacyPolicyTitle ||
                  (isRtl ? "سياسة الخصوصية" : "Privacy Policy")}
              </span>
            </div>
            {openPolicy === "privacy" ? (
              <ChevronUp className="w-4 h-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted-foreground" />
            )}
          </button>
          {openPolicy === "privacy" && (
            <div className="p-4 bg-card text-xs sm:text-sm text-muted-foreground leading-relaxed space-y-2 border-t border-border">
              <p>
                {isRtl
                  ? "يلتزم تطبيق دار التوحيد (DAR AL TAWHID) بحماية خصوصية المستخدمين. يتم تخزين تفضيلات القراءة، الكتب المفضلة، وسجل المشاهدة محلياً على جهازك أو مزامنتها بشكل آمن مع بريدك الإلكتروني الموثق فقط لاستعادة بياناتك عند تغيير الجهاز."
                  : "DAR AL TAWHID is committed to protecting your privacy. Your reading progress, favorite books, and watch history are stored locally on your device and optionally synced with your verified email solely to restore your library across devices."}
              </p>
              <p>
                {isRtl
                  ? "لا نقوم ببيع أو مشاركة أي بيانات شخصية أو عناوين بريد إلكتروني مع أي طرف ثالث، ولا يحتوي التطبيق على أي إعلانات تجارية أو أدوات تتبع إعلانية."
                  : "We never sell or share your personal information or email address with third parties, and the application contains zero commercial advertisements or ad-tracking scripts."}
              </p>
            </div>
          )}
        </div>

        {/* Terms of Service Accordion */}
        <div className="rounded-2xl border border-border overflow-hidden">
          <button
            type="button"
            onClick={() =>
              setOpenPolicy(openPolicy === "terms" ? null : "terms")
            }
            className="w-full p-4 bg-muted/30 hover:bg-muted/50 flex items-center justify-between gap-3 text-start transition-colors"
          >
            <div className="flex items-center gap-3">
              <Scale className="w-5 h-5 text-primary shrink-0" />
              <span className="text-sm font-bold text-foreground">
                {t.securityTermsTitle ||
                  (isRtl ? "شروط الاستخدام" : "Terms of Service")}
              </span>
            </div>
            {openPolicy === "terms" ? (
              <ChevronUp className="w-4 h-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted-foreground" />
            )}
          </button>
          {openPolicy === "terms" && (
            <div className="p-4 bg-card text-xs sm:text-sm text-muted-foreground leading-relaxed space-y-2 border-t border-border">
              <p>
                {isRtl
                  ? "جميع الكتب والدروس المرئية المتاحة في تطبيق دار التوحيد مخصصة لنشر العلم الشرعي النافع والتعلم الشخصي مجاناً دون أي مقابل مالي."
                  : "All books, audio, and video lectures available in DAR AL TAWHID are provided free of charge for personal education and the dissemination of authentic Islamic knowledge."}
              </p>
              <p>
                {isRtl
                  ? "يُمنع استخدام المحتوى لأغراض تجارية أو تحريف النصوص العلمية، مع وجوب نسبة المؤلفات والمحاضرات إلى أصحابها ومشايخها."
                  : "Commercial redistribution or alteration of scholarly texts is prohibited. All works remain attributed to their respective authors and scholars."}
              </p>
            </div>
          )}
        </div>

        {/* Account Data Information & Export */}
        <div className="p-4 rounded-2xl bg-muted/35 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-foreground">
                {t.securityAccountDataTitle ||
                  (isRtl
                    ? "بيانات الحساب والنسخ الاحتياطي"
                    : "Account Data Information")}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {isRtl
                  ? "تصدير نسخة من بياناتك أو مزامنتها سحابياً"
                  : "Export a copy of your account data or sync to cloud backup"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={syncingCloud}
              onClick={handleCloudSync}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold transition-colors"
            >
              {syncingCloud ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudUpload className="w-3.5 h-3.5" />
              )}
              <span>{isRtl ? "نسخ احتياطي الآن" : "Cloud Backup"}</span>
            </button>

            <button
              type="button"
              onClick={handleExportAccountData}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border hover:bg-muted text-foreground text-xs font-semibold transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {t.securityExportDataBtn ||
                  (isRtl ? "تصدير بياناتي" : "Export Data")}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Visually Separated Destructive Action: Delete Account */}
      <div className="bg-destructive/5 border-2 border-destructive/25 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-destructive/15 text-destructive flex items-center justify-center shrink-0">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-bold text-destructive">
              {t.securityDeleteAccountTitle ||
                (isRtl ? "حذف الحساب نهائياً" : "Delete Account")}
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              {t.securityDeleteAccountWarn ||
                (isRtl
                  ? "سيؤدي حذف حسابك إلى إزالة ملفك الشخصي ومفضلاتك وسجل قراءتك نهائياً ولا يمكن التراجع عن هذا الإجراء."
                  : "Deleting your account permanently removes your profile, favorites, and reading history. This action cannot be undone.")}
            </p>
          </div>
        </div>

        {!showDeleteConfirm ? (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-destructive text-destructive-foreground text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity"
            >
              <Trash2 className="w-4 h-4" />
              <span>
                {t.securityDeleteAccountTitle ||
                  (isRtl ? "حذف الحساب نهائياً" : "Delete Account")}
              </span>
            </button>
          </div>
        ) : (
          <div className="p-4 rounded-2xl bg-card border border-destructive/30 space-y-3">
            <label className="block text-xs font-bold text-foreground">
              {t.securityDeleteConfirmLabel ||
                (isRtl
                  ? "اكتب كلمة حذف أو DELETE للتأكيد"
                  : "Type DELETE to confirm")}
            </label>
            <input
              type="text"
              value={deleteConfirmInput}
              onChange={(e) => setDeleteConfirmInput(e.target.value)}
              placeholder="DELETE"
              className="w-full h-10 px-3.5 rounded-xl bg-background border border-destructive/40 text-sm text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-destructive/30"
            />
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeleteConfirmInput("");
                }}
                className="px-3.5 py-2 rounded-xl border border-border text-xs font-semibold text-foreground hover:bg-muted"
              >
                {t.cancel || (isRtl ? "إلغاء" : "Cancel")}
              </button>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={handleDeleteAccount}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-destructive text-destructive-foreground text-xs font-bold hover:opacity-90 disabled:opacity-50"
              >
                {deletingAccount ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {t.securityDeleteAccountBtn ||
                    (isRtl
                      ? "تأكيد حذف الحساب"
                      : "Permanently Delete Account")}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
