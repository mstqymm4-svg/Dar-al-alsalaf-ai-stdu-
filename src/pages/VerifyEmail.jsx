import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  Mail, ShieldCheck, CheckCircle2, Loader2, RefreshCw,
  AlertCircle, ArrowRight, ArrowLeft, KeyRound, Sparkles, Lock, User, Globe, LogOut
} from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { getAccountEmail, setAccountEmail } from "@/lib/activeUser";
import { restoreAccountData } from "@/lib/accountSync";
import { fetchApiJson } from "@/lib/apiBase";
import { googleSignIn, getAccessToken } from "@/lib/gmailService";

const QUICK_LANGS = [
  { code: "ar", label: "العربية" },
  { code: "en", label: "English" },
  { code: "fr", label: "Français" },
  { code: "ur", label: "اردو" },
  { code: "hi", label: "हिंदी" },
  { code: "tr", label: "Türkçe" },
];

export default function VerifyEmail() {
  const navigate = useNavigate();
  const t = useT();
  const { user, checkUserAuth, logout } = useAuth();
  const isRtl = t.dir === "rtl";

  const [email, setEmail] = useState(() => getAccountEmail() || "");
  const [fullName, setFullName] = useState("");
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

  const currentLang = (() => {
    try {
      return localStorage.getItem("dev_app_lang") || "ar";
    } catch {
      return "ar";
    }
  })();

  const handleSelectLang = (code) => {
    try {
      localStorage.setItem("dev_app_lang", code);
      window.dispatchEvent(new Event("app-lang-change"));
    } catch {}
  };

  useEffect(() => {
    base44.auth.me().then((u) => {
      if (u?.email && !email) setEmail(u.email);
      if (u?.full_name && !fullName) setFullName(u.full_name);
    }).catch(() => {});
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
    const cleanName = (displayName || fullName || "").trim();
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
        if (profile.full_name) setFullName(profile.full_name);
        setAccountEmail(profile.email);
        restoreAccountData({ email: profile.email }).catch(() => {});
        if (checkUserAuth) await checkUserAuth();
        toast.success(t.evSuccess || "تم تسجيل الدخول بنجاح ✓");
        navigate("/");
      }
    } catch (err) {
      const code = String(err?.code || err?.message || "");
      if (code.includes("popup-closed-by-user") || code.includes("cancelled") || code === "POPUP_CLOSED") {
        // User closed popup intentionally
      } else {
        const msg = err?.message || t.sendFailed || "تعذر تسجيل الدخول عبر Google حالياً. يرجى استخدام رمز التحقق (OTP).";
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
      token = authRes?.accessToken || null;
      if (!token) {
        return {
          ok: false,
          status: 401,
          data: {
            success: false,
            error: "يرجى إتمام تسجيل الدخول بحساب Google لإرسال رمز التحقق إلى بريدك الإلكتروني.",
          },
        };
      }
      res = await fetchApiJson("/api/send-otp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ email: targetEmail }),
      });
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
            ? (t.otpRateLimited || data?.error || "يرجى الانتظار قليلاً قبل طلب رمز تحقق جديد")
            : (data?.error || t.sendFailed || "فشل إرسال رمز التحقق");
        setErrorMsg(errText);
        toast.error(errText);
        return;
      }

      if (data.otpToken) {
        setOtpToken(data.otpToken);
      }

      toast.success(t.evSentToast || data.message || "تم إرسال رمز التحقق إلى بريدك الإلكتروني بنجاح!");
      setStep("otp");
      setCountdown(30);
      setRemainingAttempts(5);
      setOtpDigits(["", "", "", "", "", ""]);
      setTimeout(() => inputRefs.current[0]?.focus(), 100);
    } catch (err) {
      const errText = err?.message || t.serverConnError || "تعذر إرسال رمز التحقق حالياً، يرجى المحاولة مرة أخرى.";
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
            ? (t.otpRateLimited || data?.error || "يرجى الانتظار قليلاً قبل طلب رمز تحقق جديد")
            : (data?.error || t.sendFailed || "تعذر إعادة إرسال الرمز");
        setErrorMsg(errText);
        toast.error(errText);
        return;
      }

      if (data.otpToken) {
        setOtpToken(data.otpToken);
      }

      toast.success(t.resendSuccess || "تم إرسال رمز تحقق جديد إلى بريدك الإلكتروني بنجاح ✓");
      setCountdown(30);
      setRemainingAttempts(5);
      setOtpDigits(["", "", "", "", "", ""]);
      setTimeout(() => inputRefs.current[0]?.focus(), 100);
    } catch (err) {
      const errText = err?.message || t.serverConnError || "تعذر إعادة إرسال رمز التحقق حالياً.";
      setErrorMsg(errText);
      toast.error(errText);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e, explicitOtp = "") => {
    if (e && e.preventDefault) e.preventDefault();
    setErrorMsg("");

    const fullOtp = (explicitOtp || otpDigits.join("")).replace(/\D/g, "").trim();
    if (fullOtp.length !== 6) {
      setErrorMsg(t.enterAll6Digits || "يرجى إدخال جميع الأرقام الستة للرمز");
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
        let errText = data?.error || t.invalidOtp || "رمز التحقق غير صحيح أو منتهي الصلاحية";
        if (rawErr.includes("منتهي") || rawErr.includes("انتهت")) {
          errText = t.otpExpiredError || errText;
        } else if (rawErr.includes("تجاوز") && rawErr.includes("محاولات")) {
          errText = t.otpMaxAttemptsError || errText;
        } else if (typeof data?.remainingAttempts === "number") {
          errText = `${t.evWrongCode || "رمز التحقق غير صحيح"} (${(t.attemptsRemaining || "المتبقي: {n} من 5").replace("{n}", data.remainingAttempts)})`;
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
      toast.success(t.evSuccess || "تم تسجيل الدخول وتوثيق البريد الإلكتروني بنجاح ✓");
    } catch {
      setErrorMsg(t.serverConnError || "تعذر الاتصال بالخادم، يرجى المحاولة مرة أخرى.");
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
    const pasted = (e.clipboardData.getData("text") || "").replace(/\D/g, "").slice(0, 6);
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

  const activeLoggedEmail = user?.email && user.email !== "guest@local" ? user.email : "";
  const showActiveLoggedCard = Boolean(activeLoggedEmail && step === "input" && !switchingAccount);

  return (
    <div
      className="min-h-[82vh] flex flex-col items-center justify-center px-3 sm:px-6 py-6 sm:py-10"
      dir={t.dir}
    >
      <div className="w-full max-w-md space-y-3">
        {/* Quick 6-Language Switcher Bar */}
        <div className="flex items-center justify-center gap-1.5 flex-wrap px-2.5 py-2 rounded-2xl bg-card border border-border shadow-sm">
          <Globe className="w-3.5 h-3.5 text-primary shrink-0 mx-1" />
          {QUICK_LANGS.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => handleSelectLang(l.code)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                currentLang === l.code
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>

        {/* Main Card */}
        <div className="rounded-3xl overflow-hidden shadow-xl bg-card border border-border transition-all">
          {/* Decorative Header */}
          <div className="px-5 sm:px-6 pt-7 pb-5 text-center relative overflow-hidden bg-gradient-to-br from-emerald-800 via-emerald-700 to-teal-800 text-white border-b border-border">
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl mx-auto mb-3.5 flex items-center justify-center shadow-lg bg-gradient-to-br from-amber-400 to-amber-500 text-emerald-950">
              {step === "success" || showActiveLoggedCard ? (
                <CheckCircle2 className="w-8 h-8" />
              ) : (
                <ShieldCheck className="w-8 h-8" />
              )}
            </div>
            <p className="text-[11px] font-bold tracking-widest uppercase text-amber-300 mb-1">
              {t.brandName || "DAR AL TAWHID"}
            </p>
            <h1 className="text-lg sm:text-xl font-extrabold text-white">
              {showActiveLoggedCard
                ? (t.alreadyLoggedInTitle || "أنت مسجل الدخول حالياً")
                : (t.loginTitle || t.verifyEmailTitle || "تسجيل الدخول وتوثيق الحساب")}
            </h1>
            <p className="text-xs text-emerald-100/90 mt-1.5 leading-relaxed">
              {showActiveLoggedCard
                ? (t.alreadyLoggedInSub || "حسابك نشط وموثق ومحفوظ تلقائياً عبر جميع أجهزتك.")
                : (t.loginSubtitle || t.verifyEmailSub || "سجّل دخولك ببريدك الإلكتروني لحفظ مفضلاتك ومزامنة قراءاتك عبر جميع أجهزتك")}
            </p>
          </div>

          {/* Body */}
          <div className="p-5 sm:p-6">
            {/* ALREADY LOGGED IN CARD */}
            {showActiveLoggedCard && (
              <div className="text-center space-y-5 py-1">
                <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 space-y-2">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{t.verifiedSuccessBadge || "حساب موثق"}</span>
                  </div>
                  {user?.full_name && (
                    <p className="text-base font-extrabold text-foreground">{user.full_name}</p>
                  )}
                  <p className="text-sm font-bold text-primary break-all" dir="ltr">
                    {activeLoggedEmail}
                  </p>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => navigate("/")}
                    className="w-full py-3.5 px-5 min-h-[46px] rounded-xl font-bold text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>{t.continueToAppBtn || t.goToHomeBtn || "المتابعة إلى التطبيق"}</span>
                    {isRtl ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                  </button>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSwitchingAccount(true);
                        setEmail("");
                      }}
                      className="py-3 px-3 min-h-[44px] rounded-xl font-bold text-xs text-primary bg-primary/10 hover:bg-primary/20 border border-primary/25 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{t.switchAccount || "تبديل الحساب"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        await logout(false);
                        setEmail("");
                        setFullName("");
                        setSwitchingAccount(false);
                        toast.success(t.logoutSuccess || "تم تسجيل الخروج بنجاح ✓");
                      }}
                      className="py-3 px-3 min-h-[44px] rounded-xl font-bold text-xs text-destructive bg-destructive/10 hover:bg-destructive/20 border border-destructive/25 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>{t.logout || "تسجيل الخروج"}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 1: INPUT EMAIL */}
            {!showActiveLoggedCard && step === "input" && (
              <form onSubmit={handleSendOtp} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1.5">
                    {t.fullName || "الاسم الكامل"}
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={t.fullNameExamplePlaceholder || "مثال: عبد الله الموحد"}
                      disabled={loading || googleLoading}
                      className={`w-full rounded-xl py-3.5 text-sm font-medium bg-background border border-border text-foreground placeholder:text-muted-foreground focus:border-primary outline-none transition-all ${
                        isRtl ? "pr-10 pl-4" : "pl-10 pr-4"
                      }`}
                    />
                    <User
                      className={`w-4 h-4 text-primary absolute top-1/2 -translate-y-1/2 pointer-events-none ${
                        isRtl ? "right-3.5" : "left-3.5"
                      }`}
                    />
                  </div>
                </div>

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
                      placeholder="yourname@gmail.com"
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
                  className="w-full py-3.5 px-4 min-h-[46px] rounded-xl font-bold text-xs sm:text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-md flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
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

                <div className="relative flex items-center justify-center py-1">
                  <div className="border-t border-border w-full" />
                  <span className="bg-card px-3 text-[11px] text-muted-foreground whitespace-nowrap">
                    {t.orContinueWith || "أو المتابعة عبر"}
                  </span>
                  <div className="border-t border-border w-full" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={loading || googleLoading}
                  className="w-full py-3 px-5 min-h-[46px] rounded-xl font-bold text-xs sm:text-sm text-foreground bg-muted/50 hover:bg-muted border border-border transition-all flex items-center justify-center gap-2.5 disabled:opacity-60 cursor-pointer"
                >
                  {googleLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  ) : (
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                      <path
                        fill="#EA4335"
                        d="M12 5c1.6 0 3 .6 4.1 1.7l3.1-3.1C17.3 1.8 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.8C6.2 7.2 8.9 5 12 5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6l3.7 2.9c2.2-2 3.7-5 3.7-8.7z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.3 14.8c-.2-.8-.4-1.6-.4-2.5s.2-1.7.4-2.5L1.6 7C.6 9 0 11.2 0 13.5s.6 4.5 1.6 6.5l3.7-2.9z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.1-6.7-5l-3.7 2.9C3.5 21.4 7.4 24 12 24z"
                      />
                    </svg>
                  )}
                  <span>{t.loginWithGoogle || "المتابعة بحساب Google"}</span>
                </button>

                <div className="pt-2 border-t border-border flex items-center justify-between text-[11px] text-muted-foreground">
                  <button
                    type="button"
                    onClick={() => navigate("/settings")}
                    className="hover:text-foreground flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    {isRtl ? <ArrowRight className="w-3.5 h-3.5" /> : <ArrowLeft className="w-3.5 h-3.5" />}
                    <span>{t.backToSettings || "العودة للإعدادات"}</span>
                  </button>
                  <span className="flex items-center gap-1 text-primary font-medium">
                    <Lock className="w-3 h-3" />
                    {t.otpCodeValidity || "صلاحية الرمز 10 دقائق"}
                  </span>
                </div>
              </form>
            )}

            {/* STEP 2: ENTER 6-DIGIT OTP */}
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
                    className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <span>{t.editEmail || "تعديل البريد"}</span>
                  </button>
                </div>

                {/* Responsive 6-column OTP Grid for all devices (320px to 4K) */}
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
                      className="w-full h-12 sm:h-14 text-center text-lg sm:text-xl font-extrabold rounded-xl bg-background border-2 border-border text-foreground focus:border-primary outline-none transition-all shadow-sm"
                    />
                  ))}
                </div>



                {errorMsg && (
                  <div className="flex items-center justify-between gap-2 text-xs text-destructive bg-destructive/10 border border-destructive/25 rounded-xl px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{errorMsg}</span>
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  <button
                    type="submit"
                    disabled={verifying || otpDigits.join("").length !== 6}
                    className="w-full py-3.5 px-5 min-h-[46px] rounded-xl font-bold text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-md flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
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
                        : "bg-primary/10 text-primary hover:bg-primary/20 border border-primary/25 cursor-pointer"
                    }`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                    {countdown > 0 ? (
                      <span>
                        {t.resendAfter || "إعادة الإرسال بعد"} {countdown}s
                      </span>
                    ) : (
                      <span>{t.resendCode || "إعادة إرسال الرمز"}</span>
                    )}
                  </button>
                </div>

                {remainingAttempts < 5 && remainingAttempts > 0 && (
                  <p className="text-[11px] text-center text-amber-600 dark:text-amber-400 font-medium">
                    {(t.attemptsRemaining || "المحاولات المتبقية: {n} من 5").replace("{n}", remainingAttempts)}
                  </p>
                )}
              </form>
            )}

            {/* STEP 3: VERIFIED SUCCESS */}
            {step === "success" && (
              <div className="text-center space-y-5 py-2">
                <div className="w-16 h-16 rounded-full bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center mx-auto text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-9 h-9" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-foreground">
                    {t.otpSuccessTitle || "تم توثيق البريد الإلكتروني بنجاح!"}
                  </h3>
                  <p className="text-xs text-muted-foreground mt-1 break-all" dir="ltr">
                    {email}
                  </p>
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-2">
                    {t.otpSuccessBadgeDesc || "حسابك الآن يحمل شارة التوثيق والحماية المعتمدة في تطبيق DAR AL TAWHID"}
                  </p>
                </div>
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => navigate("/")}
                    className="w-full py-3.5 px-5 min-h-[46px] rounded-xl font-bold text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-md cursor-pointer"
                  >
                    {t.goToHomeBtn || "الانتقال إلى الصفحة الرئيسية"}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate("/settings")}
                    className="w-full py-3 px-5 min-h-[44px] rounded-xl font-bold text-xs text-foreground bg-muted hover:bg-muted/80 border border-border transition-all cursor-pointer"
                  >
                    {t.backToSettings || "العودة إلى الإعدادات"}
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
