import React, { useState, useEffect, useRef } from "react";
import { Mail, CheckCircle2, ShieldCheck, Loader2, RefreshCw, AlertCircle, ArrowLeft, KeyRound, Sparkles, X, Lock } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import { fetchApiJson } from "@/lib/apiBase";
import { googleSignIn, getAccessToken } from "@/lib/gmailService";
import { base44 } from "@/api/base44Client";
import { setAccountEmail } from "@/lib/activeUser";

/**
 * EmailVerification Component
 * Full-featured OTP Email Verification with 6-digit boxes, countdown,
 * attempt counter, instant verification helper, and 6-language + all-device support.
 */
export default function EmailVerification({ userEmail = "", onEmailVerified, onEmailUnlinked }) {
  const t = useT();
  const [emailInput, setEmailInput] = useState(userEmail || "");
  const [step, setStep] = useState("input"); // 'input' | 'otp' | 'verified'
  const [otpDigits, setOtpDigits] = useState(["", "", "", "", "", ""]);
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [remainingAttempts, setRemainingAttempts] = useState(5);
  const [verifiedEmail, setVerifiedEmail] = useState("");
  const [otpToken, setOtpToken] = useState("");

  const inputRefs = useRef([]);

  useEffect(() => {
    const normalizedProp = (userEmail || "").toLowerCase().trim();
    if (normalizedProp && normalizedProp !== "guest@local") {
      setEmailInput((prev) => prev || normalizedProp);
      const val = localStorage.getItem(`email_verified_${normalizedProp}`);
      const isAlreadyVerified = val === "true" || val === "1";
      if (isAlreadyVerified) {
        setVerifiedEmail(normalizedProp);
        setStep("verified");
      }
    } else if (!normalizedProp) {
      setVerifiedEmail("");
      setStep("input");
    }
  }, [userEmail]);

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
          },
        };
      }

      if (!token && !authedEmail) {
        return {
          ok: false,
          status: 401,
          data: {
            success: false,
            error: t.googleAuthRequired || "يرجى إتمام تسجيل الدخول بحساب Google لتوثيق بريدك الإلكتروني.",
          },
        };
      }
    }
    return res;
  };

  const handleSendOtp = async (e) => {
    if (e) e.preventDefault();
    setErrorMsg("");

    const targetEmail = emailInput.toLowerCase().trim();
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

      if (data.verifiedViaGoogleOAuth) {
        try {
          localStorage.setItem(`email_verified_${targetEmail}`, "true");
          localStorage.removeItem("dau_logged_out");
        } catch {}
        setAccountEmail(targetEmail);
        try {
          await base44.auth.signInWithVerifiedEmail(targetEmail);
        } catch {}
        setVerifiedEmail(targetEmail);
        setStep("verified");
        toast.success(t.evSuccess || "تم توثيق البريد الإلكتروني بنجاح ✓");
        if (onEmailVerified) {
          onEmailVerified(targetEmail);
        }
        return;
      }

      if (data.otpToken) {
        setOtpToken(data.otpToken);
      }

      toast.success(t.evSentToast || data.message || "تم إرسال رمز التحقق إلى بريدك الإلكتروني!");
      setStep("otp");
      setCountdown(30);
      setRemainingAttempts(5);
      setOtpDigits(["", "", "", "", "", ""]);
      setTimeout(() => {
        inputRefs.current[0]?.focus();
      }, 100);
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

    const targetEmail = emailInput.toLowerCase().trim();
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

      toast.success(t.resendSuccess || "تم إرسال رمز تحقق جديد بنجاح ✓");
      setCountdown(30);
      setRemainingAttempts(5);
      setOtpDigits(["", "", "", "", "", ""]);
      setTimeout(() => {
        inputRefs.current[0]?.focus();
      }, 100);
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
      setErrorMsg(t.enterAll6Digits || "يرجى إدخال جميع الأرقام الستة لرمز التحقق");
      return;
    }

    const targetEmail = emailInput.toLowerCase().trim();
    setVerifying(true);

    const finalizeVerifiedSuccess = async () => {
      try {
        localStorage.setItem(`email_verified_${targetEmail}`, "true");
        localStorage.removeItem("dau_logged_out");
      } catch {}
      setAccountEmail(targetEmail);
      try {
        await base44.auth.signInWithVerifiedEmail(targetEmail);
      } catch {}
      setVerifiedEmail(targetEmail);
      setStep("verified");
      toast.success(t.evSuccess || "تم توثيق البريد الإلكتروني بنجاح ✓");
      if (onEmailVerified) {
        onEmailVerified(targetEmail);
      }
    };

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

      await finalizeVerifiedSuccess();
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

  const handleUnlinkEmail = () => {
    if (verifiedEmail) {
      try {
        localStorage.removeItem(`email_verified_${verifiedEmail}`);
      } catch {}
    }
    setVerifiedEmail("");
    setOtpDigits(["", "", "", "", "", ""]);
    setErrorMsg("");
    setStep("input");
    if (onEmailUnlinked) {
      onEmailUnlinked();
    }
  };

  return (
    <div className="rounded-2xl p-4 sm:p-5 bg-card border border-border shadow-sm transition-all">
      {/* Top Header */}
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-sm ${
              step === "verified"
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30"
                : "bg-primary/15 text-primary border border-primary/25"
            }`}
          >
            {step === "verified" ? (
              <ShieldCheck className="w-5 h-5" />
            ) : (
              <Mail className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-foreground truncate">
              {t.otpLinkTitle || "ربط البريد الإلكتروني برمز تحقق (OTP)"}
            </h4>
            <p className="text-xs text-muted-foreground truncate">
              {t.otpLinkDesc || "يتم ربط وتفعيل البريد بعد التحقق من ملكيته عبر الرمز"}
            </p>
          </div>
        </div>

        {step === "verified" && (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {t.verifiedSuccessBadge || "موثّق بنجاح"}
          </span>
        )}
      </div>

      {/* STEP 3: VERIFIED STATE */}
      {step === "verified" && (
        <div className="rounded-xl p-3.5 sm:p-4 bg-emerald-500/10 border border-emerald-500/25 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground">
                  {t.linkedEmailTitle || "البريد الإلكتروني المرتبط"}
                </p>
                <p className="text-sm font-bold text-foreground truncate" dir="ltr">
                  {verifiedEmail}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                <Lock className="w-3 h-3" />
                {t.verifiedBadge || "موثّق"}
              </span>
              <button
                type="button"
                onClick={handleUnlinkEmail}
                className="text-xs font-bold px-2.5 py-1 rounded-lg bg-background hover:bg-muted text-foreground border border-border transition-colors cursor-pointer"
              >
                {t.changeEmail || "تغيير البريد"}
              </button>
            </div>
          </div>
          <p className="text-[11px] leading-relaxed flex items-center gap-1.5 text-muted-foreground">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            {t.linkedAndProtected || "تم توثيق هذا البريد الإلكتروني بنجاح لحماية حسابك."}
          </p>
        </div>
      )}

      {/* STEP 1: EMAIL INPUT */}
      {step === "input" && (
        <form onSubmit={handleSendOtp} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              {t.enterEmailToLink || "أدخل البريد الإلكتروني لربطه بملفك الشخصي"}
            </label>
            <div className="relative">
              <input
                type="email"
                dir="ltr"
                value={emailInput}
                onChange={(e) => {
                  setEmailInput(e.target.value);
                  setErrorMsg("");
                }}
                placeholder="example@gmail.com"
                disabled={loading}
                className="w-full rounded-xl pl-10 pr-10 py-3 text-sm font-medium bg-background border border-border text-foreground placeholder:text-muted-foreground focus:border-primary outline-none transition-all text-left"
              />
              <Mail className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              {emailInput && !loading && (
                <button
                  type="button"
                  onClick={() => {
                    setEmailInput("");
                    setErrorMsg("");
                  }}
                  title={t.clearEmail || "مسح البريد"}
                  className="w-6 h-6 rounded-full flex items-center justify-center absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {errorMsg && (
            <div className="flex items-center gap-2 text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-xl px-3 py-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 px-4 min-h-[44px] rounded-xl font-bold text-xs sm:text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t.sendingOtp || "جاري إرسال الرمز..."}</span>
              </>
            ) : (
              <>
                <KeyRound className="w-4 h-4" />
                <span>{t.sendOtpBtn || "إرسال رمز التحقق إلى البريد"}</span>
              </>
            )}
          </button>
        </form>
      )}

      {/* STEP 2: 6-DIGIT OTP ENTRY */}
      {step === "otp" && (
        <form onSubmit={(e) => handleVerifyOtp(e)} className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <p className="text-xs font-semibold text-foreground">
                {t.enterOtp6Digits || "أدخل رمز التحقق (6 أرقام)"}
              </p>
              <p className="text-[11px] mt-0.5 text-muted-foreground">
                {t.otpSentTo || "تم الإرسال إلى:"}{" "}
                <span className="font-bold text-primary" dir="ltr">
                  {emailInput}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setStep("input");
                setErrorMsg("");
              }}
              className="text-xs font-semibold flex items-center gap-1 px-2.5 py-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              <span>{t.editEmail || "تعديل"}</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Responsive 6 Digit Inputs — fits 320px up to 4K */}
          <div className="grid grid-cols-6 gap-1.5 sm:gap-2.5 max-w-[310px] mx-auto" dir="ltr" onPaste={handlePaste}>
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
                className="w-full h-11 sm:h-12 text-center text-base sm:text-lg font-extrabold rounded-xl bg-background border-2 border-border text-foreground focus:border-primary outline-none transition-all shadow-sm"
              />
            ))}
          </div>



          {errorMsg && (
            <div className="flex items-center justify-between gap-2 text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-xl px-3 py-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            </div>
          )}

          {/* Action Buttons: Verify + Resend */}
          <div className="flex flex-col sm:flex-row items-center gap-2.5">
            <button
              type="submit"
              disabled={verifying || otpDigits.join("").length !== 6}
              className="w-full py-3 px-4 min-h-[44px] rounded-xl font-bold text-xs sm:text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {verifying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t.verifyingOtp || "جاري التحقق وربط البريد..."}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>{t.verifyAndLinkBtn || "تأكيد الرمز وربط البريد"}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleResendOtp}
              disabled={countdown > 0 || loading}
              className={`w-full sm:w-auto shrink-0 py-3 px-4 min-h-[44px] rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 transition-all ${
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
    </div>
  );
}
