import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  LogIn,
  KeyRound,
  User,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Clock,
  Globe,
  ShieldAlert,
  Loader2,
  Users,
} from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { useMeetI18n } from "../i18n/meetTranslations";
import { meetApi, saveMeetRoomSession } from "../services/meetApi";

export default function JoinMeetingPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, isAuthenticated } = useAuth();
  const { lang, setLang, mt, fontFamily, languages } = useMeetI18n();

  const initialCode = searchParams.get("code") || "";
  const [meetingCode, setMeetingCode] = useState(initialCode);
  const [passcode, setPasscode] = useState("");
  const [displayName, setDisplayName] = useState("");

  const [meetingInfo, setMeetingInfo] = useState(null);
  const [isCreatorHost, setIsCreatorHost] = useState(false);

  // Optional pre-join device preference (does not auto-prompt permissions unless user toggles)
  const [joinWithMic, setJoinWithMic] = useState(false);
  const [joinWithCam, setJoinWithCam] = useState(false);
  const [previewStream, setPreviewStream] = useState(null);
  const previewVideoRef = useRef(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [waitingState, setWaitingState] = useState(null); // { requestId, waitToken, meetingCode, title }

  useEffect(() => {
    if (isAuthenticated && user && !displayName) {
      setDisplayName(user.full_name || user.name || user.email?.split("@")[0] || "");
    }
  }, [isAuthenticated, user, displayName]);

  // Fetch safe public meeting info when 9 digits are entered
  useEffect(() => {
    const clean = meetingCode.replace(/\D/g, "");
    if (clean.length < 9) {
      setMeetingInfo(null);
      setIsCreatorHost(false);
      return;
    }
    let active = true;
    meetApi
      .getMeetingInfo(clean)
      .then((res) => {
        if (!active) return;
        setMeetingInfo(res.meeting || null);
        setIsCreatorHost(Boolean(res.isHost));
      })
      .catch(() => {
        if (active) {
          setMeetingInfo(null);
          setIsCreatorHost(false);
        }
      });
    return () => {
      active = false;
    };
  }, [meetingCode]);

  // Camera preview management (strict cleanup on unmount or toggle off)
  useEffect(() => {
    let active = true;
    let localStream = null;

    const stopCurrent = () => {
      if (localStream) {
        localStream.getTracks().forEach((t) => t.stop());
        localStream = null;
      }
      setPreviewStream((prev) => {
        if (prev) prev.getTracks().forEach((t) => t.stop());
        return null;
      });
    };

    if (!joinWithCam) {
      stopCurrent();
      return;
    }

    if (navigator?.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ video: { facingMode: "user" }, audio: false })
        .then((stream) => {
          if (!active) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          localStream = stream;
          setPreviewStream(stream);
        })
        .catch(() => {
          if (active) setJoinWithCam(false);
        });
    }

    return () => {
      active = false;
      if (localStream) localStream.getTracks().forEach((t) => t.stop());
    };
  }, [joinWithCam]);

  useEffect(() => {
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = previewStream || null;
    }
  }, [previewStream]);

  // Poll waiting room status when waiting for host approval
  useEffect(() => {
    if (!waitingState) return;
    let cancelled = false;
    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await meetApi.checkWaitingStatus(
          waitingState.meetingCode,
          waitingState.requestId,
          waitingState.waitToken
        );
        if (cancelled) return;
        if (res.status === "joined") {
          if (previewStream) previewStream.getTracks().forEach((t) => t.stop());
          saveMeetRoomSession(waitingState.meetingCode, {
            ...res,
            initialAudio: joinWithMic,
            initialVideo: joinWithCam,
          });
          navigate(`/meet/meeting/${encodeURIComponent(waitingState.meetingCode)}`);
        }
      } catch (err) {
        if (cancelled) return;
        if (err?.code === "WAITING_REJECTED" || err?.status === 403) {
          setWaitingState(null);
          setErrorMsg(mt.waitingRejected);
        } else if (err?.code === "MEETING_ENDED" || err?.status === 410) {
          setWaitingState(null);
          setErrorMsg(mt.meetingEndedNotice);
        }
      }
    };
    const timer = setInterval(poll, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [waitingState, navigate, joinWithMic, joinWithCam, previewStream, mt]);

  const handleJoin = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    const cleanCode = meetingCode.replace(/\D/g, "");
    if (cleanCode.length < 6) {
      setErrorMsg("Please enter a valid Meeting ID.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await meetApi.joinMeeting(cleanCode, {
        passcode: passcode.trim(),
        displayName: displayName.trim(),
      });

      if (res.status === "waiting") {
        setWaitingState({
          requestId: res.requestId,
          waitToken: res.waitToken,
          meetingCode: cleanCode,
          title: res.meeting?.title || meetingInfo?.title || mt.brandTitle,
        });
        return;
      }

      if (res.status === "joined") {
        if (previewStream) previewStream.getTracks().forEach((t) => t.stop());
        saveMeetRoomSession(cleanCode, {
          ...res,
          initialAudio: joinWithMic,
          initialVideo: joinWithCam,
        });
        navigate(`/meet/meeting/${encodeURIComponent(cleanCode)}`);
      }
    } catch (err) {
      setErrorMsg(err?.message || "Unable to join meeting.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      dir="rtl"
      style={{ fontFamily }}
      className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1320] text-[#0F172A] dark:text-slate-100 pb-28 pt-5 px-4"
    >
      <div className="max-w-2xl mx-auto space-y-5">
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/meet"
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#155E75] dark:text-[#A5F3FC] hover:underline"
          >
            <ArrowRight className="w-4 h-4" />
            <span>{mt.backToMeet}</span>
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

        {/* Waiting Room Screen */}
        {waitingState ? (
          <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-slate-800 p-8 text-center space-y-4 shadow-sm">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-cyan-50 dark:bg-cyan-950/60 text-[#0891B2] flex items-center justify-center">
              <Clock className="w-8 h-8 animate-pulse" />
            </div>
            <h1 className="text-xl font-bold">{mt.waitingForHostTitle}</h1>
            <p className="text-sm font-semibold text-[#155E75] dark:text-[#A5F3FC]">
              {waitingState.title}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              {mt.waitingForHostDesc}
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setWaitingState(null)}
                className="px-5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {mt.cancel}
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleJoin}
            className="rounded-2xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-slate-800 p-6 space-y-5 shadow-sm"
          >
            <div className="flex items-center gap-3 border-b border-[#E2E8F0] dark:border-slate-800 pb-4">
              <div className="w-11 h-11 rounded-xl bg-[#0891B2] text-white flex items-center justify-center shrink-0">
                <LogIn className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg font-bold">{mt.joinTitle}</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isAuthenticated ? user?.email : mt.joinAsGuest}
                </p>
              </div>
            </div>

            {/* Discovered Public Meeting Banner */}
            {meetingInfo && (
              <div className="rounded-xl bg-cyan-50/70 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-900 p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#155E75] dark:text-[#A5F3FC] truncate">
                    {meetingInfo.title}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                    <span>
                      {mt.roleHost}: {meetingInfo.hostName}
                    </span>
                    <span>•</span>
                    <span className="flex items-center gap-1">
                      <Users className="w-3 h-3" />
                      {meetingInfo.activeParticipants || 0}
                    </span>
                  </div>
                </div>
                {isCreatorHost && (
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-[#155E75] text-white shrink-0">
                    {mt.roleHost}
                  </span>
                )}
              </div>
            )}

            {/* Pre-Join Camera Preview Box */}
            <div className="rounded-2xl overflow-hidden bg-slate-900 aspect-video relative flex items-center justify-center border border-slate-800">
              {previewStream ? (
                <video
                  ref={previewVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />
              ) : (
                <div className="text-center space-y-2 text-slate-400">
                  <div className="w-16 h-16 mx-auto rounded-full bg-slate-800 flex items-center justify-center text-xl font-bold text-[#A5F3FC]">
                    {(displayName || "U").slice(0, 1).toUpperCase()}
                  </div>
                  <p className="text-xs">{mt.cameraOff}</p>
                </div>
              )}

              {/* Pre-join quick hardware toggles */}
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setJoinWithMic((v) => !v)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 backdrop-blur-md transition-colors ${
                    joinWithMic
                      ? "bg-[#0891B2] text-white"
                      : "bg-slate-800/90 text-slate-200 hover:bg-slate-700"
                  }`}
                >
                  {joinWithMic ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                  <span>{joinWithMic ? mt.micOn : mt.micOff}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setJoinWithCam((v) => !v)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 backdrop-blur-md transition-colors ${
                    joinWithCam
                      ? "bg-[#0891B2] text-white"
                      : "bg-slate-800/90 text-slate-200 hover:bg-slate-700"
                  }`}
                >
                  {joinWithCam ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                  <span>{joinWithCam ? mt.cameraOn : mt.cameraOff}</span>
                </button>
              </div>
            </div>

            {/* Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {mt.meetingIdLabel}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={meetingCode}
                  onChange={(e) => setMeetingCode(e.target.value)}
                  placeholder={mt.meetingIdPlaceholder}
                  className="w-full rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-4 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                />
              </div>

              {!isCreatorHost && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                    <KeyRound className="w-3.5 h-3.5 text-[#0891B2]" />
                    <span>{mt.passcodeLabel}</span>
                  </label>
                  <input
                    type="password"
                    dir="ltr"
                    required
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder={mt.passcodePlaceholder}
                    className="w-full rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-4 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                  />
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                <User className="w-3.5 h-3.5 text-[#0891B2]" />
                <span>{mt.displayNameLabel}</span>
              </label>
              <input
                type="text"
                required={!isAuthenticated}
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={mt.displayNamePlaceholder}
                className="w-full rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
              />
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-3 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 rounded-xl bg-[#155E75] hover:bg-[#0E7490] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <LogIn className="w-4 h-4" />
              )}
              <span>{mt.joinNowBtn}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
