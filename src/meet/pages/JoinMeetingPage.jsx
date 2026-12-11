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
  Volume2,
} from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { useMeetI18n, formatMediaErrorMessage } from "../i18n/meetTranslations";
import { meetApi, saveMeetRoomSession } from "../services/meetApi";
import {
  classifyMediaError,
  createAudioLevelMonitor,
  enumerateAvDevices,
} from "../services/mediaEngine";

function extractMeetingCode(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";
  try {
    if (raw.includes("://") || raw.includes("code=") || raw.includes("/meet/")) {
      const url = new URL(
        raw.startsWith("http") ? raw : `https://local.invalid/${raw.replace(/^\/+/, "")}`
      );
      const qCode = url.searchParams.get("code");
      if (qCode) return qCode.replace(/\D/g, "");
      const m = url.pathname.match(/\/meet\/meeting\/([0-9\s-]+)/i);
      if (m?.[1]) return m[1].replace(/\D/g, "");
    }
  } catch {}
  return raw.replace(/\D/g, "");
}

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

  // Real pre-join device testing (strictly opt-in via buttons, real audio-level meter)
  const [joinWithMic, setJoinWithMic] = useState(false);
  const [joinWithCam, setJoinWithCam] = useState(false);
  const [previewVideoStream, setPreviewVideoStream] = useState(null);
  const [previewAudioStream, setPreviewAudioStream] = useState(null);
  const [micLevel, setMicLevel] = useState(0);
  const [mediaCheckError, setMediaCheckError] = useState("");
  const [devices, setDevices] = useState({ audioInputs: [], videoInputs: [] });
  const previewVideoRef = useRef(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [waitingState, setWaitingState] = useState(null);

  useEffect(() => {
    const paramCode = searchParams.get("code") || "";
    if (paramCode) setMeetingCode(paramCode);
  }, [searchParams]);

  useEffect(() => {
    if (isAuthenticated && user && !displayName) {
      setDisplayName(user.full_name || user.name || user.email?.split("@")[0] || "");
    }
  }, [isAuthenticated, user, displayName]);

  useEffect(() => {
    enumerateAvDevices().then(setDevices);
  }, []);

  // Fetch safe public meeting info when 9 digits are entered
  useEffect(() => {
    const clean = extractMeetingCode(meetingCode);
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

  // Real Pre-Join Camera Preview (cleans up tracks strictly)
  useEffect(() => {
    let active = true;
    let streamRef = null;

    if (!joinWithCam) {
      setPreviewVideoStream((prev) => {
        if (prev) prev.getTracks().forEach((t) => t.stop());
        return null;
      });
      return;
    }

    setMediaCheckError("");
    if (!navigator?.mediaDevices?.getUserMedia) {
      setJoinWithCam(false);
      setMediaCheckError(mt.insecureContextError);
      return;
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "user" }, audio: false })
      .then((stream) => {
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef = stream;
        setPreviewVideoStream(stream);
        enumerateAvDevices().then(setDevices);
      })
      .catch((err) => {
        if (active) {
          setJoinWithCam(false);
          setMediaCheckError(formatMediaErrorMessage(classifyMediaError(err, "camera"), mt));
        }
      });

    return () => {
      active = false;
      if (streamRef) streamRef.getTracks().forEach((t) => t.stop());
    };
  }, [joinWithCam, mt]);

  // Real Pre-Join Microphone Check + Live Audio Level Meter
  useEffect(() => {
    let active = true;
    let streamRef = null;
    let stopMeter = null;

    if (!joinWithMic) {
      setMicLevel(0);
      setPreviewAudioStream((prev) => {
        if (prev) prev.getTracks().forEach((t) => t.stop());
        return null;
      });
      return;
    }

    setMediaCheckError("");
    if (!navigator?.mediaDevices?.getUserMedia) {
      setJoinWithMic(false);
      setMediaCheckError(mt.insecureContextError);
      return;
    }

    navigator.mediaDevices
      .getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      })
      .then((stream) => {
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef = stream;
        setPreviewAudioStream(stream);
        stopMeter = createAudioLevelMonitor(stream, (lvl) => {
          if (active) setMicLevel(lvl);
        });
        enumerateAvDevices().then(setDevices);
      })
      .catch((err) => {
        if (active) {
          setJoinWithMic(false);
          setMicLevel(0);
          setMediaCheckError(formatMediaErrorMessage(classifyMediaError(err, "microphone"), mt));
        }
      });

    return () => {
      active = false;
      stopMeter?.();
      if (streamRef) streamRef.getTracks().forEach((t) => t.stop());
    };
  }, [joinWithMic, mt]);

  useEffect(() => {
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = previewVideoStream || null;
    }
  }, [previewVideoStream]);

  const stopAllPreviews = () => {
    if (previewVideoStream) previewVideoStream.getTracks().forEach((t) => t.stop());
    if (previewAudioStream) previewAudioStream.getTracks().forEach((t) => t.stop());
  };

  // Poll waiting room status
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
          stopAllPreviews();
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
  }, [waitingState, navigate, joinWithMic, joinWithCam, previewVideoStream, previewAudioStream, mt]);

  const handleJoin = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    const cleanCode = extractMeetingCode(meetingCode);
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
        stopAllPreviews();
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
      className="min-h-screen bg-[#F8FAFC] dark:bg-[#090F1A] text-[#0F172A] dark:text-slate-100 pb-28"
    >
      {/* Top Bar */}
      <header className="bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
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

      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6">
        {waitingState ? (
          <div className="max-w-lg mx-auto rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-8 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-xl bg-[#0891B2]/10 dark:bg-[#0891B2]/25 text-[#0891B2] flex items-center justify-center">
              <Clock className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-bold">{mt.waitingForHostTitle}</h1>
            <p className="text-sm font-semibold text-[#155E75] dark:text-[#A5F3FC]">
              {waitingState.title}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {mt.waitingForHostDesc}
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setWaitingState(null)}
                className="px-5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {mt.cancel}
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Pre-Join Hardware Preview Column (7 cols) */}
            <div className="lg:col-span-7 space-y-4">
              <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-800 aspect-video relative flex items-center justify-center">
                {previewVideoStream ? (
                  <video
                    ref={previewVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover scale-x-[-1]"
                  />
                ) : (
                  <div className="text-center space-y-2.5 text-slate-400">
                    <div className="w-16 h-16 mx-auto rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-xl font-bold text-[#A5F3FC]">
                      {(displayName || "U").slice(0, 1).toUpperCase()}
                    </div>
                    <p className="text-xs">{mt.cameraOff}</p>
                  </div>
                )}

                {/* Pre-join Hardware Controls */}
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setJoinWithMic((v) => !v)}
                    className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
                      joinWithMic
                        ? "bg-[#0891B2] hover:bg-[#0E7490] text-white"
                        : "bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-slate-700"
                    }`}
                  >
                    {joinWithMic ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                    <span>{joinWithMic ? mt.micOn : mt.micOff}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setJoinWithCam((v) => !v)}
                    className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
                      joinWithCam
                        ? "bg-[#0891B2] hover:bg-[#0E7490] text-white"
                        : "bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-slate-700"
                    }`}
                  >
                    {joinWithCam ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                    <span>{joinWithCam ? mt.cameraOn : mt.cameraOff}</span>
                  </button>
                </div>
              </div>

              {/* Real Live Mic Audio Meter + Detected Hardware Count */}
              <div className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Volume2 className="w-4 h-4 text-[#0891B2]" />
                    <span>{mt.preJoinCheckTitle}</span>
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                    {mt.mic}: {devices.audioInputs.length} · {mt.camera}: {devices.videoInputs.length}
                  </span>
                </div>

                {joinWithMic && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{mt.micLevelLabel}</span>
                      <span className={micLevel > 8 ? "text-emerald-600 dark:text-emerald-400 font-semibold" : ""}>
                        {micLevel > 8 ? mt.micWorkingHint : `${micLevel}%`}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-[#0891B2] transition-all duration-100"
                        style={{ width: `${Math.max(4, micLevel)}%` }}
                      />
                    </div>
                  </div>
                )}

                {mediaCheckError && (
                  <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{mediaCheckError}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Join Form Column (5 cols) */}
            <form
              onSubmit={handleJoin}
              className="lg:col-span-5 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-6 space-y-5"
            >
              <div className="space-y-1 pb-4 border-b border-slate-200 dark:border-slate-800">
                <h1 className="text-lg font-bold">{mt.joinTitle}</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isAuthenticated ? user?.email : mt.joinAsGuest}
                </p>
              </div>

              {meetingInfo && (
                <div className="rounded-lg bg-cyan-50/70 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-900 p-3.5 space-y-1">
                  <div className="text-sm font-bold text-[#155E75] dark:text-[#A5F3FC] truncate">
                    {meetingInfo.title}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-2 flex-wrap">
                    <span>
                      {mt.roleHost}: {meetingInfo.hostName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Users className="w-3 h-3" />
                      {meetingInfo.activeParticipants || 0}
                    </span>
                    {isCreatorHost && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-bold text-[#155E75] dark:text-[#A5F3FC]">
                          {mt.roleHost}
                        </span>
                      </>
                    )}
                    {meetingInfo.isLocked && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-700 dark:text-amber-300 font-semibold">
                          {mt.lockMeeting}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    {mt.meetingIdLabel}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    required
                    value={meetingCode}
                    onChange={(e) => {
                      const val = e.target.value;
                      setMeetingCode(
                        val.includes("http") || val.includes("code=")
                          ? extractMeetingCode(val)
                          : val
                      );
                    }}
                    placeholder={mt.meetingIdPlaceholder}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                  />
                </div>

                {!isCreatorHost && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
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
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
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
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
                  />
                </div>
              </div>

              {errorMsg && (
                <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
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
                  <LogIn className="w-4 h-4" />
                )}
                <span>{mt.joinNowBtn}</span>
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
