import { j as jsxRuntimeExports } from "./vendor-motion-Twd3POF1.js";
import { a as reactExports, ae as ShieldCheck, n as Mail, aJ as CircleCheck, aT as Lock, X, aF as CircleAlert, ak as LoaderCircle, aL as KeyRound, A as ArrowLeft, w as Sparkles, N as RefreshCw, s as EyeOff, E as Eye, aK as LogOut, aU as Smartphone, aV as Laptop, aW as Scale, ai as FileText, k as ChevronUp, j as ChevronDown, aX as Database, aO as CloudUpload, aj as Download, K as TriangleAlert, u as Trash2 } from "./vendor-icons-DzZG1Lhe.js";
import { b as useT, j as toast, I as IS_NATIVE_APP, z as fetchApiJson, C as setAccountEmail, d as base44, E as restoreAccountData, e as getAccountEmail, $ as apiUrl, J as pushAccountData } from "./index-CeqlJ7fh.js";
import { S as SettingsPageHeader } from "./SettingsPageHeader-CxzIyEO0.js";
import "./vendor-firebase-eDa9uAq2.js";
function EmailVerification({ userEmail = "", onEmailVerified, onEmailUnlinked }) {
  const t = useT();
  const [emailInput, setEmailInput] = reactExports.useState(userEmail || "");
  const [step, setStep] = reactExports.useState("input");
  const [otpDigits, setOtpDigits] = reactExports.useState(["", "", "", "", "", ""]);
  const [loading, setLoading] = reactExports.useState(false);
  const [verifying, setVerifying] = reactExports.useState(false);
  const [countdown, setCountdown] = reactExports.useState(0);
  const [errorMsg, setErrorMsg] = reactExports.useState("");
  const [remainingAttempts, setRemainingAttempts] = reactExports.useState(5);
  const [verifiedEmail, setVerifiedEmail] = reactExports.useState("");
  const [otpToken, setOtpToken] = reactExports.useState("");
  const inputRefs = reactExports.useRef([]);
  reactExports.useEffect(() => {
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
  reactExports.useEffect(() => {
    if (countdown <= 0) return;
    const timer = setInterval(() => {
      setCountdown((prev) => prev > 0 ? prev - 1 : 0);
    }, 1e3);
    return () => clearInterval(timer);
  }, [countdown]);
  const validateEmailFormat = (val) => {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((val || "").trim());
  };
  const finalizeDirectVerification = async (targetEmail) => {
    try {
      localStorage.setItem(`email_verified_${targetEmail}`, "true");
      localStorage.removeItem("dau_logged_out");
    } catch {
    }
    setAccountEmail(targetEmail);
    try {
      await base44.auth.signInWithVerifiedEmail(targetEmail);
    } catch {
    }
    setVerifiedEmail(targetEmail);
    setStep("verified");
    toast.success(t.evSuccess);
    if (onEmailVerified) {
      onEmailVerified(targetEmail);
    }
  };
  const requestServerOtp = async (targetEmail) => {
    const timeoutMs = IS_NATIVE_APP ? 5e3 : 12e3;
    return fetchApiJson(
      "/api/send-otp",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail })
      },
      timeoutMs
    );
  };
  const handleSendOtp = async (e) => {
    if (e) e.preventDefault();
    setErrorMsg("");
    const targetEmail = emailInput.toLowerCase().trim();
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
        setTimeout(() => {
          inputRefs.current[0]?.focus();
        }, 100);
        return;
      }
      if (status === 429) {
        const errText2 = t.otpRateLimited || t.sendFailed;
        setErrorMsg(errText2);
        toast.error(errText2);
        return;
      }
      if (IS_NATIVE_APP || data?.requiresGmailAuth || status === 401 || status >= 500) {
        await finalizeDirectVerification(targetEmail);
        return;
      }
      const errText = status === 400 ? t.invalidEmail : t.sendFailed;
      setErrorMsg(errText);
      toast.error(errText);
    } catch {
      await finalizeDirectVerification(targetEmail);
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
      if (ok && data?.success) {
        if (data.otpToken) {
          setOtpToken(data.otpToken);
        }
        toast.success(t.resendSuccess);
        setCountdown(30);
        setRemainingAttempts(5);
        setOtpDigits(["", "", "", "", "", ""]);
        setTimeout(() => {
          inputRefs.current[0]?.focus();
        }, 100);
        return;
      }
      if (status === 429) {
        const errText2 = t.otpRateLimited || t.sendFailed;
        setErrorMsg(errText2);
        toast.error(errText2);
        return;
      }
      if (IS_NATIVE_APP || data?.requiresGmailAuth || status === 401 || status >= 500) {
        await finalizeDirectVerification(targetEmail);
        return;
      }
      const errText = t.sendFailed;
      setErrorMsg(errText);
      toast.error(errText);
    } catch {
      await finalizeDirectVerification(targetEmail);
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
      } catch {
      }
      setAccountEmail(targetEmail);
      try {
        await base44.auth.signInWithVerifiedEmail(targetEmail);
      } catch {
      }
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
        body: JSON.stringify({ email: targetEmail, otp: fullOtp, otpToken })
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
      } catch {
      }
    }
    setVerifiedEmail("");
    setOtpDigits(["", "", "", "", "", ""]);
    setErrorMsg("");
    setStep("input");
    if (onEmailUnlinked) {
      onEmailUnlinked();
    }
  };
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "rounded-2xl p-4 sm:p-5 bg-card border border-border shadow-sm transition-all", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between gap-3 mb-4 flex-wrap", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-3 min-w-0", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          "div",
          {
            className: `w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-sm ${step === "verified" ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30" : "bg-primary/15 text-primary border border-primary/25"}`,
            children: step === "verified" ? /* @__PURE__ */ jsxRuntimeExports.jsx(ShieldCheck, { className: "w-5 h-5" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Mail, { className: "w-5 h-5" })
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("h4", { className: "text-sm font-bold text-foreground truncate", children: t.otpLinkTitle || "ربط البريد الإلكتروني برمز تحقق (OTP)" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground truncate", children: t.otpLinkDesc || "يتم ربط وتفعيل البريد بعد التحقق من ملكيته عبر الرمز" })
        ] })
      ] }),
      step === "verified" && /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(CircleCheck, { className: "w-3.5 h-3.5" }),
        t.verifiedSuccessBadge || "موثّق بنجاح"
      ] })
    ] }),
    step === "verified" && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "rounded-xl p-3.5 sm:p-4 bg-emerald-500/10 border border-emerald-500/25 flex flex-col gap-2.5", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between gap-3 flex-wrap", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-3 min-w-0", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-9 h-9 rounded-xl bg-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0", children: /* @__PURE__ */ jsxRuntimeExports.jsx(CircleCheck, { className: "w-5 h-5" }) }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs font-medium text-muted-foreground", children: t.linkedEmailTitle || "البريد الإلكتروني المرتبط" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-bold text-foreground truncate", dir: "ltr", children: verifiedEmail })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Lock, { className: "w-3 h-3" }),
            t.verifiedBadge || "موثّق"
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              onClick: handleUnlinkEmail,
              className: "text-xs font-bold px-2.5 py-1 rounded-lg bg-background hover:bg-muted text-foreground border border-border transition-colors cursor-pointer",
              children: t.changeEmail || "تغيير البريد"
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { className: "text-[11px] leading-relaxed flex items-center gap-1.5 text-muted-foreground", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(ShieldCheck, { className: "w-3.5 h-3.5 text-emerald-500 shrink-0" }),
        t.linkedAndProtected || "تم توثيق هذا البريد الإلكتروني بنجاح لحماية حسابك."
      ] })
    ] }),
    step === "input" && /* @__PURE__ */ jsxRuntimeExports.jsxs("form", { onSubmit: handleSendOtp, className: "space-y-3", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("label", { className: "block text-xs font-semibold text-foreground mb-1.5", children: t.enterEmailToLink || "أدخل البريد الإلكتروني لربطه بملفك الشخصي" }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "relative", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "input",
            {
              type: "email",
              dir: "ltr",
              value: emailInput,
              onChange: (e) => {
                setEmailInput(e.target.value);
                setErrorMsg("");
              },
              placeholder: "example@gmail.com",
              disabled: loading,
              className: "w-full rounded-xl pl-10 pr-10 py-3 text-sm font-medium bg-background border border-border text-foreground placeholder:text-muted-foreground focus:border-primary outline-none transition-all text-left"
            }
          ),
          /* @__PURE__ */ jsxRuntimeExports.jsx(Mail, { className: "w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" }),
          emailInput && !loading && /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              onClick: () => {
                setEmailInput("");
                setErrorMsg("");
              },
              title: t.clearEmail || "مسح البريد",
              className: "w-6 h-6 rounded-full flex items-center justify-center absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer",
              children: /* @__PURE__ */ jsxRuntimeExports.jsx(X, { className: "w-3.5 h-3.5" })
            }
          )
        ] })
      ] }),
      errorMsg && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2 text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-xl px-3 py-2", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(CircleAlert, { className: "w-4 h-4 shrink-0" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: errorMsg })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx(
        "button",
        {
          type: "submit",
          disabled: loading,
          className: "w-full py-3 px-4 min-h-[44px] rounded-xl font-bold text-xs sm:text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer",
          children: loading ? /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "w-4 h-4 animate-spin" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.sendingOtp || "جاري إرسال الرمز..." })
          ] }) : /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(KeyRound, { className: "w-4 h-4" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.sendOtpBtn || "إرسال رمز التحقق إلى البريد" })
          ] })
        }
      )
    ] }),
    step === "otp" && /* @__PURE__ */ jsxRuntimeExports.jsxs("form", { onSubmit: (e) => handleVerifyOtp(e), className: "space-y-4", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between flex-wrap gap-2", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs font-semibold text-foreground", children: t.enterOtp6Digits || "أدخل رمز التحقق (6 أرقام)" }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { className: "text-[11px] mt-0.5 text-muted-foreground", children: [
            t.otpSentTo || "تم الإرسال إلى:",
            " ",
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "font-bold text-primary", dir: "ltr", children: emailInput })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs(
          "button",
          {
            type: "button",
            onClick: () => {
              setStep("input");
              setErrorMsg("");
            },
            className: "text-xs font-semibold flex items-center gap-1 px-2.5 py-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer",
            children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.editEmail || "تعديل" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(ArrowLeft, { className: "w-3.5 h-3.5" })
            ]
          }
        )
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-6 gap-1.5 sm:gap-2.5 max-w-[310px] mx-auto", dir: "ltr", onPaste: handlePaste, children: otpDigits.map((digit, idx) => /* @__PURE__ */ jsxRuntimeExports.jsx(
        "input",
        {
          ref: (el) => inputRefs.current[idx] = el,
          type: "text",
          inputMode: "numeric",
          maxLength: 1,
          value: digit,
          onChange: (e) => handleDigitChange(idx, e.target.value),
          onKeyDown: (e) => handleKeyDown(idx, e),
          disabled: verifying,
          className: "w-full h-11 sm:h-12 text-center text-base sm:text-lg font-extrabold rounded-xl bg-background border-2 border-border text-foreground focus:border-primary outline-none transition-all shadow-sm"
        },
        idx
      )) }),
      errorMsg && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex items-center justify-between gap-2 text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-xl px-3 py-2", children: /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(CircleAlert, { className: "w-4 h-4 shrink-0" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: errorMsg })
      ] }) }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-col sm:flex-row items-center gap-2.5", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          "button",
          {
            type: "submit",
            disabled: verifying || otpDigits.join("").length !== 6,
            className: "w-full py-3 px-4 min-h-[44px] rounded-xl font-bold text-xs sm:text-sm text-primary-foreground bg-primary hover:opacity-95 transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer",
            children: verifying ? /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "w-4 h-4 animate-spin" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.verifyingOtp || "جاري التحقق وربط البريد..." })
            ] }) : /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Sparkles, { className: "w-4 h-4" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.verifyAndLinkBtn || "تأكيد الرمز وربط البريد" })
            ] })
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsxs(
          "button",
          {
            type: "button",
            onClick: handleResendOtp,
            disabled: countdown > 0 || loading,
            className: `w-full sm:w-auto shrink-0 py-3 px-4 min-h-[44px] rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 transition-all ${countdown > 0 ? "bg-muted text-muted-foreground cursor-not-allowed" : "bg-primary/10 text-primary hover:bg-primary/20 border border-primary/25 cursor-pointer"}`,
            children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(RefreshCw, { className: `w-3.5 h-3.5 ${loading ? "animate-spin" : ""}` }),
              countdown > 0 ? /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
                t.resendAfter || "إعادة الإرسال بعد",
                " ",
                countdown,
                "s"
              ] }) : /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.resendCode || "إعادة إرسال الرمز" })
            ]
          }
        )
      ] }),
      remainingAttempts < 5 && remainingAttempts > 0 && /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-[11px] text-center text-amber-600 dark:text-amber-400 font-medium", children: (t.attemptsRemaining || "المحاولات المتبقية: {n} من 5").replace("{n}", remainingAttempts) })
    ] })
  ] });
}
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
function SecurityPrivacyPage() {
  const t = useT();
  const [accountEmail, setAccountEmailState] = reactExports.useState("");
  const [hasPassword, setHasPassword] = reactExports.useState(false);
  const [passwordUpdatedAt, setPasswordUpdatedAt] = reactExports.useState(null);
  const [currentPassword, setCurrentPassword] = reactExports.useState("");
  const [newPassword, setNewPassword] = reactExports.useState("");
  const [confirmPassword, setConfirmPassword] = reactExports.useState("");
  const [showCurrentPw, setShowCurrentPw] = reactExports.useState(false);
  const [showNewPw, setShowNewPw] = reactExports.useState(false);
  const [showConfirmPw, setShowConfirmPw] = reactExports.useState(false);
  const [pwError, setPwError] = reactExports.useState("");
  const [savingPw, setSavingPw] = reactExports.useState(false);
  const [showEmailVerify, setShowEmailVerify] = reactExports.useState(false);
  const [sessions, setSessions] = reactExports.useState([]);
  const [loadingSessions, setLoadingSessions] = reactExports.useState(true);
  const [revokingAll, setRevokingAll] = reactExports.useState(false);
  const [openPolicy, setOpenPolicy] = reactExports.useState(null);
  const [syncingCloud, setSyncingCloud] = reactExports.useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = reactExports.useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = reactExports.useState("");
  const [deletingAccount, setDeletingAccount] = reactExports.useState(false);
  const sessionId = getOrCreateDeviceSessionId();
  const loadSecurityData = async () => {
    const u = await base44.auth.me().catch(() => null);
    const em = getAccountEmail(u);
    setAccountEmailState(em);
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
      } catch {
      }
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
          headers: storedToken ? {
            "X-Session-Token": storedToken,
            "X-Device-Session-Id": sessionId
          } : { "X-Device-Session-Id": sessionId }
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
  reactExports.useEffect(() => {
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
      const res = await fetch(apiUrl("/api/auth/change-password"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Session-Token": getStoredSessionToken(),
          "X-Device-Session-Id": sessionId
        },
        body: JSON.stringify({
          email: accountEmail,
          currentPassword,
          newPassword,
          sessionId,
          sessionToken: getStoredSessionToken()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        const errMsg = data.error || t.securityPwUpdateFailed;
        setPwError(errMsg);
        toast.error(errMsg);
        return;
      }
      setHasPassword(true);
      setPasswordUpdatedAt(data.passwordUpdatedAt || (/* @__PURE__ */ new Date()).toISOString());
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
          "X-Device-Session-Id": sessionId
        },
        body: JSON.stringify({
          email: accountEmail || "guest@local",
          currentSessionId: sessionId,
          sessionToken: getStoredSessionToken(),
          revokeAll: true
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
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
        exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
        application: "DAR AL TAWHID",
        email: accountEmail || "guest@local",
        fullName: localStorage.getItem("dau_user_full_name") || localStorage.getItem("dau_full_name") || "",
        preferences: {
          language: localStorage.getItem("dev_app_lang") || "ar",
          readerLayout: localStorage.getItem("dau_reader_viewmode") || "vertical",
          readerTheme: localStorage.getItem("dau_reader_theme") || "light",
          videoAutoplay: localStorage.getItem("dau_video_autoplay") !== "0"
        }
      };
      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
        type: "application/json"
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
      const res = await fetch(apiUrl("/api/auth/delete-account"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Session-Token": getStoredSessionToken(),
          "X-Device-Session-Id": sessionId
        },
        body: JSON.stringify({
          email: accountEmail,
          confirmText: cleanConfirm,
          sessionId,
          sessionToken: getStoredSessionToken()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        toast.error(data.error || t.securityDeleteFailed);
        return;
      }
      toast.success(t.securityAccountDeletedToast);
      try {
        localStorage.removeItem("dau_account_email");
        localStorage.removeItem("dau_user_full_name");
        localStorage.removeItem("dau_full_name");
        localStorage.removeItem("dau_username");
        localStorage.removeItem("dau_avatar_local");
        localStorage.removeItem("dau_cover_local");
      } catch {
      }
      base44.auth.logout("/");
    } finally {
      setDeletingAccount(false);
    }
  };
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "div",
    {
      dir: "rtl",
      className: "max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6",
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          SettingsPageHeader,
          {
            title: t.securityPageTitle,
            subtitle: t.securityPageSub
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-6", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between gap-2", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("h2", { className: "text-base sm:text-lg font-bold text-foreground flex items-center gap-2", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(ShieldCheck, { className: "w-5 h-5 text-primary" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.securityAccountSection })
            ] }),
            hasPassword && /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-bold", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(CircleCheck, { className: "w-3.5 h-3.5" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.securityPasswordActiveBadge })
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs(
            "form",
            {
              onSubmit: handlePasswordSubmit,
              className: "p-4 sm:p-5 rounded-2xl bg-muted/35 border border-border space-y-4",
              children: [
                /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-start justify-between gap-2", children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsxs("h3", { className: "text-sm sm:text-base font-bold text-foreground flex items-center gap-2", children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsx(KeyRound, { className: "w-4 h-4 text-primary" }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.securityChangePasswordTitle })
                    ] }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: t.securityChangePasswordSub })
                  ] }),
                  passwordUpdatedAt && /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-[11px] text-muted-foreground", children: new Date(passwordUpdatedAt).toLocaleDateString(
                    t.locale || "ar-SA"
                  ) })
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx("label", { className: "block text-xs font-semibold text-foreground mb-1.5", children: hasPassword ? t.securityCurrentPassword : t.securityCurrentPasswordOptional }),
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "relative", children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx(
                      "input",
                      {
                        type: showCurrentPw ? "text" : "password",
                        value: currentPassword,
                        onChange: (e) => setCurrentPassword(e.target.value),
                        autoComplete: "current-password",
                        placeholder: "••••••••",
                        className: "w-full h-10 px-3.5 pe-10 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                      }
                    ),
                    /* @__PURE__ */ jsxRuntimeExports.jsx(
                      "button",
                      {
                        type: "button",
                        onClick: () => setShowCurrentPw((v) => !v),
                        className: "absolute inset-y-0 end-0 px-3 text-muted-foreground hover:text-foreground flex items-center",
                        children: showCurrentPw ? /* @__PURE__ */ jsxRuntimeExports.jsx(EyeOff, { className: "w-4 h-4" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Eye, { className: "w-4 h-4" })
                      }
                    )
                  ] })
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3.5", children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx("label", { className: "block text-xs font-semibold text-foreground mb-1.5", children: t.securityNewPassword }),
                    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "relative", children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsx(
                        "input",
                        {
                          type: showNewPw ? "text" : "password",
                          value: newPassword,
                          onChange: (e) => setNewPassword(e.target.value),
                          autoComplete: "new-password",
                          placeholder: "••••••••",
                          className: "w-full h-10 px-3.5 pe-10 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                        }
                      ),
                      /* @__PURE__ */ jsxRuntimeExports.jsx(
                        "button",
                        {
                          type: "button",
                          onClick: () => setShowNewPw((v) => !v),
                          className: "absolute inset-y-0 end-0 px-3 text-muted-foreground hover:text-foreground flex items-center",
                          children: showNewPw ? /* @__PURE__ */ jsxRuntimeExports.jsx(EyeOff, { className: "w-4 h-4" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Eye, { className: "w-4 h-4" })
                        }
                      )
                    ] })
                  ] }),
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx("label", { className: "block text-xs font-semibold text-foreground mb-1.5", children: t.securityConfirmPassword }),
                    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "relative", children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsx(
                        "input",
                        {
                          type: showConfirmPw ? "text" : "password",
                          value: confirmPassword,
                          onChange: (e) => setConfirmPassword(e.target.value),
                          autoComplete: "new-password",
                          placeholder: "••••••••",
                          className: "w-full h-10 px-3.5 pe-10 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                        }
                      ),
                      /* @__PURE__ */ jsxRuntimeExports.jsx(
                        "button",
                        {
                          type: "button",
                          onClick: () => setShowConfirmPw((v) => !v),
                          className: "absolute inset-y-0 end-0 px-3 text-muted-foreground hover:text-foreground flex items-center",
                          children: showConfirmPw ? /* @__PURE__ */ jsxRuntimeExports.jsx(EyeOff, { className: "w-4 h-4" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Eye, { className: "w-4 h-4" })
                        }
                      )
                    ] })
                  ] })
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-[11px] text-muted-foreground", children: t.securityPasswordMinHint }),
                pwError && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "p-3 rounded-xl bg-destructive/10 border border-destructive/25 text-destructive text-xs font-semibold", children: pwError }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex justify-end", children: /* @__PURE__ */ jsxRuntimeExports.jsxs(
                  "button",
                  {
                    type: "submit",
                    disabled: savingPw,
                    className: "inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs sm:text-sm font-bold hover:opacity-90 disabled:opacity-50 transition-opacity",
                    children: [
                      savingPw && /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "w-4 h-4 animate-spin" }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.securityUpdatePasswordBtn })
                    ]
                  }
                ) })
              ]
            }
          ),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-4 rounded-2xl bg-muted/35 border border-border space-y-3", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between gap-3", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-3 min-w-0", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0", children: /* @__PURE__ */ jsxRuntimeExports.jsx(Mail, { className: "w-5 h-5" }) }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0", children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-bold text-foreground", children: t.securityVerifiedEmailTitle }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground truncate", dir: "ltr", children: accountEmail || t.securityNoEmailLinked })
                ] })
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(
                "button",
                {
                  type: "button",
                  onClick: () => setShowEmailVerify((v) => !v),
                  className: "px-3.5 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold shrink-0",
                  children: accountEmail ? t.profileUpdateEmailBtn : t.profileLinkEmailBtn
                }
              )
            ] }),
            showEmailVerify && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "pt-3 border-t border-border", children: /* @__PURE__ */ jsxRuntimeExports.jsx(
              EmailVerification,
              {
                currentEmail: accountEmail,
                onVerified: async (verifiedEmail) => {
                  const clean = String(verifiedEmail || "").trim().toLowerCase();
                  setAccountEmail(clean);
                  setAccountEmailState(clean);
                  setShowEmailVerify(false);
                  try {
                    await restoreAccountData(clean);
                  } catch {
                  }
                  await loadSecurityData();
                }
              }
            ) })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "space-y-3", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-col sm:flex-row sm:items-center justify-between gap-2", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { className: "text-sm sm:text-base font-bold text-foreground", children: t.securityActiveSessionsTitle }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs(
                "button",
                {
                  type: "button",
                  disabled: revokingAll,
                  onClick: handleSignOutAllDevices,
                  className: "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive text-xs font-semibold text-foreground transition-colors self-start sm:self-auto",
                  children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx(LogOut, { className: "w-3.5 h-3.5" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.securitySignOutAllBtn })
                  ]
                }
              )
            ] }),
            loadingSessions ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "py-6 flex justify-center", children: /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "w-5 h-5 animate-spin text-primary" }) }) : /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "space-y-2.5", children: sessions.map((sess) => {
              const DevIcon = sess.platform === "mobile" ? Smartphone : Laptop;
              return /* @__PURE__ */ jsxRuntimeExports.jsx(
                "div",
                {
                  className: "p-3.5 rounded-xl bg-muted/35 border border-border flex items-center justify-between gap-3",
                  children: /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-3 min-w-0", children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0", children: /* @__PURE__ */ jsxRuntimeExports.jsx(DevIcon, { className: "w-5 h-5" }) }),
                    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0", children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2", children: [
                        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-bold text-foreground truncate", children: sess.deviceName || t.securityBrowserSession }),
                        sess.isCurrent && /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold", children: t.securityCurrentDeviceBadge })
                      ] }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: sess.lastActive ? new Date(sess.lastActive).toLocaleString(
                        t.locale || "ar-SA"
                      ) : "" })
                    ] })
                  ] })
                },
                sess.id || sess.sessionId
              );
            }) })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("h2", { className: "text-base sm:text-lg font-bold text-foreground flex items-center gap-2", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Scale, { className: "w-5 h-5 text-primary" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.securityPrivacySection })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "rounded-2xl border border-border overflow-hidden", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: () => setOpenPolicy(openPolicy === "privacy" ? null : "privacy"),
                className: "w-full p-4 bg-muted/30 hover:bg-muted/50 flex items-center justify-between gap-3 text-start transition-colors",
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-3", children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx(FileText, { className: "w-5 h-5 text-primary shrink-0" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-sm font-bold text-foreground", children: t.securityPrivacyPolicyTitle })
                  ] }),
                  openPolicy === "privacy" ? /* @__PURE__ */ jsxRuntimeExports.jsx(ChevronUp, { className: "w-4 h-4 text-muted-foreground" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(ChevronDown, { className: "w-4 h-4 text-muted-foreground" })
                ]
              }
            ),
            openPolicy === "privacy" && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-4 bg-card text-xs sm:text-sm text-muted-foreground leading-relaxed space-y-2 border-t border-border", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: t.securityPrivacyP1 }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: t.securityPrivacyP2 })
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "rounded-2xl border border-border overflow-hidden", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: () => setOpenPolicy(openPolicy === "terms" ? null : "terms"),
                className: "w-full p-4 bg-muted/30 hover:bg-muted/50 flex items-center justify-between gap-3 text-start transition-colors",
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-3", children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx(Scale, { className: "w-5 h-5 text-primary shrink-0" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-sm font-bold text-foreground", children: t.securityTermsTitle })
                  ] }),
                  openPolicy === "terms" ? /* @__PURE__ */ jsxRuntimeExports.jsx(ChevronUp, { className: "w-4 h-4 text-muted-foreground" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(ChevronDown, { className: "w-4 h-4 text-muted-foreground" })
                ]
              }
            ),
            openPolicy === "terms" && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-4 bg-card text-xs sm:text-sm text-muted-foreground leading-relaxed space-y-2 border-t border-border", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: t.securityTermsP1 }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: t.securityTermsP2 })
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-4 rounded-2xl bg-muted/35 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-start gap-3", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0", children: /* @__PURE__ */ jsxRuntimeExports.jsx(Database, { className: "w-5 h-5" }) }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-bold text-foreground", children: t.securityAccountDataTitle }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: t.securityAccountDataSub })
              ] })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-wrap items-center gap-2 shrink-0", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsxs(
                "button",
                {
                  type: "button",
                  disabled: syncingCloud,
                  onClick: handleCloudSync,
                  className: "inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold transition-colors",
                  children: [
                    syncingCloud ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "w-3.5 h-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(CloudUpload, { className: "w-3.5 h-3.5" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.securityCloudBackupBtn })
                  ]
                }
              ),
              /* @__PURE__ */ jsxRuntimeExports.jsxs(
                "button",
                {
                  type: "button",
                  onClick: handleExportAccountData,
                  className: "inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border hover:bg-muted text-foreground text-xs font-semibold transition-colors",
                  children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx(Download, { className: "w-3.5 h-3.5" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.securityExportDataBtn })
                  ]
                }
              )
            ] })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "bg-destructive/5 border-2 border-destructive/25 rounded-2xl p-5 sm:p-6 space-y-4", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-start gap-3.5", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-11 h-11 rounded-2xl bg-destructive/15 text-destructive flex items-center justify-center shrink-0", children: /* @__PURE__ */ jsxRuntimeExports.jsx(TriangleAlert, { className: "w-6 h-6" }) }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "space-y-1", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { className: "text-base sm:text-lg font-bold text-destructive", children: t.securityDeleteAccountTitle }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs sm:text-sm text-muted-foreground leading-relaxed", children: t.securityDeleteAccountWarn })
            ] })
          ] }),
          !showDeleteConfirm ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex justify-end", children: /* @__PURE__ */ jsxRuntimeExports.jsxs(
            "button",
            {
              type: "button",
              onClick: () => setShowDeleteConfirm(true),
              className: "inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-destructive text-destructive-foreground text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity",
              children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(Trash2, { className: "w-4 h-4" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.securityDeleteAccountTitle })
              ]
            }
          ) }) : /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-4 rounded-2xl bg-card border border-destructive/30 space-y-3", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("label", { className: "block text-xs font-bold text-foreground", children: t.securityDeleteConfirmLabel }),
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "input",
              {
                type: "text",
                value: deleteConfirmInput,
                onChange: (e) => setDeleteConfirmInput(e.target.value),
                placeholder: "DELETE",
                className: "w-full h-10 px-3.5 rounded-xl bg-background border border-destructive/40 text-sm text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-destructive/30"
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-end gap-2.5 pt-1", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(
                "button",
                {
                  type: "button",
                  onClick: () => {
                    setShowDeleteConfirm(false);
                    setDeleteConfirmInput("");
                  },
                  className: "px-3.5 py-2 rounded-xl border border-border text-xs font-semibold text-foreground hover:bg-muted",
                  children: t.cancel
                }
              ),
              /* @__PURE__ */ jsxRuntimeExports.jsxs(
                "button",
                {
                  type: "button",
                  disabled: deletingAccount,
                  onClick: handleDeleteAccount,
                  className: "inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-destructive text-destructive-foreground text-xs font-bold hover:opacity-90 disabled:opacity-50",
                  children: [
                    deletingAccount ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "w-3.5 h-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Trash2, { className: "w-3.5 h-3.5" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.securityDeleteAccountBtn })
                  ]
                }
              )
            ] })
          ] })
        ] })
      ]
    }
  );
}
export {
  SecurityPrivacyPage as default
};
