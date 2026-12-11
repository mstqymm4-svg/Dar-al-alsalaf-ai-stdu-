import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Video,
  ArrowRight,
  ShieldCheck,
  Copy,
  Check,
  Calendar,
  KeyRound,
  Link2,
  Globe,
  Loader2,
} from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { useMeetI18n } from "../i18n/meetTranslations";
import { meetApi, saveMeetRoomSession } from "../services/meetApi";

function formatCode(code) {
  const digits = String(code || "").replace(/\D/g, "");
  if (digits.length === 9) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
  }
  return code || "";
}

export default function CreateMeetingPage({ defaultType = "instant" }) {
  const navigate = useNavigate();
  const { user, isAuthenticated, isLoadingAuth } = useAuth();
  const { lang, setLang, mt, fontFamily, languages } = useMeetI18n();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [meetingType, setMeetingType] = useState(defaultType);
  useEffect(() => {
    setMeetingType(defaultType);
    setCreatedResult(null);
    setErrorMsg("");
  }, [defaultType]);

  const [scheduledStartAt, setScheduledStartAt] = useState(() => {
    const dt = new Date(Date.now() + 60 * 60 * 1000);
    const pad = (n) => String(n).padStart(2, "0");
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
      dt.getHours()
    )}:${pad(dt.getMinutes())}`;
  });

  const [settings, setSettings] = useState({
    waitingRoomEnabled: false,
    allowParticipantUnmute: true,
    allowParticipantCamera: true,
    allowParticipantScreenShare: false,
    allowPublicChat: true,
    allowPrivateChat: true,
    allowFileShare: true,
    allowWhiteboardEdit: false,
  });

  const [submitting, setSubmitting] = useState(false);
  const [entering, setEntering] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [createdResult, setCreatedResult] = useState(null);
  const [copiedField, setCopiedField] = useState("");

  const toggleSetting = (key) => {
    setSettings((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setSubmitting(true);
    try {
      const hostName = user?.full_name || user?.name || user?.email?.split("@")[0] || "Host";
      const payload = {
        title: title.trim() || mt.brandTitle,
        description: description.trim(),
        hostName,
        type: meetingType,
        scheduledStartAt:
          meetingType === "scheduled" && scheduledStartAt
            ? new Date(scheduledStartAt).toISOString()
            : null,
        settings,
      };
      const res = await meetApi.createMeeting(payload);
      setCreatedResult(res);
    } catch (err) {
      setErrorMsg(err?.message || "Failed to create meeting.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnterRoom = async () => {
    if (!createdResult?.meeting?.meetingCode) return;
    setEntering(true);
    setErrorMsg("");
    try {
      const displayName = user?.full_name || user?.name || user?.email?.split("@")[0] || "Host";
      const res = await meetApi.joinMeeting(createdResult.meeting.meetingCode, { displayName });
      if (res?.status === "joined") {
        saveMeetRoomSession(createdResult.meeting.meetingCode, {
          ...res,
          initialPasscode: createdResult.passcode,
        });
        navigate(`/meet/meeting/${encodeURIComponent(createdResult.meeting.meetingCode)}`);
      }
    } catch (err) {
      setErrorMsg(err?.message || "Failed to enter meeting.");
    } finally {
      setEntering(false);
    }
  };

  const inviteUrl = createdResult?.meeting?.meetingCode
    ? `${window.location.origin}/meet/join?code=${encodeURIComponent(
        createdResult.meeting.meetingCode
      )}`
    : "";

  const copyText = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(key);
      setTimeout(() => setCopiedField(""), 2000);
    } catch {}
  };

  const handleCopyFullInvite = () => {
    if (!createdResult) return;
    const block = [
      `${createdResult.meeting.title}`,
      `${mt.meetingIdLabel}: ${formatCode(createdResult.meeting.meetingCode)}`,
      `${mt.passcodeLabel}: ${createdResult.passcode}`,
      `${mt.inviteLinkLabel}: ${inviteUrl}`,
    ].join("\n");
    copyText(block, "all");
  };

  const permissionToggles = [
    { key: "waitingRoomEnabled", label: mt.enableWaitingRoom },
    { key: "allowParticipantUnmute", label: mt.allowUnmute },
    { key: "allowParticipantCamera", label: mt.allowCamera },
    { key: "allowParticipantScreenShare", label: mt.allowScreenShare },
    { key: "allowPublicChat", label: mt.allowPublicChat },
    { key: "allowPrivateChat", label: mt.allowPrivateChat },
    { key: "allowFileShare", label: mt.allowFileShare },
    { key: "allowWhiteboardEdit", label: mt.allowWhiteboard },
  ];

  return (
    <div
      dir="rtl"
      style={{ fontFamily }}
      className="min-h-screen bg-[#F8FAFC] dark:bg-[#090F1A] text-[#0F172A] dark:text-slate-100 pb-28"
    >
      {/* Top Bar */}
      <header className="bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
          <Link
            to="/meet"
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#155E75] dark:text-[#A5F3FC] hover:underline whitespace-nowrap"
          >
            <ArrowRight className="w-4 h-4" />
            <span>{mt.backToMeet}</span>
          </Link>

          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5">
            <Globe className="w-4 h-4 text-[#0891B2]" />
            <select
              aria-label={mt.interfaceLanguage}
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              style={{ minHeight: "auto" }}
              className="bg-transparent text-xs font-semibold focus:outline-none cursor-pointer"
            >
              {languages.map((l) => (
                <option key={l.code} value={l.code} className="text-slate-900 bg-white">
                  {l.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-6 space-y-5">
        {!isLoadingAuth && !isAuthenticated ? (
          <div className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-8 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-xl bg-[#155E75]/10 dark:bg-[#155E75]/30 text-[#155E75] dark:text-[#A5F3FC] flex items-center justify-center">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold">{mt.signInRequiredTitle}</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              {mt.signInRequiredDesc}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <Link
                to="/login"
                className="px-5 py-2.5 rounded-lg bg-[#155E75] hover:bg-[#0E7490] text-white text-sm font-semibold transition-colors"
              >
                {mt.signInNow}
              </Link>
              <Link
                to="/meet/join"
                className="px-5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {mt.joinAsGuest}
              </Link>
            </div>
          </div>
        ) : createdResult ? (
          <div className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-6 space-y-6">
            <div className="flex items-center gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="w-11 h-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Check className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg font-bold">{mt.meetingReady}</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {createdResult.meeting.title} · {mt.roleHost}
                  {createdResult.meeting.scheduledStartAt
                    ? ` · ${new Date(createdResult.meeting.scheduledStartAt).toLocaleString()}`
                    : ""}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-4 space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {mt.meetingIdLabel}
                </span>
                <div className="flex items-center justify-between gap-2">
                  <span
                    dir="ltr"
                    className="text-lg font-mono tabular-nums font-bold text-[#155E75] dark:text-[#A5F3FC]"
                  >
                    {formatCode(createdResult.meeting.meetingCode)}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(createdResult.meeting.meetingCode, "code")}
                    aria-label={mt.copyLink}
                    className="p-2 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
                  >
                    {copiedField === "code" ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-4 space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-[#0891B2]" />
                  {mt.passcodeLabel}
                </span>
                <div className="flex items-center justify-between gap-2">
                  <span dir="ltr" className="text-lg font-mono tabular-nums font-bold tracking-widest">
                    {createdResult.passcode}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(createdResult.passcode, "pass")}
                    aria-label={mt.copyLink}
                    className="p-2 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
                  >
                    {copiedField === "pass" ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-[#0891B2]" />
                {mt.inviteLinkLabel}
              </label>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  dir="ltr"
                  value={inviteUrl}
                  className="flex-1 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2.5"
                />
                <button
                  type="button"
                  onClick={() => copyText(inviteUrl, "link")}
                  className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 whitespace-nowrap"
                >
                  {copiedField === "link" ? mt.copied : mt.copyLink}
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {mt.passcodeOneTimeNotice}
              </p>
            </div>

            {errorMsg && (
              <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-3 text-xs text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={entering}
                onClick={handleEnterRoom}
                className="flex-1 min-w-[200px] px-5 py-3 rounded-xl bg-[#155E75] hover:bg-[#0E7490] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {entering ? <Loader2 className="w-4 h-4 animate-spin" /> : <Video className="w-4 h-4" />}
                <span>{mt.enterRoomNow}</span>
              </button>
              <button
                type="button"
                onClick={handleCopyFullInvite}
                className="px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap"
              >
                {copiedField === "all" ? (
                  <Check className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>{copiedField === "all" ? mt.copied : mt.copyDetails}</span>
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-6 space-y-6"
          >
            <div className="flex items-center gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div className="w-10 h-10 rounded-lg bg-[#155E75] text-white flex items-center justify-center shrink-0">
                {defaultType === "scheduled" ? (
                  <Calendar className="w-5 h-5" />
                ) : (
                  <Video className="w-5 h-5" />
                )}
              </div>
              <div>
                <h1 className="text-lg font-bold">
                  {defaultType === "scheduled" ? mt.scheduleTitle : mt.createTitle}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {mt.roleHost} · {user?.full_name || user?.name || user?.email}
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {mt.meetingTitleLabel}
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={mt.meetingTitlePlaceholder}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {mt.meetingDescLabel}
                </label>
                <textarea
                  rows={2}
                  maxLength={1200}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={mt.meetingDescPlaceholder}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {mt.meetingTypeLabel}
                </label>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
                  {[
                    { id: "instant", label: mt.typeInstant },
                    { id: "scheduled", label: mt.typeScheduled },
                    { id: "reusable", label: mt.typeReusable },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMeetingType(opt.id)}
                      className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        meetingType === opt.id
                          ? "bg-[#155E75] text-white shadow-sm"
                          : "text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {meetingType === "scheduled" && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    {mt.scheduledDateLabel}
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={scheduledStartAt}
                    onChange={(e) => setScheduledStartAt(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                  />
                </div>
              )}
            </div>

            <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#0891B2]" />
                <span>{mt.securityOptions}</span>
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 divide-y sm:divide-y-0 divide-slate-100 dark:divide-slate-800">
                {permissionToggles.map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-3 py-2.5 border-b border-slate-100 dark:border-slate-800/80 cursor-pointer"
                  >
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      {item.label}
                    </span>
                    <input
                      type="checkbox"
                      checked={settings[item.key]}
                      onChange={() => toggleSetting(item.key)}
                      className="w-4 h-4 accent-[#155E75] rounded cursor-pointer shrink-0"
                    />
                  </label>
                ))}
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-3 text-xs text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-[#155E75] hover:bg-[#0E7490] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Video className="w-4 h-4" />
              )}
              <span>
                {meetingType === "scheduled" ? mt.createScheduled : mt.createAndStart}
              </span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
