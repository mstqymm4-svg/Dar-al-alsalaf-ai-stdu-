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
import { appClient } from "@/api/appClient";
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
  const [openPolicy, setOpenPolicy] = useState(null);
  const [syncingCloud, setSyncingCloud] = useState(false);

  // Delete account state
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);

  const sessionId = getOrCreateDeviceSessionId();

  const loadSecurityData = async () => {
    const u = await appClient.auth.me().catch(() => null);
    const em = getAccountEmail(u);
    setAccountEmailState(em);

    if (em) {
      try {
        const storedToken = getStoredSessionToken();
        const pwRes = await fetch(
          apiUrl(`/api/auth/password-status?email=${encodeURIComponent(em)}`),
          {
            headers: storedToken
              ? {
                  "X-Session-Token": storedToken,
                  "X-Device-Session-Id": sessionId,
                }
              : { "X-Device-Session-Id": sessionId },
          }
        );
        const pwData = await pwRes.json().catch(() => ({}));
        if (pwRes.ok && pwData.ok) {
          setHasPassword(Boolean(pwData.hasPassword));
          setPasswordUpdatedAt(pwData.passwordUpdatedAt || null);
        }
      } catch {}
    }

    setLoadingSessions(true);
    try {
      const storedToken = getStoredSessionToken();
      const sRes = await fetch(
        apiUrl(
          `/api/auth/sessions?email=${encodeURIComponent(
            em || "guest@local"
          )}&sessionId=${encodeURIComponent(sessionId)}`
        ),
        {
          headers: storedToken
            ? {
                "X-Session-Token": storedToken,
                "X-Device-Session-Id": sessionId,
              }
            : { "X-Device-Session-Id": sessionId },
        }
      );
      const sData = await sRes.json().catch(() => ({}));
      if (sRes.ok && sData.ok && Array.isArray(sData.sessions)) {
        setSessions(sData.sessions);
      } else {
        setSessions([]);
      }
    } catch {
      setSessions([]);
    } finally {
      setLoadingSessions(false);
    }
  };

  useEffect(() => {
    loadSecurityData();
  }, []);

  const getStoredSessionToken = () => {
    try {
      return localStorage.getItem("dau_session_token") || "";
    } catch {
      return "";
    }
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setPwError("");

    if (!accountEmail) {
      setPwError(t.securityLinkEmailFirst);
      toast.error(t.securityLinkEmailFirst);
      return;
    }

    if (hasPassword && !currentPassword) {
      setPwError(t.securityEnterCurrentPw);
      return;
    }

    if (newPassword.length < 8) {
      setPwError(t.securityPasswordMinHint);
      return;
    }

    if (newPassword !== confirmPassword) {
      setPwError(t.securityPasswordMismatch);
      return;
    }

    setSavingPw(true);
    try {
      const usesFirebasePassword =
        typeof appClient.auth.hasFirebasePasswordProvider === "function" &&
        appClient.auth.hasFirebasePasswordProvider();

      if (usesFirebasePassword) {
        try {
          const fbRes = await appClient.auth.changePasswordWithFirebase(
            currentPassword,
            newPassword
          );
          setHasPassword(true);
          setPasswordUpdatedAt(
            fbRes?.passwordUpdatedAt || new Date().toISOString()
          );
          setCurrentPassword("");
          setNewPassword("");
          setConfirmPassword("");
          toast.success(t.securityPasswordUpdated);
          return;
        } catch (fbErr) {
          const code = String(fbErr?.code || "");
          let errMsg = fbErr?.message || t.securityPwUpdateFailed;
          if (
            code === "auth/wrong-password" ||
            code === "auth/invalid-credential"
          ) {
            errMsg = t.securityWrongCurrentPw;
          } else if (code === "auth/weak-password") {
            errMsg = t.securityPasswordMinHint;
          } else if (code === "auth/requires-recent-login") {
            errMsg = t.securityRequiresRecentLogin;
          } else if (code === "auth/operation-not-allowed") {
            errMsg = t.securityEmailPwDisabled;
          } else if (code === "auth/too-many-requests") {
            errMsg = t.securityTooManyRequests;
          } else if (code === "auth/missing-current-password") {
            errMsg = t.securityEnterCurrentPw;
          }
          setPwError(errMsg);
          toast.error(errMsg);
          return;
        }
      }

      const res = await fetch(apiUrl("/api/auth/change-password"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Session-Token": getStoredSessionToken(),
          "X-Device-Session-Id": sessionId,
        },
        body: JSON.stringify({
          email: accountEmail,
          currentPassword,
          newPassword,
          sessionId,
          sessionToken: getStoredSessionToken(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        const errMsg = data.error || t.securityPwUpdateFailed;
        setPwError(errMsg);
        toast.error(errMsg);
        return;
      }

      if (data.sessionToken) {
        try {
          localStorage.setItem("dau_session_token", data.sessionToken);
        } catch {}
      }
      setHasPassword(true);
      setPasswordUpdatedAt(data.passwordUpdatedAt || new Date().toISOString());
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success(t.securityPasswordUpdated);
    } catch {
      setPwError(t.securityNetworkError);
      toast.error(t.securityNetworkError);
    } finally {
      setSavingPw(false);
    }
  };

  const handleSignOutAllDevices = async () => {
    setRevokingAll(true);
    try {
      const res = await fetch(apiUrl("/api/auth/revoke-sessions"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Session-Token": getStoredSessionToken(),
          "X-Device-Session-Id": sessionId,
        },
        body: JSON.stringify({
          email: accountEmail || "guest@local",
          currentSessionId: sessionId,
          sessionToken: getStoredSessionToken(),
          revokeAll: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        if (data.sessionToken) {
          try {
            localStorage.setItem("dau_session_token", data.sessionToken);
          } catch {}
        }
        await loadSecurityData();
        toast.success(t.securitySignOutAllSuccess);
      }
    } finally {
      setRevokingAll(false);
    }
  };

  const handleCloudSync = async () => {
    if (!accountEmail) {
      toast.error(t.securityLinkEmailForBackup);
      return;
    }
    setSyncingCloud(true);
    try {
      await pushAccountData(accountEmail);
      toast.success(t.securityCloudBackupSuccess);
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
      toast.success(t.securityExportSuccess);
    } catch {
      toast.error(t.securityExportError);
    }
  };

  const handleDeleteAccount = async () => {
    const cleanConfirm = deleteConfirmInput.trim().toUpperCase();
    if (cleanConfirm !== "DELETE" && cleanConfirm !== "حذف") {
      toast.error(t.securityDeleteConfirmLabel);
      return;
    }

    setDeletingAccount(true);
    try {
      let serverDeleted = false;
      let serverError = "";
      let serverStatus = 0;
      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 65000) : null;
      try {
        const res = await fetch(apiUrl("/api/auth/delete-account"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Session-Token": getStoredSessionToken(),
            "X-Device-Session-Id": sessionId,
          },
          body: JSON.stringify({
            email: accountEmail,
            confirmText: cleanConfirm,
            sessionId,
            sessionToken: getStoredSessionToken(),
          }),
          signal: controller ? controller.signal : undefined,
        });
        if (timer) clearTimeout(timer);
        serverStatus = res.status;
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          serverDeleted = true;
        } else {
          serverError = data.error || "";
        }
      } catch {
        if (timer) clearTimeout(timer);
        toast.error(t.securityNetworkError);
        return;
      }

      if (!serverDeleted && serverStatus !== 401) {
        toast.error(serverError || t.securityDeleteFailed);
        return;
      }

      let requiresRecentLogin = false;
      let firebaseDeleted = false;
      let firebaseDeleteError = "";
      let firestoreDeleteErrors = [];
      try {
        const fbDeleteRes = await appClient.functions.invoke("deleteAccountRequest", {
          email: accountEmail,
        });
        requiresRecentLogin = Boolean(fbDeleteRes?.data?.requiresRecentLogin);
        firebaseDeleted = Boolean(fbDeleteRes?.data?.firebaseDeleted);
        firebaseDeleteError = String(fbDeleteRes?.data?.firebaseDeleteError || "");
        firestoreDeleteErrors = Array.isArray(fbDeleteRes?.data?.firestoreDeleteErrors)
          ? fbDeleteRes.data.firestoreDeleteErrors
          : [];
      } catch (err) {
        firebaseDeleteError = String(err?.message || "delete_invoke_failed");
      }

      if (!serverDeleted && !firebaseDeleted && !requiresRecentLogin) {
        toast.error(firebaseDeleteError || serverError || t.securityDeleteFailed);
        return;
      }

      if (requiresRecentLogin) {
        toast.warning(t.securityDeleteRequiresRecentLogin);
      } else if (firebaseDeleteError || firestoreDeleteErrors.length > 0) {
        toast.warning(t.securityDeleteFailed);
      } else {
        toast.success(t.securityAccountDeletedToast);
      }
      try {
        localStorage.removeItem("dau_account_email");
        localStorage.removeItem("dau_user_full_name");
        localStorage.removeItem("dau_full_name");
        localStorage.removeItem("dau_username");
        localStorage.removeItem("dau_avatar_local");
        localStorage.removeItem("dau_cover_local");
      } catch {}
      appClient.auth.logout("/");
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6"
    >
      <SettingsPageHeader
        title={t.securityPageTitle}
        subtitle={t.securityPageSub}
      />

      {/* A. Account Security Section */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary" />
            <span>{t.securityAccountSection}</span>
          </h2>
          {hasPassword && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{t.securityPasswordActiveBadge}</span>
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
                <span>{t.securityChangePasswordTitle}</span>
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t.securityChangePasswordSub}
              </p>
            </div>
            {passwordUpdatedAt && (
              <span className="text-[11px] text-muted-foreground">
                {new Date(passwordUpdatedAt).toLocaleDateString(
                  t.locale || "ar-SA"
                )}
              </span>
            )}
          </div>

          {/* Current Password */}
          <div>
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              {hasPassword
                ? t.securityCurrentPassword
                : t.securityCurrentPasswordOptional}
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
                {t.securityNewPassword}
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
                {t.securityConfirmPassword}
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
            {t.securityPasswordMinHint}
          </p>

          {pwError && (
            <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/25 text-destructive text-xs font-semibold">
              {pwError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={async () => {
                const target = String(accountEmail || "").trim();
                if (!target) {
                  toast.error(t.securityLinkEmailFirst);
                  return;
                }
                try {
                  await appClient.auth.requestPasswordReset(target);
                  toast.success(t.securityResetEmailSent);
                } catch {
                  toast.error(t.securityResetEmailFailed);
                }
              }}
              className="text-xs font-semibold text-primary hover:underline"
            >
              {t.securityForgotPasswordLink}
            </button>
            <button
              type="submit"
              disabled={savingPw}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs sm:text-sm font-bold hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              {savingPw && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{t.securityUpdatePasswordBtn}</span>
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
                  {t.securityVerifiedEmailTitle}
                </p>
                <p className="text-xs text-muted-foreground truncate" dir="ltr">
                  {accountEmail || t.securityNoEmailLinked}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowEmailVerify((v) => !v)}
              className="px-3.5 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold shrink-0"
            >
              {accountEmail ? t.profileUpdateEmailBtn : t.profileLinkEmailBtn}
            </button>
          </div>

          {showEmailVerify && (
            <div className="pt-3 border-t border-border">
              <EmailVerification
                userEmail={accountEmail}
                onEmailVerified={async (verifiedEmail) => {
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
              {t.securityActiveSessionsTitle}
            </h3>
            <button
              type="button"
              disabled={revokingAll}
              onClick={handleSignOutAllDevices}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive text-xs font-semibold text-foreground transition-colors self-start sm:self-auto"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t.securitySignOutAllBtn}</span>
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
                            {sess.deviceName || t.securityBrowserSession}
                          </p>
                          {sess.isCurrent && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                              {t.securityCurrentDeviceBadge}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {sess.lastActive
                            ? new Date(sess.lastActive).toLocaleString(
                                t.locale || "ar-SA"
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
          <span>{t.securityPrivacySection}</span>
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
                {t.securityPrivacyPolicyTitle}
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
              <p>{t.securityPrivacyP1}</p>
              <p>{t.securityPrivacyP2}</p>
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
                {t.securityTermsTitle}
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
              <p>{t.securityTermsP1}</p>
              <p>{t.securityTermsP2}</p>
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
                {t.securityAccountDataTitle}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t.securityAccountDataSub}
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
              <span>{t.securityCloudBackupBtn}</span>
            </button>

            <button
              type="button"
              onClick={handleExportAccountData}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border hover:bg-muted text-foreground text-xs font-semibold transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.securityExportDataBtn}</span>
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
              {t.securityDeleteAccountTitle}
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              {t.securityDeleteAccountWarn}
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
              <span>{t.securityDeleteAccountTitle}</span>
            </button>
          </div>
        ) : (
          <div className="p-4 rounded-2xl bg-card border border-destructive/30 space-y-3">
            <label className="block text-xs font-bold text-foreground">
              {t.securityDeleteConfirmLabel}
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
                {t.cancel}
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
                <span>{t.securityDeleteAccountBtn}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
