import React, { useCallback, useEffect, useState } from "react";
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
  Copy,
  Check,
  ArrowLeft,
  AlertTriangle,
  RefreshCw,
  CheckCircle2,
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

function extractCode(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";
  try {
    if (raw.includes("://") || raw.includes("code=") || raw.includes("/meet/")) {
      const url = new URL(
        raw.startsWith("http") ? raw : `https://local.invalid/${raw.replace(/^\/+/, "")}`
      );
      const q = url.searchParams.get("code");
      if (q) return q.replace(/\D/g, "");
      const m = url.pathname.match(/\/meet\/meeting\/([0-9\s-]+)/i);
      if (m?.[1]) return m[1].replace(/\D/g, "");
    }
  } catch {}
  return raw.replace(/\D/g, "");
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
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [meetings, setMeetings] = useState([]);
  const [loadingMeetings, setLoadingMeetings] = useState(false);
  const [quickCode, setQuickCode] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [enteringCode, setEnteringCode] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [listTab, setListTab] = useState("upcoming"); // 'upcoming' | 'past'

  const fetchHealth = useCallback(async (refresh = false) => {
    setCheckingHealth(true);
    try {
      const url = refresh ? "/api/meet/health?refresh=1" : "/api/meet/health";
      const data = await (refresh
        ? fetch(url).then((r) => r.json())
        : meetApi.getHealth());
      setHealth(data);
    } catch {
      setHealth({ ok: false, livekitReady: false, livekitStatus: "unreachable" });
    } finally {
      setCheckingHealth(false);
    }
  }, []);

  useEffect(() => {
    fetchHealth(false);
  }, [fetchHealth]);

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
      .catch((err) => {
        if (active) setErrorMsg(err?.message || "Failed to load your meetings.");
      })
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

  const handleQuickJoinSubmit = (e) => {
    e.preventDefault();
    const clean = extractCode(quickCode);
    if (clean.length >= 6) {
      navigate(`/meet/join?code=${encodeURIComponent(clean)}`);
    } else {
      navigate("/meet/join");
    }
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

  const statusText = (m) => {
    if (m.status === "live") return mt.liveBadge;
    if (m.status === "scheduled") return mt.scheduledBadge;
    if (m.type === "reusable") return mt.reusableBadge;
    return mt.endedBadge;
  };

  const displayedMeetings = listTab === "upcoming" ? upcomingOrLive : pastMeetings;

  return (
    <div
      dir="rtl"
      style={{ fontFamily }}
      className="min-h-screen bg-[#F8FAFC] dark:bg-[#090F1A] text-[#0F172A] dark:text-slate-100 pb-28"
    >
      {/* Top Workspace Header */}
      <header className="bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#155E75] text-[#A5F3FC] flex items-center justify-center shrink-0">
              <Video className="w-5 h-5" />
            </div>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#0F172A] dark:text-white whitespace-nowrap truncate">
              {mt.brandTitle}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5">
              <Globe className="w-4 h-4 text-[#0891B2] shrink-0" />
              <select
                aria-label={mt.interfaceLanguage}
                value={lang}
                onChange={(e) => setLang(e.target.value)}
                style={{ minHeight: "auto" }}
                className="bg-transparent text-xs font-semibold text-[#0F172A] dark:text-slate-100 focus:outline-none cursor-pointer"
              >
                {languages.map((item) => (
                  <option key={item.code} value={item.code} className="text-slate-900 bg-white">
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            <Link
              to="/meet/create"
              className="px-4 py-2 rounded-lg bg-[#155E75] hover:bg-[#0E7490] text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-2"
            >
              <Video className="w-4 h-4" />
              <span>{mt.newMeeting}</span>
            </Link>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {/* Honest Server Readiness Notice (only prominent if LiveKit needs attention) */}
        {health && !health.livekitReady && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5 text-xs">
                <div className="font-bold text-amber-950 dark:text-amber-200">
                  {mt.livekitAttentionTitle}
                </div>
                <p className="text-amber-900/90 dark:text-amber-300/90 leading-relaxed">
                  {health.livekitError || mt.livekitAttentionHint}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={checkingHealth}
              onClick={() => fetchHealth(true)}
              className="self-start sm:self-center px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingHealth ? "animate-spin" : ""}`} />
              <span>{mt.refreshStatus}</span>
            </button>
          </div>
        )}

        {/* Primary 2-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Right Column (7 cols): Primary Actions + Quick Join */}
          <div className="lg:col-span-7 space-y-6">
            {/* Hero Focal Surface */}
            <section className="rounded-2xl bg-[#155E75] text-white p-6 sm:p-7 space-y-5">
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#A5F3FC] flex items-center gap-2">
                  {health?.livekitReady ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{mt.mediaSfuActive}</span>
                    </>
                  ) : (
                    <span>{mt.mediaFallbackActive}</span>
                  )}
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold leading-snug text-white">
                  {mt.brandSub}
                </h2>
              </div>

              {/* Quick Join Input Row */}
              <form
                onSubmit={handleQuickJoinSubmit}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1"
              >
                <input
                  type="text"
                  dir="ltr"
                  value={quickCode}
                  onChange={(e) => setQuickCode(e.target.value)}
                  placeholder={mt.quickJoinPlaceholder}
                  className="flex-1 rounded-xl bg-white/12 border border-white/25 px-4 py-3 text-sm font-mono text-white placeholder:text-cyan-100/70 focus:outline-none focus:ring-2 focus:ring-[#A5F3FC]"
                />
                <button
                  type="submit"
                  className="px-5 py-3 rounded-xl bg-white hover:bg-cyan-50 text-[#155E75] text-sm font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{mt.joinMeeting}</span>
                </button>
              </form>
            </section>

            {/* Structured Action Row (No nested card sandwiches) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Link
                to="/meet/create"
                className="group rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5 hover:border-[#0891B2] transition-colors flex flex-col justify-between gap-4"
              >
                <div className="w-10 h-10 rounded-lg bg-[#155E75]/10 dark:bg-[#155E75]/30 text-[#155E75] dark:text-[#A5F3FC] flex items-center justify-center">
                  <Video className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-[#0F172A] dark:text-white group-hover:text-[#0891B2] transition-colors">
                    {mt.newMeeting}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {mt.newMeetingDesc}
                  </p>
                </div>
              </Link>

              <Link
                to="/meet/schedule"
                className="group rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5 hover:border-[#0891B2] transition-colors flex flex-col justify-between gap-4"
              >
                <div className="w-10 h-10 rounded-lg bg-[#0891B2]/10 dark:bg-[#0891B2]/25 text-[#0891B2] dark:text-[#A5F3FC] flex items-center justify-center">
                  <CalendarPlus className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-[#0F172A] dark:text-white group-hover:text-[#0891B2] transition-colors">
                    {mt.scheduleMeeting}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {mt.scheduleMeetingDesc}
                  </p>
                </div>
              </Link>

              <Link
                to="/meet/my-meetings"
                className="group rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5 hover:border-[#0891B2] transition-colors flex flex-col justify-between gap-4"
              >
                <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 text-[#155E75] dark:text-[#A5F3FC] flex items-center justify-center">
                  <ListChecks className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-[#0F172A] dark:text-white group-hover:text-[#0891B2] transition-colors">
                    {mt.myMeetings}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {mt.myMeetingsDesc}
                  </p>
                </div>
              </Link>
            </div>

            {/* Guest Sign-In Guidance */}
            {!isAuthenticated && (
              <div className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-[#0891B2] shrink-0 mt-0.5" />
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
                    className="px-4 py-2 rounded-lg bg-[#155E75] hover:bg-[#0E7490] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    {mt.signInNow}
                  </Link>
                  <Link
                    to="/meet/join"
                    className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    {mt.joinAsGuest}
                  </Link>
                </div>
              </div>
            )}
          </div>

          {/* Left Column (5 cols): User's Meetings Panel */}
          <aside className="lg:col-span-5 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
                <button
                  type="button"
                  onClick={() => setListTab("upcoming")}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    listTab === "upcoming"
                      ? "bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white shadow-sm"
                      : "text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
                  }`}
                >
                  {mt.upcomingMeetings} ({upcomingOrLive.length})
                </button>
                <button
                  type="button"
                  onClick={() => setListTab("past")}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    listTab === "past"
                      ? "bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white shadow-sm"
                      : "text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
                  }`}
                >
                  {mt.pastMeetings} ({pastMeetings.length})
                </button>
              </div>

              {isAuthenticated && (
                <Link
                  to="/meet/my-meetings"
                  className="text-xs font-semibold text-[#0891B2] hover:underline flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <span>{mt.allFilter}</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </Link>
              )}
            </div>

            {errorMsg && (
              <div className="mx-5 mt-4 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {!isAuthenticated ? (
                <div className="p-8 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                    {mt.myMeetings}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {mt.signInRequiredTitle}
                  </p>
                </div>
              ) : loadingMeetings ? (
                <div className="p-5 space-y-3">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-16 rounded-lg bg-slate-100 dark:bg-slate-800/60 animate-pulse"
                    />
                  ))}
                </div>
              ) : displayedMeetings.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {listTab === "upcoming" ? mt.noUpcoming : mt.noPast}
                  </p>
                  {listTab === "upcoming" && (
                    <Link
                      to="/meet/create"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#155E75] hover:bg-[#0E7490] text-white text-xs font-semibold transition-colors"
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span>{mt.newMeeting}</span>
                    </Link>
                  )}
                </div>
              ) : (
                displayedMeetings.slice(0, 6).map((m) => (
                  <div
                    key={m.id}
                    className="px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="text-sm font-bold text-[#0F172A] dark:text-white truncate">
                        {m.title}
                      </div>
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
                        <span
                          dir="ltr"
                          className="font-mono tabular-nums font-semibold text-[#155E75] dark:text-[#A5F3FC]"
                        >
                          {formatCode(m.meetingCode)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            m.status === "live"
                              ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                              : ""
                          }
                        >
                          {statusText(m)}
                        </span>
                        {m.scheduledStartAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="w-3 h-3" />
                              {formatDateTime(m.scheduledStartAt)}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Users className="w-3 h-3" />
                          {m.activeParticipants || 0}
                        </span>
                      </div>
                    </div>

                    {listTab === "upcoming" && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyLink(m.meetingCode)}
                          title={mt.copyLink}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
                        >
                          {copiedId === m.meetingCode ? (
                            <Check className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={enteringCode === m.meetingCode}
                          onClick={() => handleStartAsHost(m)}
                          className="px-3.5 py-2 rounded-lg bg-[#155E75] hover:bg-[#0E7490] text-white text-xs font-semibold transition-colors disabled:opacity-60 flex items-center gap-1.5 whitespace-nowrap"
                        >
                          {enteringCode === m.meetingCode && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          )}
                          <span>{mt.startMeetingBtn}</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
