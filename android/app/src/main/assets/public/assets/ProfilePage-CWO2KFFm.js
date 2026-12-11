import { j as jsxRuntimeExports } from "./vendor-motion-Twd3POF1.js";
import { a as reactExports, aM as ImagePlus, J as RotateCcw, ak as LoaderCircle, l as Check, X, U as User, aN as Camera, aO as CloudUpload, aP as LogIn, n as Mail, aJ as CircleCheck, aF as CircleAlert, a3 as Calendar, t as Pencil, aL as KeyRound, aK as LogOut } from "./vendor-icons-DzZG1Lhe.js";
import { b as useT, u as useNavigate, A as useAuth, D as DEFAULT_PROFILE_COVER, d as base44, e as getAccountEmail, F as getAvatarUrl, G as getCoverUrl, j as toast, H as setAvatarUrl, J as pushAccountData, K as setCoverUrl, M as resetCoverUrl } from "./index-CeqlJ7fh.js";
import { S as SettingsPageHeader } from "./SettingsPageHeader-CxzIyEO0.js";
import "./vendor-firebase-eDa9uAq2.js";
function ProfilePage() {
  const t = useT();
  const navigate = useNavigate();
  const { user: authUser, logout } = useAuth();
  const coverInputRef = reactExports.useRef(null);
  const avatarInputRef = reactExports.useRef(null);
  const [accountEmail, setAccountEmailState] = reactExports.useState("");
  const [fullName, setFullName] = reactExports.useState("");
  const [createdAt, setCreatedAt] = reactExports.useState("");
  const [isEditingProfile, setIsEditingProfile] = reactExports.useState(false);
  const [nameInput, setNameInput] = reactExports.useState("");
  const [savingProfile, setSavingProfile] = reactExports.useState(false);
  const [avatarUrl, setAvatarUrlState] = reactExports.useState("");
  const [pendingAvatarPreview, setPendingAvatarPreview] = reactExports.useState(null);
  const [savingAvatar, setSavingAvatar] = reactExports.useState(false);
  const [coverUrl, setCoverUrlState] = reactExports.useState(DEFAULT_PROFILE_COVER);
  const [pendingCoverPreview, setPendingCoverPreview] = reactExports.useState(null);
  const [savingCover, setSavingCover] = reactExports.useState(false);
  const [syncingAccount, setSyncingAccount] = reactExports.useState(false);
  const [confirmSignOutOpen, setConfirmSignOutOpen] = reactExports.useState(false);
  const loadProfileAndActivity = async () => {
    try {
      const u = authUser || await base44.auth.me().catch(() => null);
      const em = getAccountEmail(u);
      setAccountEmailState(em);
      const savedName = (() => {
        try {
          return u?.full_name || localStorage.getItem("dau_user_full_name") || localStorage.getItem("dau_full_name") || "";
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
            storedCreated = (/* @__PURE__ */ new Date()).toISOString();
            localStorage.setItem("dau_account_created_date", storedCreated);
          }
          return storedCreated;
        } catch {
          return (/* @__PURE__ */ new Date()).toISOString();
        }
      })();
      setCreatedAt(createdDateRaw);
      setAvatarUrlState(getAvatarUrl(em) || u?.avatar_url || "");
      setCoverUrlState(getCoverUrl(em));
    } catch {
    }
  };
  reactExports.useEffect(() => {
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
  const readFileAsDataUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("File read failed"));
    reader.readAsDataURL(file);
  });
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
        const res = await base44.integrations.Core.UploadFile({
          file: pendingAvatarPreview.file
        });
        if (res?.file_url) finalUrl = res.file_url;
      } catch {
      }
      setAvatarUrl(accountEmail, finalUrl);
      setAvatarUrlState(finalUrl);
      setPendingAvatarPreview(null);
      try {
        await base44.auth.updateMe({ avatar_url: finalUrl });
      } catch {
      }
      if (accountEmail) {
        pushAccountData(accountEmail).catch(() => {
        });
      }
      toast.success(t.photoSavedSuccess || "تم حفظ الصورة بنجاح ✓");
    } finally {
      setSavingAvatar(false);
    }
  };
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
        const res = await base44.integrations.Core.UploadFile({
          file: pendingCoverPreview.file
        });
        if (res?.file_url) finalUrl = res.file_url;
      } catch {
      }
      setCoverUrl(accountEmail, finalUrl);
      setCoverUrlState(finalUrl);
      setPendingCoverPreview(null);
      try {
        await base44.auth.updateMe({ cover_url: finalUrl });
      } catch {
      }
      if (accountEmail) {
        pushAccountData(accountEmail).catch(() => {
        });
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
      await base44.auth.updateMe({ cover_url: defUrl });
    } catch {
    }
    toast.success(t.profileResetCover || "تمت استعادة الغلاف الافتراضي");
  };
  const handleSaveProfileInfo = async (e) => {
    if (e) e.preventDefault();
    const trimmedName = nameInput.trim();
    if (!trimmedName) {
      toast.error(t.enterNameRequired || "يرجى إدخال الاسم");
      return;
    }
    setSavingProfile(true);
    try {
      await base44.auth.updateMe({
        full_name: trimmedName
      });
      try {
        localStorage.setItem("dau_user_full_name", trimmedName);
        localStorage.setItem("dau_full_name", trimmedName);
      } catch {
      }
      setFullName(trimmedName);
      setIsEditingProfile(false);
      if (accountEmail) {
        pushAccountData(accountEmail).catch(() => {
        });
      }
      toast.success(t.nameUpdated || "تم حفظ البيانات بنجاح");
    } finally {
      setSavingProfile(false);
    }
  };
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
        day: "numeric"
      });
    } catch {
      return "—";
    }
  })();
  const displayedAvatar = pendingAvatarPreview?.previewUrl || avatarUrl || "";
  const displayedCover = pendingCoverPreview?.previewUrl || coverUrl || DEFAULT_PROFILE_COVER;
  const isCustomCover = coverUrl && coverUrl !== DEFAULT_PROFILE_COVER;
  const isSignedIn = Boolean(accountEmail);
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "div",
    {
      dir: "rtl",
      className: "max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6",
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          SettingsPageHeader,
          {
            title: t.profilePageTitle || "الملف الشخصي",
            subtitle: t.profilePageSub || "إدارة حسابك ونشاطك"
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "bg-card border border-border rounded-3xl overflow-hidden shadow-xs", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "relative w-full h-44 sm:h-56 overflow-hidden bg-primary/20", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "img",
              {
                src: displayedCover,
                alt: "Profile Cover",
                className: "w-full h-full object-cover object-center select-none"
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "absolute inset-0 bg-gradient-to-t from-black/55 via-black/15 to-transparent" }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsxs(
                  "button",
                  {
                    type: "button",
                    onClick: () => coverInputRef.current?.click(),
                    className: "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/55 hover:bg-black/75 text-white text-xs font-semibold backdrop-blur-md border border-white/20 transition-all shadow-sm cursor-pointer",
                    children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsx(ImagePlus, { className: "w-3.5 h-3.5" }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.profileChangeCover || "تغيير الغلاف" })
                    ]
                  }
                ),
                isCustomCover && !pendingCoverPreview && /* @__PURE__ */ jsxRuntimeExports.jsx(
                  "button",
                  {
                    type: "button",
                    onClick: handleResetCover,
                    title: t.profileResetCover || "استعادة الغلاف الافتراضي",
                    className: "inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-black/55 hover:bg-black/75 text-white/90 text-xs font-medium backdrop-blur-md border border-white/20 transition-all cursor-pointer",
                    children: /* @__PURE__ */ jsxRuntimeExports.jsx(RotateCcw, { className: "w-3.5 h-3.5" })
                  }
                )
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(
                "input",
                {
                  ref: coverInputRef,
                  type: "file",
                  accept: "image/*",
                  className: "hidden",
                  onChange: handleSelectCoverFile
                }
              )
            ] }),
            pendingCoverPreview && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "absolute bottom-3 left-3 right-3 bg-black/80 backdrop-blur-md border border-white/20 rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3 text-white z-20", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-xs font-semibold truncate", children: t.profilePreviewCover || "معاينة الغلاف الجديد" }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2 shrink-0", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsxs(
                  "button",
                  {
                    type: "button",
                    disabled: savingCover,
                    onClick: handleConfirmSaveCover,
                    className: "inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 cursor-pointer",
                    children: [
                      savingCover ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "w-3.5 h-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Check, { className: "w-3.5 h-3.5" }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.profileSaveCover || "حفظ الغلاف" })
                    ]
                  }
                ),
                /* @__PURE__ */ jsxRuntimeExports.jsxs(
                  "button",
                  {
                    type: "button",
                    onClick: () => setPendingCoverPreview(null),
                    className: "inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs cursor-pointer",
                    children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsx(X, { className: "w-3.5 h-3.5" }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.cancel || "إلغاء" })
                    ]
                  }
                )
              ] })
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "px-5 sm:px-7 pb-5", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex flex-wrap items-end justify-between gap-3 -mt-10 sm:-mt-12 relative z-10", children: /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-end gap-3.5", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "relative shrink-0", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-20 h-20 sm:w-24 sm:h-24 rounded-2xl border-4 border-card bg-muted overflow-hidden shadow-md flex items-center justify-center", children: displayedAvatar ? /* @__PURE__ */ jsxRuntimeExports.jsx(
                  "img",
                  {
                    src: displayedAvatar,
                    alt: fullName || t.userDefaultName || "Profile",
                    className: "w-full h-full object-cover"
                  }
                ) : /* @__PURE__ */ jsxRuntimeExports.jsx(User, { className: "w-9 h-9 text-muted-foreground/60" }) }),
                /* @__PURE__ */ jsxRuntimeExports.jsx(
                  "button",
                  {
                    type: "button",
                    onClick: () => avatarInputRef.current?.click(),
                    title: t.changePhoto || "تغيير الصورة",
                    "aria-label": t.changePhoto || "تغيير الصورة",
                    className: "absolute -bottom-1.5 -left-1.5 w-8 h-8 rounded-xl bg-primary text-primary-foreground border-2 border-card shadow-md flex items-center justify-center hover:opacity-95 active:scale-95 transition-all cursor-pointer",
                    children: /* @__PURE__ */ jsxRuntimeExports.jsx(Camera, { className: "w-4 h-4" })
                  }
                ),
                /* @__PURE__ */ jsxRuntimeExports.jsx(
                  "input",
                  {
                    ref: avatarInputRef,
                    type: "file",
                    accept: "image/*",
                    className: "hidden",
                    onChange: handleSelectAvatarFile
                  }
                )
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs(
                "button",
                {
                  type: "button",
                  onClick: () => avatarInputRef.current?.click(),
                  className: "mb-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-muted/70 hover:bg-muted border border-border text-xs font-bold text-foreground transition-colors cursor-pointer",
                  children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx(Camera, { className: "w-3.5 h-3.5 text-primary" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.changePhoto || "تغيير الصورة" })
                  ]
                }
              )
            ] }) }),
            pendingAvatarPreview && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-4 p-3 rounded-2xl bg-primary/10 border border-primary/25 flex items-center justify-between gap-3", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-xs font-bold text-foreground truncate", children: t.profilePreviewAvatar || "معاينة الصورة الشخصية" }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2 shrink-0", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsxs(
                  "button",
                  {
                    type: "button",
                    disabled: savingAvatar,
                    onClick: handleConfirmSaveAvatar,
                    className: "inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 cursor-pointer",
                    children: [
                      savingAvatar ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "w-3.5 h-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Check, { className: "w-3.5 h-3.5" }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.profileSaveAvatar || "حفظ الصورة" })
                    ]
                  }
                ),
                /* @__PURE__ */ jsxRuntimeExports.jsxs(
                  "button",
                  {
                    type: "button",
                    onClick: () => setPendingAvatarPreview(null),
                    className: "inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-border bg-card text-foreground text-xs font-semibold hover:bg-muted cursor-pointer",
                    children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsx(X, { className: "w-3.5 h-3.5" }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.cancel || "إلغاء" })
                    ]
                  }
                )
              ] })
            ] }),
            isEditingProfile && /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "form",
              {
                onSubmit: handleSaveProfileInfo,
                className: "mt-4 p-4 rounded-2xl bg-muted/40 border border-border space-y-3.5",
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-1 gap-3.5", children: /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx("label", { className: "block text-xs font-semibold text-muted-foreground mb-1", children: t.profileFullNameLabel || "الاسم الكامل" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx(
                      "input",
                      {
                        type: "text",
                        value: nameInput,
                        onChange: (e) => setNameInput(e.target.value),
                        placeholder: t.enterYourName || "أدخل اسمك...",
                        className: "w-full h-10 px-3.5 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                      }
                    )
                  ] }) }),
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-end gap-2 pt-1", children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx(
                      "button",
                      {
                        type: "button",
                        onClick: () => setIsEditingProfile(false),
                        className: "px-3.5 py-1.5 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer",
                        children: t.cancel || "إلغاء"
                      }
                    ),
                    /* @__PURE__ */ jsxRuntimeExports.jsxs(
                      "button",
                      {
                        type: "submit",
                        disabled: savingProfile,
                        className: "inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 cursor-pointer",
                        children: [
                          savingProfile ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "w-3.5 h-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Check, { className: "w-3.5 h-3.5" }),
                          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.save || "حفظ" })
                        ]
                      }
                    )
                  ] })
                ]
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex items-center justify-between gap-2", children: /* @__PURE__ */ jsxRuntimeExports.jsxs("h3", { className: "text-base sm:text-lg font-bold text-foreground flex items-center gap-2", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(User, { className: "w-5 h-5 text-primary" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.profileAccountInfo || "معلومات الحساب" })
          ] }) }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3.5", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-3.5 rounded-xl bg-muted/40 border border-border/70 flex items-start gap-3", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(User, { className: "w-4 h-4 text-primary mt-0.5 shrink-0" }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground", children: t.profileFullNameLabel || "الاسم الكامل" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-semibold text-foreground truncate mt-0.5", children: fullName || t.userDefaultName || "مستخدم دار التوحيد" })
              ] })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex items-stretch", children: isSignedIn ? /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                disabled: syncingAccount,
                onClick: handleSyncAccountNow,
                className: "w-full p-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white active:scale-[0.99] shadow-sm transition-all flex items-center justify-center gap-2.5 font-bold text-sm cursor-pointer disabled:opacity-65",
                children: [
                  syncingAccount ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "w-4 h-4 animate-spin shrink-0" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(CloudUpload, { className: "w-4 h-4 shrink-0" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.syncNowBtn || "نسخ بياناتي الآن" })
                ]
              }
            ) : /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: () => navigate("/login"),
                className: "w-full p-3.5 rounded-xl bg-primary text-primary-foreground hover:opacity-95 active:scale-[0.99] shadow-sm transition-all flex items-center justify-center gap-2.5 font-bold text-sm cursor-pointer",
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(LogIn, { className: "w-4 h-4 shrink-0" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.loginTitle || "تسجيل الدخول" })
                ]
              }
            ) }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-3.5 rounded-xl bg-muted/40 border border-border/70 flex items-start justify-between gap-3", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-start gap-3 min-w-0", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(Mail, { className: "w-4 h-4 text-primary mt-0.5 shrink-0" }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0", children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground", children: t.profileEmailLabel || "البريد الإلكتروني" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx(
                    "p",
                    {
                      className: "text-sm font-semibold text-foreground truncate mt-0.5",
                      dir: "ltr",
                      children: accountEmail || t.noEmailLinkedYet || "لم يتم ربط بريد بعد"
                    }
                  )
                ] })
              ] }),
              accountEmail ? /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[11px] font-bold shrink-0", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(CircleCheck, { className: "w-3.5 h-3.5" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.profileVerifiedBadge || "موثق" })
              ] }) : /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 text-[11px] font-bold shrink-0", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(CircleAlert, { className: "w-3.5 h-3.5" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.profileUnverifiedBadge || "غير مرتبط" })
              ] })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "p-3.5 rounded-xl bg-muted/40 border border-border/70 flex items-start gap-3", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Calendar, { className: "w-4 h-4 text-primary mt-0.5 shrink-0" }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-xs text-muted-foreground", children: t.profileCreatedAtLabel || "تاريخ إنشاء الحساب" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-semibold text-foreground truncate mt-0.5", children: formattedCreationDate })
              ] })
            ] })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { className: "text-base sm:text-lg font-bold text-foreground", children: t.profileAccountManagementTitle || "إدارة الحساب" }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-3 gap-3", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: () => {
                  setNameInput(fullName);
                  setIsEditingProfile(true);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                },
                className: "flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-muted/60 hover:bg-muted text-foreground text-sm font-semibold border border-border transition-colors cursor-pointer",
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(Pencil, { className: "w-4 h-4 text-primary" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.profileEditProfileBtn || "تعديل الملف الشخصي" })
                ]
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: () => navigate("/settings/security"),
                className: "flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-muted/60 hover:bg-muted text-foreground text-sm font-semibold border border-border transition-colors cursor-pointer",
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(KeyRound, { className: "w-4 h-4 text-primary" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.profileChangePasswordBtn || "تغيير كلمة المرور" })
                ]
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "button",
              {
                type: "button",
                onClick: () => setConfirmSignOutOpen(true),
                className: "flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-destructive/10 hover:bg-destructive/20 text-destructive text-sm font-bold border border-destructive/25 transition-colors cursor-pointer",
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(LogOut, { className: "w-4 h-4" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: t.profileSignOutBtn || "تسجيل الخروج" })
                ]
              }
            )
          ] })
        ] }),
        confirmSignOutOpen && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4", children: /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "max-w-sm w-full bg-card border border-border rounded-2xl p-6 shadow-xl space-y-4", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "w-12 h-12 rounded-2xl bg-destructive/10 text-destructive flex items-center justify-center", children: /* @__PURE__ */ jsxRuntimeExports.jsx(LogOut, { className: "w-6 h-6" }) }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("h4", { className: "text-lg font-bold text-foreground", children: t.profileSignOutConfirmTitle || "تأكيد تسجيل الخروج" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm text-muted-foreground mt-1", children: t.profileSignOutConfirmSub || "هل أنت متأكد من رغبتك في تسجيل الخروج من حسابك؟" })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-end gap-2.5 pt-2", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                onClick: () => setConfirmSignOutOpen(false),
                className: "px-4 py-2 rounded-xl border border-border text-sm font-semibold text-foreground hover:bg-muted cursor-pointer",
                children: t.cancel || "إلغاء"
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              "button",
              {
                type: "button",
                onClick: handleConfirmSignOut,
                className: "px-4 py-2 rounded-xl bg-destructive text-destructive-foreground text-sm font-bold hover:opacity-90 cursor-pointer",
                children: t.profileSignOutBtn || "تسجيل الخروج"
              }
            )
          ] })
        ] }) })
      ]
    }
  );
}
export {
  ProfilePage as default
};
