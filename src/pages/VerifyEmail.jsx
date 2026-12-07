import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  Mail,
  CheckCircle2,
  Loader2,
  RefreshCw,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  KeyRound,
  LogOut,
} from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { getAccountEmail, setAccountEmail } from "@/lib/activeUser";
import { restoreAccountData } from "@/lib/accountSync";
import { fetchApiJson } from "@/lib/apiBase";
import { getAccessToken, googleSignIn } from "@/lib/gmailService";

function GoogleLogoIcon({ className = "w-5 h-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export default function VerifyEmail() {
  const navigate = useNavigate();
  const t = useT();
  const { user, checkUserAuth, logout } = useAuth();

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

  const handleGoogleSignIn = async () => {
    setErrorMsg("");
    setGoogleLoading(true);
    try {
      const profile = await base44.auth.signInWithGoogle();
      if (!profile?.email) {
        return;
      }
      setEmail(profile.email);
      restoreAccountData({ email: profile.email }).catch(() => {});
      if (checkUserAuth) await checkUserAuth();
      setSwitchingAccount(false);
      setStep("success");
      toast.success(t.evSuccess);
    } catch (err) {
      if (err?.code === "POPUP_CLOSED") {
        setErrorMsg(err.message || t.googleSignInCancelled);
      } else {
        const msg = err?.message || t.googleSignInError;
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
        authedEmail === targetEmail.toLowerCase().trim() &&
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
            error: t.googleAuthRequired,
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
      setErrorMsg(t.pleaseEnterEmail);
      return;
    }
    if (!validateEmailFormat(targetEmail)) {
      setErrorMsg(t.invalidEmail);
      return;
    }

    setLoading(true);
    try {
      const { ok, status, data } = await requestServerOtp(targetEmail);

      if (!ok || !data?.success) {
        const errText =
          status === 429
            ? t.otpRateLimited || data?.error
            : data?.error || t.sendFailed;
        setErrorMsg(errText);
        toast.error(errText);
        return;
      }

      if (data.verifiedViaGoogleOAuth) {
        await completeSignInSession(targetEmail, data.displayName || "");
        setSwitchingAccount(false);
        setStep("success");
        toast.success(t.evSuccess);
        return;
      }

      if (data.otpToken) {
        setOtpToken(data.otpToken);
      }

      toast.success(t.evSentToast || t.otpSentBannerSuccess);
      setStep("otp");
      setCountdown(30);
      setRemainingAttempts(5);
      setOtpDigits(["", "", "", "", "", ""]);
      setTimeout(() => inputRefs.current[0]?.focus(), 100);
    } catch (err) {
      const errText =
        err?.message || t.otpSendErrorTryAgain || t.serverConnError;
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
            ? t.otpRateLimited || data?.error
            : data?.error || t.sendFailed;
        setErrorMsg(errText);
        toast.error(errText);
        return;
      }

      if (data.verifiedViaGoogleOAuth) {
        await completeSignInSession(targetEmail, data.displayName || "");
        setSwitchingAccount(false);
        setStep("success");
        toast.success(t.evSuccess);
        return;
      }

      if (data.otpToken) {
        setOtpToken(data.otpToken);
      }

      toast.success(t.resendSuccess);
      setCountdown(30);
      setRemainingAttempts(5);
      setOtpDigits(["", "", "", "", "", ""]);
      setTimeout(() => inputRefs.current[0]?.focus(), 100);
    } catch (err) {
      const errText =
        err?.message || t.otpResendErrorNow || t.serverConnError;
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
      setErrorMsg(t.enterAll6Digits);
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
        let errText = data?.error || t.invalidOtp;
        if (rawErr.includes("منتهي") || rawErr.includes("انتهت")) {
          errText = t.otpExpiredError || errText;
        } else if (rawErr.includes("تجاوز") && rawErr.includes("محاولات")) {
          errText = t.otpMaxAttemptsError || errText;
        } else if (typeof data?.remainingAttempts === "number") {
          errText = `${t.evWrongCode} (${t.attemptsRemaining.replace(
            "{n}",
            data.remainingAttempts
          )})`;
        }
        setErrorMsg(errText);
        if (typeof data?.remainingAttempts === "number") {
          setRemainingAttempts(data.remainingAttempts);
        }
        toast.error(errText);
        return;
      }

      await completeSignInSession(targetEmail);
      setSwitchingAccount(false);
      setStep("success");
      toast.success(t.evSuccess);
    } catch {
      setErrorMsg(t.serverConnError);
      toast.error(t.serverConnError);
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
      className="min-h-[78vh] flex flex-col items-center justify-center px-4 sm:px-6 py-8 sm:py-12"
      dir="rtl"
    >
      <div className="w-full max-w-md">
        <div className="relative rounded-3xl overflow-hidden shadow-xl border border-border/80 p-3.5 sm:p-4 transition-all">
          {/* Full-Card Background Artwork */}
          <img
            src="/assets/aistudio/1796475533623_13db7e7c.jpg"
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover object-center select-none pointer-events-none"
          />

          {/* Subtle Theme Tint so the artwork harmonizes cleanly in dark mode */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-black/5 dark:bg-slate-950/35 pointer-events-none"
          />

          {/* Crisp Inner Hairline Border for Clean Corners */}
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-3xl ring-1 ring-inset ring-black/15 dark:ring-white/15 pointer-events-none"
          />

          {/* High-Contrast Frosted Content Panel */}
          <div className="relative z-10 rounded-2xl bg-card/94 backdrop-blur-md border border-border/85 shadow-lg p-5 sm:p-6">
            {/* Title */}
            {step !== "success" && (
              <div className="text-center mb-6">
                <h1 className="text-xl sm:text-2xl font-extrabold text-foreground">
                  {showActiveLoggedCard ? t.alreadyLoggedInTitle : t.loginTitle}
                </h1>
                <p className="text-xs sm:text-sm text-foreground/75 mt-1.5 leading-relaxed font-medium">
                  {showActiveLoggedCard ? t.alreadyLoggedInSub : t.loginSubtitle}
                </p>
              </div>
            )}

            {/* ALREADY LOGGED IN */}
            {showActiveLoggedCard && (
              <div className="text-center space-y-4">
                <div className="p-4 rounded-2xl bg-muted/70 border border-border space-y-1">
                  {user?.full_name && (
                    <p className="text-base font-extrabold text-foreground">
                      {user.full_name}
                    </p>
                  )}
                  <p
                    className="text-sm font-bold text-primary break-all"
                    dir="ltr"
                  >
                    {activeLoggedEmail}
                  </p>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => navigate("/")}
                    className="w-full py-3.5 px-5 min-h-[46px] rounded-[4px_20px_4px_20px] font-bold text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>{t.continueToAppBtn || t.goToHomeBtn}</span>
                    <ArrowLeft className="w-4 h-4" />
                  </button>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSwitchingAccount(true);
                        setEmail("");
                        setErrorMsg("");
                      }}
                      className="py-3 px-3 min-h-[44px] rounded-xl font-bold text-xs text-primary bg-primary/10 hover:bg-primary/15 border border-primary/25 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{t.switchAccount}</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        await logout(false);
                        setEmail("");
                        setSwitchingAccount(false);
                        toast.success(t.logoutSuccess);
                      }}
                      className="py-3 px-3 min-h-[44px] rounded-xl font-bold text-xs text-destructive bg-destructive/10 hover:bg-destructive/15 border border-destructive/25 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>{t.logout}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 1: GOOGLE SIGN-IN + EMAIL OTP LOGIN */}
            {!showActiveLoggedCard && step === "input" && (
              <div className="space-y-4">
                {/* Primary Firebase Google Sign-In Button */}
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={googleLoading || loading}
                  data-testid="google-signin-btn"
                  className="w-full py-3.5 px-4 min-h-[48px] rounded-[4px_20px_4px_20px] font-bold text-sm bg-background hover:bg-muted text-foreground border-2 border-border hover:border-primary/50 transition-all shadow-sm flex items-center justify-center gap-3 disabled:opacity-60 cursor-pointer"
                >
                  {googleLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-primary" />
                      <span>{t.signingInWithGoogle}</span>
                    </>
                  ) : (
                    <>
                      <GoogleLogoIcon className="w-5 h-5 shrink-0" />
                      <span>{t.continueWithGoogle}</span>
                    </>
                  )}
                </button>

                {/* Divider */}
                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-border" />
                  <span className="shrink-0 mx-3 text-xs font-semibold text-muted-foreground">
                    {t.orContinueWithEmail}
                  </span>
                  <div className="flex-grow border-t border-border" />
                </div>

                {/* Email OTP Form */}
                <form onSubmit={handleSendOtp} className="space-y-4">
                  <div>
                    <label
                      htmlFor="login-email-input"
                      className="block text-xs font-bold text-foreground mb-1.5"
                    >
                      {t.email}
                    </label>
                    <div className="relative">
                      <input
                        id="login-email-input"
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
                    <div className="flex items-center gap-2 text-xs font-semibold text-destructive bg-destructive/10 border border-destructive/30 rounded-xl px-3.5 py-2.5">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading || googleLoading}
                    className="w-full py-3.5 px-4 min-h-[46px] rounded-[4px_20px_4px_20px] font-bold text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-md flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t.sendingOtp}</span>
                      </>
                    ) : (
                      <>
                        <KeyRound className="w-4 h-4" />
                        <span>{t.evSend}</span>
                      </>
                    )}
                  </button>

                  <div className="pt-2 flex justify-center">
                    <button
                      type="button"
                      onClick={() => navigate("/settings")}
                      className="text-xs font-bold text-foreground/80 hover:text-primary inline-flex items-center gap-1 transition-colors cursor-pointer py-1.5 px-3 rounded-lg hover:bg-muted/60"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span>{t.backToSettings}</span>
                    </button>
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
                      {t.enterOtp6Digits}
                    </p>
                    <p className="text-[11px] text-foreground/75 mt-0.5 font-medium">
                      {t.otpSentTo}{" "}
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
                    className="text-xs font-bold text-primary hover:underline cursor-pointer px-2 py-1 rounded-lg hover:bg-primary/10"
                  >
                    {t.editEmail}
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
                  <div className="flex items-center gap-2 text-xs font-semibold text-destructive bg-destructive/10 border border-destructive/30 rounded-xl px-3.5 py-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="space-y-2.5">
                  <button
                    type="submit"
                    disabled={verifying || otpDigits.join("").length !== 6}
                    className="w-full py-3.5 px-5 min-h-[46px] rounded-[4px_20px_4px_20px] font-bold text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-md flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {verifying ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t.verifyingOtp}</span>
                      </>
                    ) : (
                      <span>{t.verifyCodeBtn}</span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleResendOtp}
                    disabled={countdown > 0 || loading}
                    className={`w-full py-3 px-4 min-h-[44px] rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all ${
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
                        {t.resendAfter} {countdown}s
                      </span>
                    ) : (
                      <span>{t.resendCode}</span>
                    )}
                  </button>
                </div>

                {remainingAttempts < 5 && remainingAttempts > 0 && (
                  <p className="text-[11px] text-center text-amber-600 dark:text-amber-400 font-bold">
                    {t.attemptsRemaining.replace("{n}", remainingAttempts)}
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
                    {t.otpSuccessTitle}
                  </h3>
                  <p
                    className="text-xs text-foreground/75 font-semibold mt-1 break-all"
                    dir="ltr"
                  >
                    {email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate("/")}
                  className="w-full py-3.5 px-5 min-h-[46px] rounded-[4px_20px_4px_20px] font-bold text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-md cursor-pointer"
                >
                  {t.backToHome}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
