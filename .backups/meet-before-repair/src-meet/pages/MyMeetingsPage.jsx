import React, { useEffect, useState, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Video,
  CalendarPlus,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  Users,
  Clock,
  Globe,
  ShieldCheck,
  KeyRound,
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
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function MyMeetingsPage() {
  const navigate = useNavigate();
  const { user, isAuthenticated, isLoadingAuth } = useAuth();
  const { lang, setLang, mt, fontFamily, languages } = useMeetI18n();

  const [meetings, setMeetings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState("");
  const [newPasscodes, setNewPasscodes] = useState({});
  const [busyCode, setBusyCode] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const fetchList = useCallback(async () => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await meetApi.listMyMeetings();
      setMeetings(Array.isArray(res.meetings) ? res.meetings : []);
    } catch (err) {
      setErrorMsg(err?.message || "Failed to load meetings.");
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    fetchList();
  }, [fetchList]);

  const handleCopyLink = async (meetingCode) => {
    const url = `${window.location.origin}/meet/join?code=${encodeURIComponent(meetingCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(meetingCode);
      setTimeout(() => setCopiedId(""), 2000);
    } catch {}
  };

  const handleEnterAsHost = async (meeting) => {
    setBusyCode(meeting.meetingCode);
    setErrorMsg("");
    try {
      const displayName = user?.full_name || user?.name || user?.email?.split("@")[0] || "Host";
      const res = await meetApi.joinMeeting(meeting.meetingCode, { displayName });
      if (res?.status === "joined") {
        saveMeetRoomSession(meeting.meetingCode, {
          ...res,
          initialPasscode: newPasscodes[meeting.meetingCode] || null,
        });
        navigate(`/meet/meeting/${encodeURIComponent(meeting.meetingCode)}`);
      }
    } catch (err) {
      setErrorMsg(err?.message || "Failed to enter meeting.");
    } finally {
      setBusyCode("");
    }
  };

  const handleRegeneratePasscode = async (meetingCode) => {
    setBusyCode(`regen_${meetingCode}`);
    setErrorMsg("");
    try {
      const res = await meetApi.regeneratePasscode(meetingCode);
      if (res?.passcode) {
        setNewPasscodes((prev) => ({ ...prev, [meetingCode]: res.passcode }));
      }
    } catch (err) {
      setErrorMsg(err?.message || "Failed to regenerate passcode.");
    } finally {
      setBusyCode("");
    }
  };

  const handleDelete = async (meetingCode) => {
    setBusyCode(`del_${meetingCode}`);
    setErrorMsg("");
    try {
      await meetApi.deleteMeeting(meetingCode);
      setMeetings((prev) => prev.filter((m) => m.meetingCode !== meetingCode));
    } catch (err) {
      setErrorMsg(err?.message || "Failed to delete meeting.");
    } finally {
      setBusyCode("");
    }
  };

  const upcoming = meetings.filter(
    (m) => m.status === "live" || m.status === "scheduled" || m.type === "reusable"
  );
  const past = meetings.filter((m) => m.status === "ended" && m.type !== "reusable");

  return (
    <div
      dir="rtl"
      style={{ fontFamily }}
      className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1320] text-[#0F172A] dark:text-slate-100 pb-28 pt-5 px-4"
    >
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <Link
            to="/meet"
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#155E75] dark:text-[#A5F3FC] hover:underline"
          >
            <ArrowRight className="w-4 h-4" />
            <span>{mt.backToMeet}</span>
          </Link>

          <div className="flex items-center gap-2">
            <Link
              to="/meet/create"
              className="px-3.5 py-2 rounded-xl bg-[#155E75] hover:bg-[#0E7490] text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>{mt.newMeeting}</span>
            </Link>
            <div className="flex items-center gap-2 bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-slate-800 rounded-xl px-3 py-1.5">
              <Globe className="w-4 h-4 text-[#0891B2]" />
              <select
                aria-label={mt.interfaceLanguage}
                value={lang}
                onChange={(e) => setLang(e.target.value)}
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
        </div>

        {!isLoadingAuth && !isAuthenticated ? (
          <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-slate-800 p-8 text-center space-y-4">
            <ShieldCheck className="w-10 h-10 mx-auto text-[#0891B2]" />
            <h1 className="text-lg font-bold">{mt.signInRequiredTitle}</h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              {mt.signInRequiredDesc}
            </p>
            <Link
              to="/login"
              className="inline-block px-5 py-2.5 rounded-xl bg-[#155E75] text-white text-sm font-semibold"
            >
              {mt.signInNow}
            </Link>
          </div>
        ) : (
          <div className="space-y-6">
            {errorMsg && (
              <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-3 text-xs text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            {/* Upcoming & Active Section */}
            <section className="rounded-2xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-slate-800 p-5 space-y-4">
              <h1 className="text-base font-bold flex items-center gap-2">
                <Video className="w-4 h-4 text-[#0891B2]" />
                <span>{mt.upcomingMeetings}</span>
              </h1>

              {loading ? (
                <div className="space-y-3">
                  {[1, 2].map((i) => (
                    <div
                      key={i}
                      className="h-24 rounded-xl bg-slate-100 dark:bg-slate-800/60 animate-pulse"
                    />
                  ))}
                </div>
              ) : upcoming.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E2E8F0] dark:border-slate-800 p-8 text-center text-sm text-slate-500">
                  {mt.noUpcoming}
                </div>
              ) : (
                <div className="space-y-3">
                  {upcoming.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-4 space-y-3 bg-slate-50/50 dark:bg-slate-900/40"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-sm">{m.title}</span>
                            {m.status === "live" && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                                {mt.liveBadge}
                              </span>
                            )}
                            {m.status === "scheduled" && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-cyan-100 dark:bg-cyan-950/60 text-[#155E75] dark:text-[#A5F3FC]">
                                {mt.scheduledBadge}
                              </span>
                            )}
                            {m.type === "reusable" && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                {mt.reusableBadge}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
                            <span dir="ltr" className="font-mono font-bold text-[#155E75] dark:text-[#A5F3FC]">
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

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleCopyLink(m.meetingCode)}
                            className="px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold hover:bg-white dark:hover:bg-slate-800 flex items-center gap-1.5"
                          >
                            {copiedId === m.meetingCode ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedId === m.meetingCode ? mt.copied : mt.copyLink}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyCode === `regen_${m.meetingCode}`}
                            onClick={() => handleRegeneratePasscode(m.meetingCode)}
                            className="px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold hover:bg-white dark:hover:bg-slate-800 flex items-center gap-1.5"
                            title={mt.regeneratePasscode}
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>{mt.regeneratePasscode}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyCode === m.meetingCode}
                            onClick={() => handleEnterAsHost(m)}
                            className="px-4 py-2 rounded-xl bg-[#155E75] hover:bg-[#0E7490] text-white text-xs font-bold"
                          >
                            {mt.startMeetingBtn}
                          </button>
                          <button
                            type="button"
                            disabled={busyCode === `del_${m.meetingCode}`}
                            onClick={() => handleDelete(m.meetingCode)}
                            className="p-2 rounded-xl border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                            title={mt.deleteMeetingBtn}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {newPasscodes[m.meetingCode] && (
                        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                          <span className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-200">
                            <KeyRound className="w-3.5 h-3.5" />
                            {mt.newPasscodeGenerated}:{" "}
                            <strong dir="ltr" className="font-mono tracking-widest">
                              {newPasscodes[m.meetingCode]}
                            </strong>
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Past Meetings */}
            <section className="rounded-2xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-slate-800 p-5 space-y-4">
              <h2 className="text-base font-bold flex items-center gap-2">
                <Clock className="w-4 h-4 text-slate-500" />
                <span>{mt.pastMeetings}</span>
              </h2>
              {past.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E2E8F0] dark:border-slate-800 p-6 text-center text-xs text-slate-500">
                  {mt.noPast}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {past.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-sm font-bold truncate">{m.title}</div>
                        <div className="text-xs text-slate-500 flex items-center gap-3">
                          <span dir="ltr" className="font-mono">
                            {formatCode(m.meetingCode)}
                          </span>
                          <span>{formatDateTime(m.endedAt || m.createdAt)}</span>
                          <span>
                            {m.peakParticipants || 0} {mt.participantsCount}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDelete(m.meetingCode)}
                        className="p-2 rounded-xl border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                        title={mt.deleteMeetingBtn}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
