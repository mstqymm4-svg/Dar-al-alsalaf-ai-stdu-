import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  Mail,
  ShieldCheck,
  CheckCircle2,
  Loader2,
  RefreshCw,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  KeyRound,
  Sparkles,
  Lock,
  LogOut,
} from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { getAccountEmail, setAccountEmail } from "@/lib/activeUser";
import { restoreAccountData } from "@/lib/accountSync";
import { fetchApiJson } from "@/lib/apiBase";
import { googleSignIn, getAccessToken } from "@/lib/gmailService";

export default function VerifyEmail() {
  const navigate = useNavigate();
  const t = useT();
  const { user, checkUserAuth, logout } = useAuth();
  const isRtl = t.dir === "rtl";

  const [email, setEmail] = useState(() => getAccountEmail() || "");
  const [step, setStep] = useState("input"); // 'input' | 'otp' | 'success'
  const [otpDigits, setOtpDigits] = useState(["", "", "", "", "", ""]);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [remainingAttempts, setRemainingAttempts] = useState(5);
  const [otpToken, setOtpToken] = useState("");
  const [switchingAccount, setSwitchingAccount] = useState(false);

  const inputRefs = useRef([]);

  useEffect(() => {
    base44.auth
      .me()
      .then((u) => {
        if (u?.email && u.email !== "guest@local" && !email) {
          setEmail(u.email);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  const validateEmailFormat = (val) => {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((val || "").trim());
  };

  const completeSignInSession = async (verifiedEmailAddr, displayName = "") => {
    const cleanEmail = verifiedEmailAddr.toLowerCase().trim();
    const cleanName = (displayName || "").trim();
    try {
      localStorage.setItem(`email_verified_${cleanEmail}`, "true");
      localStorage.removeItem("dau_logged_out");
      setAccountEmail(cleanEmail);
      await base44.auth.signInWithVerifiedEmail(cleanEmail, cleanName);
      restoreAccountData({ email: cleanEmail }).catch(() => {});
      if (checkUserAuth) await checkUserAuth();
    } catch (err) {
      console.warn("Session completion warning:", err);
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMsg("");
    setGoogleLoading(true);
    try {
      const profile = await base44.auth.signInWithGoogle();
      if (profile?.email) {
        setEmail(profile.email);
        setAccountEmail(profile.email);
        restoreAccountData({ email: profile.email }).catch(() => {});
        if (checkUserAuth) await checkUserAuth();
        toast.success(t.evSuccess || "تم تسجيل الدخول بنجاح ✓");
        navigate("/");
      }
    } catch (err) {
      const code = String(err?.code || err?.message || "");
      if (
        code.includes("popup-closed-by-user") ||
        code.includes("cancelled") ||
        code === "POPUP_CLOSED"
      ) {
        // User closed popup intentionally
      } else {
        const msg =
          err?.message ||
          t.sendFailed ||
          "تعذر تسجيل الدخول عبر Google حالياً. يرجى استخدام رمز التحقق (OTP).";
        setErrorMsg(msg);
        toast.error(msg);
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const requestServerOtp = async (targetEmail) => {
    let token = await getAccessToken().catch(() => null);
    let res = await fetchApiJson("/api/send-otp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ email: targetEmail }),
    });

    if (!res.ok && res.data?.requiresGmailAuth) {
      const authRes = await googleSignIn();
      const authedUser = authRes?.user;
      const authedEmail = (authedUser?.email || "").toLowerCase().trim();
      token = authRes?.accessToken || null;

      if (token) {
        res = await fetchApiJson("/api/send-otp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ email: targetEmail }),
        });
      }

      if (
        authedEmail &&
        (authedEmail === targetEmail.toLowerCase().trim() || !targetEmail) &&
        (!res.ok || res.data?.verifiedViaGoogleOAuth)
      ) {
        return {
          ok: true,
          status: 200,
          data: {
            success: true,
            verifiedViaGoogleOAuth: true,
            email: authedEmail,
            displayName: authedUser?.displayName || "",
          },
        };
      }

      if (!token && !authedEmail) {
        return {
          ok: false,
          status: 401,
          data: {
            success: false,
            error:
              t.googleAuthRequired ||
              "يرجى إتمام تسجيل الدخول بحساب Google لتوثيق بريدك الإلكتروني.",
          },
        };
      }
    }
    return res;
  };

  const handleSendOtp = async (e) => {
    if (e) e.preventDefault();
    setErrorMsg("");

    const targetEmail = email.toLowerCase().trim();
    if (!targetEmail) {
      setErrorMsg(t.pleaseEnterEmail || "يرجى إدخال البريد الإلكتروني");
      return;
    }
    if (!validateEmailFormat(targetEmail)) {
      setErrorMsg(t.invalidEmail || "صيغة البريد الإلكتروني غير صحيحة");
      return;
    }

    setLoading(true);
    try {
      const { ok, status, data } = await requestServerOtp(targetEmail);

      if (!ok || !data?.success) {
        const errText =
          status === 429
            ? t.otpRateLimited ||
              data?.error ||
              "يرجى الانتظار قليلاً قبل طلب رمز تحقق جديد"
            : data?.error || t.sendFailed || "فشل إرسال رمز التحقق";
        setErrorMsg(errText);
        toast.error(errText);
        return;
      }

      if (data.verifiedViaGoogleOAuth) {
        const verifiedAddr = data.email || targetEmail;
        await completeSignInSession(verifiedAddr, data.displayName || "");
        setStep("success");
        toast.success(
          t.evSuccess || "تم تسجيل الدخول وتوثيق البريد الإلكتروني بنجاح ✓"
        );
        return;
      }

      if (data.otpToken) {
        setOtpToken(data.otpToken);
      }

      toast.success(
        t.evSentToast ||
          data.message ||
          "تم إرسال رمز التحقق إلى بريدك الإلكتروني بنجاح!"
      );
      setStep("otp");
      setCountdown(30);
      setRemainingAttempts(5);
      setOtpDigits(["", "", "", "", "", ""]);
      setTimeout(() => inputRefs.current[0]?.focus(), 100);
    } catch (err) {
      const errText =
        err?.message ||
        t.serverConnError ||
        "تعذر إرسال رمز التحقق حالياً، يرجى المحاولة مرة أخرى.";
      setErrorMsg(errText);
      toast.error(errText);
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (countdown > 0 || loading) return;
    setErrorMsg("");
    setLoading(true);

    const targetEmail = email.toLowerCase().trim();
    try {
      const { ok, status, data } = await requestServerOtp(targetEmail);

      if (!ok || !data?.success) {
        const errText =
          status === 429
            ? t.otpRateLimited ||
              data?.error ||
              "يرجى الانتظار قليلاً قبل طلب رمز تحقق جديد"
            : data?.error || t.sendFailed || "تعذر إعادة إرسال الرمز";
        setErrorMsg(errText);
        toast.error(errText);
        return;
      }

      if (data.otpToken) {
        setOtpToken(data.otpToken);
      }

      toast.success(
        t.resendSuccess ||
          "تم إرسال رمز تحقق جديد إلى بريدك الإلكتروني بنجاح ✓"
      );
      setCountdown(30);
      setRemainingAttempts(5);
      setOtpDigits(["", "", "", "", "", ""]);
      setTimeout(() => inputRefs.current[0]?.focus(), 100);
    } catch (err) {
      const errText =
        err?.message ||
        t.serverConnError ||
        "تعذر إعادة إرسال رمز التحقق حالياً.";
      setErrorMsg(errText);
      toast.error(errText);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e, explicitOtp = "") => {
    if (e && e.preventDefault) e.preventDefault();
    setErrorMsg("");

    const fullOtp = (explicitOtp || otpDigits.join(""))
      .replace(/\D/g, "")
      .trim();
    if (fullOtp.length !== 6) {
      setErrorMsg(
        t.enterAll6Digits || "يرجى إدخال جميع الأرقام الستة للرمز"
      );
      return;
    }

    const targetEmail = email.toLowerCase().trim();
    setVerifying(true);
    try {
      const { ok, data } = await fetchApiJson("/api/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail, otp: fullOtp, otpToken }),
      });

      if (!ok || !data?.success) {
        const rawErr = String(data?.error || "");
        let errText =
          data?.error ||
          t.invalidOtp ||
          "رمز التحقق غير صحيح أو منتهي الصلاحية";
        if (rawErr.includes("منتهي") || rawErr.includes("انتهت")) {
          errText = t.otpExpiredError || errText;
        } else if (rawErr.includes("تجاوز") && rawErr.includes("محاولات")) {
          errText = t.otpMaxAttemptsError || errText;
        } else if (typeof data?.remainingAttempts === "number") {
          errText = `${t.evWrongCode || "رمز التحقق غير صحيح"} (${(
            t.attemptsRemaining || "المتبقي: {n} من 5"
          ).replace("{n}", data.remainingAttempts)})`;
        }
        setErrorMsg(errText);
        if (typeof data?.remainingAttempts === "number") {
          setRemainingAttempts(data.remainingAttempts);
        }
        toast.error(errText);
        return;
      }

      await completeSignInSession(targetEmail);
      setStep("success");
      toast.success(
        t.evSuccess || "تم تسجيل الدخول وتوثيق البريد الإلكتروني بنجاح ✓"
      );
    } catch {
      setErrorMsg(
        t.serverConnError || "تعذر الاتصال بالخادم، يرجى المحاولة مرة أخرى."
      );
      toast.error(t.serverConnError || "تعذر الاتصال بالخادم");
    } finally {
      setVerifying(false);
    }
  };

  const handleDigitChange = (index, value) => {
    const digit = value.replace(/\D/g, "").slice(-1);
    const updated = [...otpDigits];
    updated[index] = digit;
    setOtpDigits(updated);
    setErrorMsg("");
    if (digit && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
    const joined = updated.join("");
    if (joined.length === 6 && !verifying) {
      setTimeout(() => {
        handleVerifyOtp(null, joined);
      }, 60);
    }
  };

  const handleKeyDown = (index, e) => {
    if (e.key === "Backspace" && !otpDigits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const pasted = (e.clipboardData.getData("text") || "")
      .replace(/\D/g, "")
      .slice(0, 6);
    if (!pasted) return;
    const updated = ["", "", "", "", "", ""];
    for (let i = 0; i < pasted.length; i++) {
      updated[i] = pasted[i];
    }
    setOtpDigits(updated);
    const nextFocus = Math.min(pasted.length, 5);
    inputRefs.current[nextFocus]?.focus();
    if (pasted.length === 6 && !verifying) {
      setTimeout(() => {
        handleVerifyOtp(null, pasted);
      }, 60);
    }
  };

  const activeLoggedEmail =
    user?.email && user.email !== "guest@local" && user?.verified !== false
      ? user.email
      : "";
  const showActiveLoggedCard = Boolean(
    activeLoggedEmail && step === "input" && !switchingAccount
  );

  return (
    <div
      className="min-h-[80vh] flex flex-col items-center justify-center px-4 sm:px-6 py-8 sm:py-12"
      dir={t.dir}
    >
      <div className="w-full max-w-md">
        {/* Main Login Card */}
        <div className="rounded-3xl overflow-hidden shadow-lg bg-card border border-border/80 transition-all">
          {/* Header */}
          <div className="px-6 pt-8 pb-6 text-center relative overflow-hidden bg-gradient-to-br from-primary via-primary/90 to-primary/80 text-primary-foreground border-b border-border/40">
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl mx-auto mb-3.5 flex items-center justify-center shadow-md bg-white/15 backdrop-blur-sm border border-white/20 text-primary-foreground">
              {step === "success" || showActiveLoggedCard ? (
                <CheckCircle2 className="w-8 h-8" />
              ) : (
                <ShieldCheck className="w-8 h-8" />
              )}
            </div>
            <p className="text-[11px] font-bold tracking-widest uppercase text-primary-foreground/80 mb-1">
              {t.brandName || "DAR AL TAWHID"}
            </p>
            <h1 className="text-xl sm:text-2xl font-extrabold text-primary-foreground">
              {showActiveLoggedCard
                ? t.alreadyLoggedInTitle || "أنت مسجل الدخول حالياً"
                : t.loginTitle || "تسجيل الدخول"}
            </h1>
            <p className="text-xs sm:text-sm text-primary-foreground/85 mt-1.5 leading-relaxed">
              {showActiveLoggedCard
                ? t.alreadyLoggedInSub ||
                  "حسابك نشط وموثق ومحفوظ تلقائياً عبر جميع أجهزتك."
                : t.loginSubtitle ||
                  "سجّل دخولك عبر البريد الإلكتروني لحفظ مفضلاتك ومزامنة قراءاتك على جميع أجهزتك"}
            </p>
          </div>

          {/* Body */}
          <div className="p-5 sm:p-6">
            {/* ALREADY LOGGED IN */}
            {showActiveLoggedCard && (
              <div className="text-center space-y-5 py-1">
                <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 text-xs font-bold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{t.verifiedSuccessBadge || "حساب موثّق"}</span>
                  </div>
                  {user?.full_name && (
                    <p className="text-base font-extrabold text-foreground">
                      {user.full_name}
                    </p>
                  )}
                  <p className="text-sm font-bold text-primary break-all" dir="ltr">
                    {activeLoggedEmail}
                  </p>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => navigate("/")}
                    className="w-full py-3.5 px-5 min-h-[46px] rounded-[4px_20px_4px_20px] font-bold text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>
                      {t.continueToAppBtn ||
                        t.goToHomeBtn ||
                        "المتابعة إلى التطبيق"}
                    </span>
                    {isRtl ? (
                      <ArrowLeft className="w-4 h-4" />
                    ) : (
                      <ArrowRight className="w-4 h-4" />
                    )}
                  </button>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSwitchingAccount(true);
                        setEmail("");
                      }}
                      className="py-3 px-3 min-h-[44px] rounded-xl font-bold text-xs text-primary bg-primary/10 hover:bg-primary/15 border border-primary/25 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{t.switchAccount || "تبديل الحساب"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        await logout(false);
                        setEmail("");
                        setSwitchingAccount(false);
                        toast.success(
                          t.logoutSuccess || "تم تسجيل الخروج بنجاح ✓"
                        );
                      }}
                      className="py-3 px-3 min-h-[44px] rounded-xl font-bold text-xs text-destructive bg-destructive/10 hover:bg-destructive/15 border border-destructive/25 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>{t.logout || "تسجيل الخروج"}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 1: GOOGLE + EMAIL LOGIN */}
            {!showActiveLoggedCard && step === "input" && (
              <div className="space-y-4">
                {/* Official Google Sign-In Button */}
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={handleGoogleLogin}
                    disabled={loading || googleLoading}
                    className="gsi-material-button !w-full !max-w-none !h-12 !rounded-xl"
                  >
                    <div className="gsi-material-button-state" />
                    <div className="gsi-material-button-content-wrapper !justify-center gap-2.5">
                      <div className="gsi-material-button-icon !mr-0 flex items-center justify-center">
                        {googleLoading ? (
                          <Loader2 className="w-5 h-5 animate-spin text-primary" />
                        ) : (
                          <svg
                            version="1.1"
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 48 48"
                            className="w-5 h-5 block"
                          >
                            <path
                              fill="#EA4335"
                              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                            />
                            <path
                              fill="#4285F4"
                              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                            />
                            <path
                              fill="#34A853"
                              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                            />
                          </svg>
                        )}
                      </div>
                      <span className="gsi-material-button-contents !flex-grow-0 font-bold text-sm">
                        {t.loginWithGoogle || "المتابعة باستخدام Google"}
                      </span>
                    </div>
                  </button>
                </div>

                {/* Divider */}
                <div className="relative flex items-center justify-center py-1">
                  <div className="border-t border-border w-full" />
                  <span className="bg-card px-3 text-xs text-muted-foreground whitespace-nowrap">
                    {t.orContinueWith || "أو المتابعة بالبريد الإلكتروني"}
                  </span>
                  <div className="border-t border-border w-full" />
                </div>

                {/* Email OTP Form */}
                <form onSubmit={handleSendOtp} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-foreground mb-1.5">
                      {t.email || "البريد الإلكتروني"}
                    </label>
                    <div className="relative">
                      <input
                        type="email"
                        dir="ltr"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          setErrorMsg("");
                        }}
                        placeholder="example@gmail.com"
                        disabled={loading || googleLoading}
                        className="w-full rounded-xl pl-10 pr-4 py-3.5 text-sm font-medium bg-background border border-border text-foreground placeholder:text-muted-foreground focus:border-primary outline-none transition-all text-left"
                      />
                      <Mail className="w-4 h-4 text-primary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="flex items-center gap-2 text-xs text-destructive bg-destructive/10 border border-destructive/25 rounded-xl px-3.5 py-2.5">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading || googleLoading}
                    className="w-full py-3.5 px-4 min-h-[46px] rounded-[4px_20px_4px_20px] font-bold text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t.sendingOtp || "جاري إرسال الرمز..."}</span>
                      </>
                    ) : (
                      <>
                        <KeyRound className="w-4 h-4" />
                        <span>{t.evSend || "إرسال رمز التحقق"}</span>
                      </>
                    )}
                  </button>

                  <div className="pt-3 border-t border-border/70 flex items-center justify-between text-xs text-muted-foreground">
                    <button
                      type="button"
                      onClick={() => navigate("/settings")}
                      className="hover:text-foreground flex items-center gap-1 transition-colors cursor-pointer py-1"
                    >
                      {isRtl ? (
                        <ArrowRight className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowLeft className="w-3.5 h-3.5" />
                      )}
                      <span>{t.backToSettings || "العودة للإعدادات"}</span>
                    </button>
                    <span className="flex items-center gap-1 text-primary font-medium">
                      <Lock className="w-3.5 h-3.5" />
                      {t.otpCodeValidity || "صلاحية الرمز: 10 دقائق"}
                    </span>
                  </div>
                </form>
              </div>
            )}

            {/* STEP 2: 6-DIGIT OTP */}
            {step === "otp" && (
              <form onSubmit={(e) => handleVerifyOtp(e)} className="space-y-5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <p className="text-xs font-bold text-foreground">
                      {t.enterOtp6Digits || "أدخل رمز التحقق (6 أرقام)"}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {t.otpSentTo || "أُرسل إلى:"}{" "}
                      <span className="text-primary font-bold" dir="ltr">
                        {email}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setStep("input");
                      setErrorMsg("");
                    }}
                    className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                  >
                    {t.editEmail || "تعديل"}
                  </button>
                </div>

                <div
                  className="grid grid-cols-6 gap-1.5 sm:gap-2.5 max-w-[310px] mx-auto"
                  dir="ltr"
                  onPaste={handlePaste}
                >
                  {otpDigits.map((digit, idx) => (
                    <input
                      key={idx}
                      ref={(el) => (inputRefs.current[idx] = el)}
                      type="text"
                      inputMode="numeric"
                      maxLength={1}
                      value={digit}
                      onChange={(e) => handleDigitChange(idx, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(idx, e)}
                      disabled={verifying}
                      className="w-full h-12 sm:h-14 text-center text-lg sm:text-xl font-extrabold rounded-xl bg-background border-2 border-border text-foreground focus:border-primary outline-none transition-all shadow-sm tabular-nums"
                    />
                  ))}
                </div>

                {errorMsg && (
                  <div className="flex items-center gap-2 text-xs text-destructive bg-destructive/10 border border-destructive/25 rounded-xl px-3.5 py-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="space-y-2.5">
                  <button
                    type="submit"
                    disabled={verifying || otpDigits.join("").length !== 6}
                    className="w-full py-3.5 px-5 min-h-[46px] rounded-[4px_20px_4px_20px] font-bold text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {verifying ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t.verifyingOtp || "جاري التحقق..."}</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>{t.verifyCodeBtn || "تأكيد الرمز"}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleResendOtp}
                    disabled={countdown > 0 || loading}
                    className={`w-full py-3 px-4 min-h-[44px] rounded-xl font-semibold text-xs flex items-center justify-center gap-2 transition-all ${
                      countdown > 0
                        ? "bg-muted text-muted-foreground cursor-not-allowed"
                        : "bg-primary/10 text-primary hover:bg-primary/15 border border-primary/25 cursor-pointer"
                    }`}
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
                    />
                    {countdown > 0 ? (
                      <span className="tabular-nums">
                        {t.resendAfter || "إعادة الإرسال بعد"} {countdown}s
                      </span>
                    ) : (
                      <span>{t.resendCode || "إعادة إرسال الرمز"}</span>
                    )}
                  </button>
                </div>

                {remainingAttempts < 5 && remainingAttempts > 0 && (
                  <p className="text-[11px] text-center text-amber-600 dark:text-amber-400 font-medium">
                    {(
                      t.attemptsRemaining || "المحاولات المتاحة: {n} من 5"
                    ).replace("{n}", remainingAttempts)}
                  </p>
                )}
              </form>
            )}

            {/* STEP 3: SUCCESS */}
            {step === "success" && (
              <div className="text-center space-y-5 py-2">
                <div className="w-16 h-16 rounded-full bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center mx-auto text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-9 h-9" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-foreground">
                    {t.otpSuccessTitle || "تم تأكيد البريد وربطه بنجاح!"}
                  </h3>
                  <p
                    className="text-xs text-muted-foreground mt-1 break-all"
                    dir="ltr"
                  >
                    {email}
                  </p>
                  <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-2">
                    {t.otpSuccessBadgeDesc ||
                      "حسابك الآن يحمل شارة الحماية المعتمدة في DAR AL TAWHID"}
                  </p>
                </div>
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => navigate("/")}
                    className="w-full py-3.5 px-5 min-h-[46px] rounded-[4px_20px_4px_20px] font-bold text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-sm cursor-pointer"
                  >
                    {t.backToHome || "العودة للرئيسية"}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate("/settings")}
                    className="w-full py-3 px-5 min-h-[44px] rounded-xl font-bold text-xs text-foreground bg-muted hover:bg-muted/80 border border-border transition-all cursor-pointer"
                  >
                    {t.backToSettings || "العودة للإعدادات"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
