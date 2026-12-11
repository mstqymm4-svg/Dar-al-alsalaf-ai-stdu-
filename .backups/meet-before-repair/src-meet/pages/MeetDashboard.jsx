import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Video,
  LogIn,
  CalendarPlus,
  ListChecks,
  Globe,
  ShieldCheck,
  Clock,
  Users,
  Radio,
  Copy,
  Check,
  ArrowLeft,
  Info,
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

function formatDateTime(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function MeetDashboard() {
  const navigate = useNavigate();
  const { user, isAuthenticated } = useAuth();
  const { lang, setLang, mt, fontFamily, languages } = useMeetI18n();

  const [health, setHealth] = useState(null);
  const [meetings, setMeetings] = useState([]);
  const [loadingMeetings, setLoadingMeetings] = useState(false);
  const [copiedId, setCopiedId] = useState("");
  const [enteringCode, setEnteringCode] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    let active = true;
    meetApi
      .getHealth()
      .then((data) => {
        if (active) setHealth(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setMeetings([]);
      return;
    }
    let active = true;
    setLoadingMeetings(true);
    meetApi
      .listMyMeetings()
      .then((res) => {
        if (active && Array.isArray(res.meetings)) {
          setMeetings(res.meetings);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingMeetings(false);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const upcomingOrLive = meetings.filter(
    (m) => m.status === "live" || m.status === "scheduled" || m.type === "reusable"
  );
  const pastMeetings = meetings.filter((m) => m.status === "ended" && m.type !== "reusable");

  const handleCopyLink = async (meetingCode) => {
    const url = `${window.location.origin}/meet/join?code=${encodeURIComponent(meetingCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(meetingCode);
      setTimeout(() => setCopiedId(""), 2000);
    } catch {}
  };

  const handleStartAsHost = async (meeting) => {
    setErrorMsg("");
    setEnteringCode(meeting.meetingCode);
    try {
      const displayName = user?.full_name || user?.name || user?.email?.split("@")[0] || "Host";
      const res = await meetApi.joinMeeting(meeting.meetingCode, { displayName });
      if (res?.status === "joined") {
        saveMeetRoomSession(meeting.meetingCode, res);
        navigate(`/meet/meeting/${encodeURIComponent(meeting.meetingCode)}`);
      }
    } catch (err) {
      setErrorMsg(err?.message || "Failed to enter meeting.");
    } finally {
      setEnteringCode("");
    }
  };

  return (
    <div
      dir="rtl"
      style={{ fontFamily }}
      className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1320] text-[#0F172A] dark:text-slate-100 pb-28 pt-5 px-4"
    >
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Top Brand Header + Fixed 6-Language Switcher */}
        <div className="rounded-2xl bg-gradient-to-l from-[#155E75] via-[#0E7490] to-[#0891B2] text-white p-6 shadow-md">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                  <Video className="w-5 h-5 text-[#A5F3FC]" />
                </div>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight">{mt.brandTitle}</h1>
              </div>
              <p className="text-sm text-cyan-50/90 max-w-2xl">{mt.brandSub}</p>
            </div>

            {/* Language Selector — changes ONLY text & font, never layout */}
            <div className="flex items-center gap-2 bg-white/12 border border-white/20 rounded-xl px-3 py-2 self-start sm:self-center shrink-0">
              <Globe className="w-4 h-4 text-[#A5F3FC] shrink-0" />
              <select
                aria-label={mt.interfaceLanguage}
                value={lang}
                onChange={(e) => setLang(e.target.value)}
                className="bg-transparent text-white text-sm font-medium focus:outline-none cursor-pointer"
              >
                {languages.map((item) => (
                  <option key={item.code} value={item.code} className="text-slate-900 bg-white">
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Honest Media Mode Status Strip */}
          {health && (
            <div className="mt-4 pt-3 border-t border-white/15 flex flex-wrap items-center gap-2 text-xs text-cyan-50/95">
              <Info className="w-3.5 h-3.5 text-[#A5F3FC] shrink-0" />
              <span>
                {health.livekitConfigured ? mt.mediaModeLiveKit : mt.mediaModeP2p}
              </span>
            </div>
          )}
        </div>

        {/* 4 Primary Action Cards — Fixed Grid Order */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Link
            to="/meet/create"
            className="group rounded-2xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-slate-800 p-5 shadow-sm hover:border-[#0891B2] hover:shadow-md transition-all flex flex-col justify-between gap-4"
          >
            <div className="w-12 h-12 rounded-xl bg-[#155E75] text-white flex items-center justify-center group-hover:scale-105 transition-transform">
              <Video className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-[#0F172A] dark:text-white">{mt.newMeeting}</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {mt.newMeetingDesc}
              </p>
            </div>
          </Link>

          <Link
            to="/meet/join"
            className="group rounded-2xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-slate-800 p-5 shadow-sm hover:border-[#0891B2] hover:shadow-md transition-all flex flex-col justify-between gap-4"
          >
            <div className="w-12 h-12 rounded-xl bg-[#0891B2] text-white flex items-center justify-center group-hover:scale-105 transition-transform">
              <LogIn className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-[#0F172A] dark:text-white">{mt.joinMeeting}</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {mt.joinMeetingDesc}
              </p>
            </div>
          </Link>

          <Link
            to="/meet/schedule"
            className="group rounded-2xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-slate-800 p-5 shadow-sm hover:border-[#0891B2] hover:shadow-md transition-all flex flex-col justify-between gap-4"
          >
            <div className="w-12 h-12 rounded-xl bg-cyan-50 dark:bg-cyan-950/60 text-[#155E75] dark:text-[#A5F3FC] border border-cyan-200 dark:border-cyan-800/60 flex items-center justify-center group-hover:scale-105 transition-transform">
              <CalendarPlus className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-[#0F172A] dark:text-white">
                {mt.scheduleMeeting}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {mt.scheduleMeetingDesc}
              </p>
            </div>
          </Link>

          <Link
            to="/meet/my-meetings"
            className="group rounded-2xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-slate-800 p-5 shadow-sm hover:border-[#0891B2] hover:shadow-md transition-all flex flex-col justify-between gap-4"
          >
            <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#155E75] dark:text-[#A5F3FC] flex items-center justify-center group-hover:scale-105 transition-transform">
              <ListChecks className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-[#0F172A] dark:text-white">{mt.myMeetings}</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {mt.myMeetingsDesc}
              </p>
            </div>
          </Link>
        </div>

        {/* Guest Sign-In Notice (if unauthenticated) */}
        {!isAuthenticated && (
          <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-cyan-50 dark:bg-cyan-950/60 text-[#155E75] dark:text-[#A5F3FC] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
                  {mt.signInRequiredTitle}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {mt.signInRequiredDesc}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Link
                to="/login"
                className="px-4 py-2 rounded-xl bg-[#155E75] hover:bg-[#0E7490] text-white text-xs font-semibold transition-colors"
              >
                {mt.signInNow}
              </Link>
              <Link
                to="/meet/join"
                className="px-4 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                {mt.joinAsGuest}
              </Link>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-3 text-xs text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {/* Authenticated User's Upcoming / Active & Past Meetings Overview */}
        {isAuthenticated && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Upcoming & Active */}
            <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-slate-800 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Radio className="w-4 h-4 text-[#0891B2]" />
                  <span>{mt.upcomingMeetings}</span>
                </h3>
                <Link
                  to="/meet/my-meetings"
                  className="text-xs font-semibold text-[#0891B2] hover:underline flex items-center gap-1"
                >
                  <span>{mt.myMeetings}</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </Link>
              </div>

              {loadingMeetings ? (
                <div className="space-y-3">
                  {[1, 2].map((i) => (
                    <div
                      key={i}
                      className="h-20 rounded-xl bg-slate-100 dark:bg-slate-800/60 animate-pulse"
                    />
                  ))}
                </div>
              ) : upcomingOrLive.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E2E8F0] dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  {mt.noUpcoming}
                </div>
              ) : (
                <div className="space-y-3">
                  {upcomingOrLive.slice(0, 5).map((m) => (
                    <div
                      key={m.id}
                      className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-slate-50/50 dark:bg-slate-900/40"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm truncate">{m.title}</span>
                          {m.status === "live" && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                              {mt.liveBadge}
                            </span>
                          )}
                          {m.status === "scheduled" && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-cyan-100 dark:bg-cyan-950/60 text-[#155E75] dark:text-[#A5F3FC]">
                              {mt.scheduledBadge}
                            </span>
                          )}
                          {m.type === "reusable" && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              {mt.reusableBadge}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
                          <span dir="ltr" className="font-mono font-semibold text-[#155E75] dark:text-[#A5F3FC]">
                            {formatCode(m.meetingCode)}
                          </span>
                          {m.scheduledStartAt && (
                            <span className="flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5" />
                              {formatDateTime(m.scheduledStartAt)}
                            </span>
                          )}
                          <span className="flex items-center gap-1">
                            <Users className="w-3.5 h-3.5" />
                            {m.activeParticipants || 0} {mt.participantsCount}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyLink(m.meetingCode)}
                          className="px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold hover:bg-white dark:hover:bg-slate-800 flex items-center gap-1.5"
                        >
                          {copiedId === m.meetingCode ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span>{mt.copied}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>{mt.copyLink}</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={enteringCode === m.meetingCode}
                          onClick={() => handleStartAsHost(m)}
                          className="px-3.5 py-2 rounded-xl bg-[#155E75] hover:bg-[#0E7490] text-white text-xs font-semibold transition-colors disabled:opacity-60"
                        >
                          {mt.startMeetingBtn}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Past Meetings */}
            <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-slate-800 p-5 space-y-4">
              <h3 className="text-base font-bold flex items-center gap-2">
                <Clock className="w-4 h-4 text-slate-500" />
                <span>{mt.pastMeetings}</span>
              </h3>
              {pastMeetings.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E2E8F0] dark:border-slate-800 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  {mt.noPast}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {pastMeetings.slice(0, 5).map((m) => (
                    <div
                      key={m.id}
                      className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold truncate">{m.title}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                          {mt.endedBadge}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span dir="ltr" className="font-mono">
                          {formatCode(m.meetingCode)}
                        </span>
                        <span>{formatDateTime(m.endedAt || m.createdAt)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
