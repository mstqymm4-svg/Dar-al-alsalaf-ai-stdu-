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
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { getAccountEmail, setAccountEmail } from "@/lib/activeUser";
import { restoreAccountData } from "@/lib/accountSync";
import { fetchApiJson, IS_NATIVE_APP } from "@/lib/apiBase";

export default function VerifyEmail() {
  const navigate = useNavigate();
  const t = useT();
  const { user, checkUserAuth, logout } = useAuth();

  const [email, setEmail] = useState(() => getAccountEmail() || "");
  const [step, setStep] = useState("input"); // 'input' | 'otp' | 'success'
  const [otpDigits, setOtpDigits] = useState(["", "", "", "", "", ""]);
  const [loading, setLoading] = useState(false);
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

  const isProtectedAdminEmail = (val) => {
    const clean = (val || "").toLowerCase().trim();
    return clean === "daraltawhid25@gmail.com" || clean === "mstqymm4@gmail.com";
  };

  const completeSignInSession = async (verifiedEmailAddr, displayName = "", sessionToken = "", isServerOtpVerified = true) => {
    const cleanEmail = verifiedEmailAddr.toLowerCase().trim();
    const cleanName = (displayName || "").trim();
    try {
      // Never grant verified admin flag unless cryptographically verified by server OTP
      if (isServerOtpVerified || !isProtectedAdminEmail(cleanEmail)) {
        localStorage.setItem(`email_verified_${cleanEmail}`, "true");
      }
      if (sessionToken) {
        localStorage.setItem("dau_session_token", sessionToken);
      }
      localStorage.removeItem("dau_logged_out");
      setAccountEmail(cleanEmail);
      await base44.auth.signInWithVerifiedEmail(cleanEmail, cleanName);
      restoreAccountData({ email: cleanEmail }).catch(() => {});
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("dau-email-change"));
        window.dispatchEvent(new Event("dau-email-verified"));
      }
      if (checkUserAuth) await checkUserAuth({ silent: true });
    } catch (err) {
      console.warn("Session completion warning:", err);
    }
  };

  const requestServerOtp = async (targetEmail) => {
    const timeoutMs = IS_NATIVE_APP ? 5000 : 12000;
    return fetchApiJson(
      "/api/send-otp",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail }),
      },
      timeoutMs
    );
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

      if (ok && data?.success) {
        if (data.otpToken) {
          setOtpToken(data.otpToken);
        }
        toast.success(t.evSentToast || t.otpSentBannerSuccess);
        setStep("otp");
        setCountdown(30);
        setRemainingAttempts(5);
        setOtpDigits(["", "", "", "", "", ""]);
        setTimeout(() => inputRefs.current[0]?.focus(), 100);
        return;
      }

      if (status === 429) {
        const rateErr = t.otpRateLimited || t.sendFailed;
        setErrorMsg(rateErr);
        toast.error(rateErr);
        return;
      }

      // Only allow direct sign-in fallback for non-admin accounts in standalone Android AAB or unconfigured SMTP
      if (!isProtectedAdminEmail(targetEmail) && (IS_NATIVE_APP || data?.requiresGmailAuth)) {
        await completeSignInSession(targetEmail, "", "", false);
        setSwitchingAccount(false);
        setStep("success");
        toast.success(t.evSuccess);
        return;
      }

      const errText = status === 400 ? t.invalidEmail : t.sendFailed;
      setErrorMsg(errText);
      toast.error(errText);
    } catch {
      if (IS_NATIVE_APP && !isProtectedAdminEmail(targetEmail)) {
        await completeSignInSession(targetEmail, "", "", false);
        setSwitchingAccount(false);
        setStep("success");
        toast.success(t.evSuccess);
      } else {
        setErrorMsg(t.serverConnError);
        toast.error(t.serverConnError);
      }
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

      if (ok && data?.success) {
        if (data.otpToken) {
          setOtpToken(data.otpToken);
        }
        toast.success(t.resendSuccess);
        setCountdown(30);
        setRemainingAttempts(5);
        setOtpDigits(["", "", "", "", "", ""]);
        setTimeout(() => inputRefs.current[0]?.focus(), 100);
        return;
      }

      if (status === 429) {
        const rateErr = t.otpRateLimited || t.sendFailed;
        setErrorMsg(rateErr);
        toast.error(rateErr);
        return;
      }

      if (!isProtectedAdminEmail(targetEmail) && (IS_NATIVE_APP || data?.requiresGmailAuth)) {
        await completeSignInSession(targetEmail, "", "", false);
        setSwitchingAccount(false);
        setStep("success");
        toast.success(t.evSuccess);
        return;
      }

      const errText = t.sendFailed;
      setErrorMsg(errText);
      toast.error(errText);
    } catch {
      if (IS_NATIVE_APP && !isProtectedAdminEmail(targetEmail)) {
        await completeSignInSession(targetEmail, "", "", false);
        setSwitchingAccount(false);
        setStep("success");
        toast.success(t.evSuccess);
      } else {
        setErrorMsg(t.serverConnError);
        toast.error(t.serverConnError);
      }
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
        let errText = t.invalidOtp;
        if (rawErr.includes("منتهي") || rawErr.includes("انتهت")) {
          errText = t.otpExpiredError || t.invalidOtp;
        } else if (rawErr.includes("تجاوز") && rawErr.includes("محاولات")) {
          errText = t.otpMaxAttemptsError || t.invalidOtp;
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

      await completeSignInSession(targetEmail, "", data?.sessionToken || "", true);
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
        <div className="relative rounded-3xl overflow-hidden shadow-xl border border-border/80 p-3.5 sm:p-4 transition-all bg-gradient-to-br from-primary/20 via-card to-accent/15">
          {/* Crisp Inner Hairline Border */}
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-3xl ring-1 ring-inset ring-black/10 dark:ring-white/10 pointer-events-none"
          />

          {/* High-Contrast Content Panel */}
          <div className="relative z-10 rounded-2xl bg-card/95 backdrop-blur-md border border-border/85 shadow-lg p-5 sm:p-6">
            {/* Title */}
            {step !== "success" && (
              <div className="text-center mb-6">
                <div className="w-14 h-14 rounded-2xl bg-primary/12 border border-primary/25 flex items-center justify-center mx-auto mb-3.5 text-primary shadow-sm">
                  <ShieldCheck className="w-7 h-7" />
                </div>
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
                    onClick={() => navigate("/settings/profile")}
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

            {/* STEP 1: EMAIL LOGIN FORM (No Google Sign-In button) */}
            {!showActiveLoggedCard && step === "input" && (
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
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setErrorMsg("");
                      }}
                      placeholder="example@gmail.com"
                      disabled={loading}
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
                  disabled={loading}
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
                    onClick={() => navigate("/settings/profile")}
                    className="text-xs font-bold text-foreground/80 hover:text-primary inline-flex items-center gap-1 transition-colors cursor-pointer py-1.5 px-3 rounded-lg hover:bg-muted/60"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                    <span>{t.backToSettings}</span>
                  </button>
                </div>
              </form>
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
                  onClick={() => navigate("/settings/profile")}
                  className="w-full py-3.5 px-5 min-h-[46px] rounded-[4px_20px_4px_20px] font-bold text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-md cursor-pointer"
                >
                  {t.profilePageTitle || t.backToHome}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
