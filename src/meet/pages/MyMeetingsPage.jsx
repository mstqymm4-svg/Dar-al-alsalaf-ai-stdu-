import React, { useEffect, useState, useCallback, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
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
  Search,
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
  const [filter, setFilter] = useState("all"); // 'all' | 'live' | 'scheduled' | 'reusable'
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [newPasscodes, setNewPasscodes] = useState({});
  const [busyCode, setBusyCode] = useState("");
  const [confirmDeleteCode, setConfirmDeleteCode] = useState("");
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

  const handleCopyFullInvite = async (meeting, passcode) => {
    const url = `${window.location.origin}/meet/join?code=${encodeURIComponent(meeting.meetingCode)}`;
    const block = [
      meeting.title,
      `${mt.meetingIdLabel}: ${formatCode(meeting.meetingCode)}`,
      ...(passcode ? [`${mt.passcodeLabel}: ${passcode}`] : []),
      `${mt.inviteLinkLabel}: ${url}`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(block);
      setCopiedId(`inv_${meeting.meetingCode}`);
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
      setConfirmDeleteCode("");
    } catch (err) {
      setErrorMsg(err?.message || "Failed to delete meeting.");
    } finally {
      setBusyCode("");
    }
  };

  const filteredUpcoming = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return meetings
      .filter((m) => m.status === "live" || m.status === "scheduled" || m.type === "reusable")
      .filter((m) => {
        if (filter === "live") return m.status === "live";
        if (filter === "scheduled") return m.status === "scheduled";
        if (filter === "reusable") return m.type === "reusable";
        return true;
      })
      .filter(
        (m) =>
          !q ||
          String(m.title || "").toLowerCase().includes(q) ||
          String(m.meetingCode || "").includes(q.replace(/\s/g, ""))
      );
  }, [meetings, filter, searchQuery]);

  const past = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return meetings
      .filter((m) => m.status === "ended" && m.type !== "reusable")
      .filter(
        (m) =>
          !q ||
          String(m.title || "").toLowerCase().includes(q) ||
          String(m.meetingCode || "").includes(q.replace(/\s/g, ""))
      );
  }, [meetings, searchQuery]);

  const statusLabel = (m) => {
    if (m.status === "live") return mt.liveBadge;
    if (m.status === "scheduled") return mt.scheduledBadge;
    if (m.type === "reusable") return mt.reusableBadge;
    return mt.endedBadge;
  };

  return (
    <div
      dir="rtl"
      style={{ fontFamily }}
      className="min-h-screen bg-[#F8FAFC] dark:bg-[#090F1A] text-[#0F172A] dark:text-slate-100 pb-28"
    >
      <header className="bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-3 flex-wrap">
          <Link
            to="/meet"
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#155E75] dark:text-[#A5F3FC] hover:underline whitespace-nowrap"
          >
            <ArrowRight className="w-4 h-4" />
            <span>{mt.backToMeet}</span>
          </Link>

          <div className="flex items-center gap-2.5">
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
            <Link
              to="/meet/create"
              className="px-4 py-2 rounded-lg bg-[#155E75] hover:bg-[#0E7490] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>{mt.newMeeting}</span>
            </Link>
          </div>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {!isLoadingAuth && !isAuthenticated ? (
          <div className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-8 text-center space-y-4">
            <ShieldCheck className="w-10 h-10 mx-auto text-[#0891B2]" />
            <h1 className="text-lg font-bold">{mt.signInRequiredTitle}</h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              {mt.signInRequiredDesc}
            </p>
            <Link
              to="/login"
              className="inline-block px-5 py-2.5 rounded-lg bg-[#155E75] text-white text-sm font-semibold"
            >
              {mt.signInNow}
            </Link>
          </div>
        ) : (
          <>
            {errorMsg && (
              <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-3 text-xs text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            {/* Filter & Search Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg self-start">
                {[
                  { id: "all", label: mt.allFilter },
                  { id: "live", label: mt.liveFilter },
                  { id: "scheduled", label: mt.scheduledFilter },
                  { id: "reusable", label: mt.reusableFilter },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      filter === tab.id
                        ? "bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white shadow-sm"
                        : "text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 right-3" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={mt.meetingIdPlaceholder}
                  className="w-full rounded-lg bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 pr-9 pl-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                />
              </div>
            </div>

            {/* Upcoming & Active Section */}
            <section className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h1 className="text-sm font-bold">{mt.upcomingMeetings}</h1>
                <span className="text-xs text-slate-500 tabular-nums">
                  {filteredUpcoming.length}
                </span>
              </div>

              {loading ? (
                <div className="p-5 space-y-3">
                  {[1, 2].map((i) => (
                    <div
                      key={i}
                      className="h-16 rounded-lg bg-slate-100 dark:bg-slate-800/60 animate-pulse"
                    />
                  ))}
                </div>
              ) : filteredUpcoming.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">{mt.noUpcoming}</div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredUpcoming.map((m) => (
                    <div key={m.id} className="px-5 py-4 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="font-bold text-sm truncate">{m.title}</div>
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
                            <span
                              dir="ltr"
                              className="font-mono tabular-nums font-bold text-[#155E75] dark:text-[#A5F3FC]"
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
                              {statusLabel(m)}
                            </span>
                            {m.scheduledStartAt && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 tabular-nums">
                                  <Clock className="w-3.5 h-3.5" />
                                  {formatDateTime(m.scheduledStartAt)}
                                </span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Users className="w-3.5 h-3.5" />
                              {m.activeParticipants || 0} {mt.participantsCount}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleCopyLink(m.meetingCode)}
                            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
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
                            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${
                                busyCode === `regen_${m.meetingCode}` ? "animate-spin" : ""
                              }`}
                            />
                            <span>{mt.regeneratePasscode}</span>
                          </button>

                          <button
                            type="button"
                            disabled={busyCode === m.meetingCode}
                            onClick={() => handleEnterAsHost(m)}
                            className="px-4 py-2 rounded-lg bg-[#155E75] hover:bg-[#0E7490] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                          >
                            {busyCode === m.meetingCode && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            )}
                            <span>{mt.startMeetingBtn}</span>
                          </button>

                          {confirmDeleteCode === m.meetingCode ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyCode === `del_${m.meetingCode}`}
                                onClick={() => handleDelete(m.meetingCode)}
                                className="px-2.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold whitespace-nowrap"
                              >
                                {mt.deleteMeetingBtn}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCode("")}
                                className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold whitespace-nowrap"
                              >
                                {mt.cancel}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCode(m.meetingCode)}
                              className="p-2 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                              title={mt.deleteMeetingBtn}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {newPasscodes[m.meetingCode] && (
                        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap text-xs">
                          <span className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-200">
                            <KeyRound className="w-3.5 h-3.5 shrink-0" />
                            {mt.newPasscodeGenerated}:{" "}
                            <strong dir="ltr" className="font-mono tracking-widest">
                              {newPasscodes[m.meetingCode]}
                            </strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyFullInvite(m, newPasscodes[m.meetingCode])}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1"
                          >
                            {copiedId === `inv_${m.meetingCode}` ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {copiedId === `inv_${m.meetingCode}` ? mt.copied : mt.copyDetails}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Past Meetings */}
            <section className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-bold">{mt.pastMeetings}</h2>
                <span className="text-xs text-slate-500 tabular-nums">{past.length}</span>
              </div>

              {past.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">{mt.noPast}</div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {past.map((m) => (
                    <div
                      key={m.id}
                      className="px-5 py-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-sm font-bold truncate">{m.title}</div>
                        <div className="text-xs text-slate-500 flex items-center gap-2 flex-wrap tabular-nums">
                          <span dir="ltr" className="font-mono">
                            {formatCode(m.meetingCode)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatDateTime(m.endedAt || m.createdAt)}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {m.peakParticipants || 0} {mt.participantsCount}
                          </span>
                        </div>
                      </div>

                      {confirmDeleteCode === m.meetingCode ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busyCode === `del_${m.meetingCode}`}
                            onClick={() => handleDelete(m.meetingCode)}
                            className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
                          >
                            {mt.deleteMeetingBtn}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCode("")}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                          >
                            {mt.cancel}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCode(m.meetingCode)}
                          className="p-2 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                          title={mt.deleteMeetingBtn}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
