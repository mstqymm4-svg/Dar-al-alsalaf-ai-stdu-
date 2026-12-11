import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Shield,
  Circle,
  Lock,
  Wifi,
  WifiOff,
  Clock,
  Copy,
  Check,
  AlertTriangle,
  LayoutGrid,
  Volume2,
  RefreshCw,
  X,
} from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { useMeetI18n, formatMediaErrorMessage } from "../i18n/meetTranslations";
import {
  meetApi,
  loadMeetRoomSession,
  saveMeetRoomSession,
  clearMeetRoomSession,
} from "../services/meetApi";
import { MeetSocketClient } from "../services/meetSocket";
import {
  MeetMediaController,
  classifyMediaError,
  createAudioLevelMonitor,
  detectMediaCapabilities,
  enumerateAvDevices,
  subscribeDeviceChanges,
} from "../services/mediaEngine";
import { LocalMeetingRecorder, isLocalRecordingSupported } from "../services/localRecorder";
import VideoStage from "../components/VideoStage";
import MeetingToolbar from "../components/MeetingToolbar";
import HostControlDrawer from "../components/HostControlDrawer";
import ParticipantsPanel from "../components/ParticipantsPanel";
import ChatAndQaPanel from "../components/ChatAndQaPanel";
import WhiteboardPanel from "../components/WhiteboardPanel";
import BreakoutRoomsPanel from "../components/BreakoutRoomsPanel";
import LiveTranslationPanel from "../components/LiveTranslationPanel";

function formatCode(code) {
  const digits = String(code || "").replace(/\D/g, "");
  if (digits.length === 9) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
  }
  return code || "";
}

function formatDuration(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

// Persistent audio track player — stays mounted across Whiteboard / gallery page changes
function PersistentAudioElement({ stream, volume, sinkId, unlockTick, onAutoplayBlocked }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== (stream || null)) {
      el.srcObject = stream || null;
    }
    if (stream) {
      el.play?.().catch((err) => {
        if (err?.name === "NotAllowedError") {
          onAutoplayBlocked?.();
        }
      });
    }
  }, [stream, unlockTick, onAutoplayBlocked]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      el.volume = Math.max(0, Math.min(1, volume));
    } catch {}
  }, [volume]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !sinkId || typeof el.setSinkId !== "function") return;
    el.setSinkId(sinkId).catch(() => {});
  }, [sinkId]);

  return <audio ref={ref} autoPlay playsInline className="hidden" />;
}

export default function MeetingRoomPage() {
  const { meetingId } = useParams();
  const navigate = useNavigate();
  const { user, isAuthenticated } = useAuth();
  const { lang, setLang, mt, fontFamily, languages } = useMeetI18n();

  const roomContainerRef = useRef(null);
  const socketRef = useRef(null);
  const mediaRef = useRef(null);
  const recorderRef = useRef(null);
  const mtRef = useRef(mt);
  mtRef.current = mt;

  const [session, setSession] = useState(() => loadMeetRoomSession(meetingId));
  const [bootLoading, setBootLoading] = useState(!session);
  const [terminalNotice, setTerminalNotice] = useState("");
  const [toastMsg, setToastMsg] = useState("");
  const [mediaAlert, setMediaAlert] = useState(null); // { severity: 'error' | 'warning', message, canRetry }

  // Room real-time state
  const [meetingMeta, setMeetingMeta] = useState(session?.meeting || null);
  const [settings, setSettings] = useState(
    session?.meeting?.settings || {
      waitingRoomEnabled: false,
      isLocked: false,
      allowParticipantUnmute: true,
      allowParticipantCamera: true,
      allowParticipantScreenShare: false,
      allowPublicChat: true,
      allowPrivateChat: true,
      allowFileShare: true,
      allowWhiteboardEdit: false,
    }
  );
  const [currentPasscode, setCurrentPasscode] = useState(session?.initialPasscode || "");
  const [participants, setParticipants] = useState([]);
  const [waitingQueue, setWaitingQueue] = useState([]);
  const [chat, setChat] = useState([]);
  const [polls, setPolls] = useState([]);
  const [qa, setQa] = useState([]);
  const [whiteboardOps, setWhiteboardOps] = useState([]);
  const [breakoutRooms, setBreakoutRooms] = useState([]);
  const [reactions, setReactions] = useState([]);
  const [captions, setCaptions] = useState([]);

  // Media & device state
  const [streams, setStreams] = useState({
    localStream: null,
    screenStream: null,
    remoteStreams: {},
    audioEnabled: false,
    videoEnabled: false,
    screenSharing: false,
    mode: session?.mediaMode || "webrtc-p2p-fallback",
    connectionState: "connecting",
  });
  const [mediaState, setMediaState] = useState("connecting");
  const [wsStatus, setWsStatus] = useState("connecting");
  const [micBusy, setMicBusy] = useState(false);
  const [camBusy, setCamBusy] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [activeSpeakerId, setActiveSpeakerId] = useState(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activePanel, setActivePanel] = useState(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [targetLang, setTargetLang] = useState(lang);
  const [copiedCode, setCopiedCode] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [audioUnlockTick, setAudioUnlockTick] = useState(0);

  const [capabilities] = useState(() => detectMediaCapabilities());
  const [devices, setDevices] = useState({ audioInputs: [], audioOutputs: [], videoInputs: [] });
  const [selectedAudioIn, setSelectedAudioIn] = useState("");
  const [selectedAudioOut, setSelectedAudioOut] = useState("");
  const [selectedVideoIn, setSelectedVideoIn] = useState("");
  const [videoQuality, setVideoQuality] = useState("auto");
  const [volume, setVolume] = useState(1);

  const activePanelRef = useRef(activePanel);
  activePanelRef.current = activePanel;

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? "" : cur));
    }, 4000);
  }, []);

  const handleAutoplayBlocked = useCallback(() => {
    setAudioBlocked(true);
  }, []);

  const handleUnlockAudio = useCallback(async () => {
    await mediaRef.current?.unlockAudio();
    setAudioBlocked(false);
    setAudioUnlockTick((t) => t + 1);
  }, []);

  // Hide global bottom navigation & lock body scroll while inside active meeting room
  useEffect(() => {
    const nav = document.getElementById("bottom-nav");
    const prevOverflow = document.body.style.overflow;
    if (nav) nav.style.display = "none";
    document.body.style.overflow = "hidden";
    return () => {
      if (nav) nav.style.display = "";
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Elapsed meeting timer
  useEffect(() => {
    const timer = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  // Fullscreen listener
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // Hardware device change listener
  useEffect(() => {
    enumerateAvDevices().then(setDevices);
    return subscribeDeviceChanges(setDevices);
  }, []);

  // Real-time local microphone audio level indicator
  useEffect(() => {
    if (!streams.audioEnabled || !streams.localStream) {
      setMicLevel(0);
      return;
    }
    return createAudioLevelMonitor(streams.localStream, setMicLevel);
  }, [streams.audioEnabled, streams.localStream]);

  // Bootstrap session if user landed directly on /meet/meeting/:meetingId
  useEffect(() => {
    if (session || !meetingId) {
      setBootLoading(false);
      return;
    }
    let active = true;
    (async () => {
      if (isAuthenticated && user) {
        try {
          const displayName = user.full_name || user.name || user.email?.split("@")[0] || "Host";
          const res = await meetApi.joinMeeting(meetingId, { displayName });
          if (active && res?.status === "joined") {
            saveMeetRoomSession(meetingId, res);
            setSession(res);
            setMeetingMeta(res.meeting);
            if (res.meeting?.settings) setSettings(res.meeting.settings);
            setBootLoading(false);
            return;
          }
        } catch {}
      }
      if (active) {
        navigate(`/meet/join?code=${encodeURIComponent(meetingId)}`, { replace: true });
      }
    })();
    return () => {
      active = false;
    };
  }, [session, meetingId, isAuthenticated, user, navigate]);

  const isHost = session?.role === "host";
  const selfId = session?.participantId || "";
  const meetingCode = session?.meeting?.meetingCode || meetingId;

  // Show honest fallback warning when LiveKit credentials weren't verified ready on server
  useEffect(() => {
    if (session && session.mediaMode !== "livekit-sfu" && session.livekitError) {
      setMediaAlert({
        severity: "warning",
        message: `${mtRef.current.mediaFallbackActive} — ${session.livekitError}`,
        canRetry: false,
      });
    }
  }, [session]);

  // Main WebSocket + Media Engine + Local Recorder lifecycle
  useEffect(() => {
    if (!session?.wsToken) return;

    const socket = new MeetSocketClient(session.wsToken, {
      onStatusChange: (st) => setWsStatus(st),
      onEvent: (evt) => {
        switch (evt.type) {
          case "room:sync":
            if (evt.meeting) {
              setMeetingMeta(evt.meeting);
              if (evt.meeting.settings) setSettings(evt.meeting.settings);
            }
            setParticipants(evt.participants || []);
            setChat(evt.chat || []);
            setPolls(evt.polls || []);
            setQa(evt.qa || []);
            setWhiteboardOps(evt.whiteboardOps || []);
            setBreakoutRooms(evt.breakoutRooms || []);
            setWaitingQueue(evt.waitingQueue || []);
            break;

          case "participants:updated":
            setParticipants(evt.participants || []);
            break;

          case "settings:updated":
            if (evt.settings) setSettings(evt.settings);
            if (evt.title) {
              setMeetingMeta((prev) => (prev ? { ...prev, title: evt.title } : prev));
            }
            break;

          case "waiting:updated":
            setWaitingQueue(evt.waitingQueue || []);
            break;

          case "chat:message":
            if (evt.message) {
              setChat((prev) => [...prev, evt.message]);
              if (activePanelRef.current !== "chat") {
                setUnreadChatCount((c) => c + 1);
              }
            }
            break;

          case "chat:deleted":
            setChat((prev) =>
              prev.map((m) =>
                m.id === evt.messageId ? { ...m, deleted: true, text: "", file: undefined } : m
              )
            );
            break;

          case "polls:updated":
            setPolls(evt.polls || []);
            break;

          case "qa:updated":
            setQa(evt.qa || []);
            break;

          case "wb:op":
            if (evt.op) {
              setWhiteboardOps((prev) =>
                prev.some((o) => o.id === evt.op.id) ? prev : [...prev, evt.op]
              );
            }
            break;

          case "wb:sync":
            setWhiteboardOps(evt.whiteboardOps || []);
            break;

          case "breakout:updated":
            setBreakoutRooms(evt.breakoutRooms || []);
            if (Array.isArray(evt.participants)) setParticipants(evt.participants);
            break;

          case "reaction:event":
            setReactions((prev) => [...prev.slice(-8), evt]);
            setTimeout(() => {
              setReactions((prev) => prev.filter((r) => r.id !== evt.id));
            }, 3500);
            break;

          case "caption:event":
            setCaptions((prev) => [...prev.slice(-60), evt]);
            break;

          case "moderation:force-mute":
            if (evt.targetParticipantId === "all" || evt.targetParticipantId === selfId) {
              if (!isHost) {
                mediaRef.current?.setMicrophoneEnabled(false).catch(() => {});
                socket.send({
                  type: "media:state",
                  audioEnabled: false,
                  videoEnabled: mediaRef.current?.videoEnabled || false,
                  screenSharing: mediaRef.current?.screenSharing || false,
                });
                showToast(mtRef.current.micOff);
              }
            }
            if (Array.isArray(evt.participants)) setParticipants(evt.participants);
            break;

          case "moderation:stop-screenshare":
            if (evt.targetParticipantId === selfId) {
              mediaRef.current?.setScreenShareEnabled(false).catch(() => {});
              socket.send({
                type: "media:state",
                audioEnabled: mediaRef.current?.audioEnabled || false,
                videoEnabled: mediaRef.current?.videoEnabled || false,
                screenSharing: false,
              });
            }
            break;

          case "moderation:removed":
            mediaRef.current?.destroy();
            recorderRef.current?.destroy();
            clearMeetRoomSession(meetingCode);
            setTerminalNotice(mtRef.current.removedByHostNotice);
            break;

          case "room:ended":
            mediaRef.current?.destroy();
            recorderRef.current?.destroy();
            clearMeetRoomSession(meetingCode);
            setTerminalNotice(mtRef.current.meetingEndedNotice);
            break;

          case "rtc:signal":
            mediaRef.current?.handleRtcSignal(evt.fromId, evt.signal);
            break;

          case "rtc:peer-left":
            mediaRef.current?.removePeer(evt.participantId);
            break;

          default:
            break;
        }
      },
    });
    socketRef.current = socket;
    socket.connect();

    const media = new MeetMediaController({
      mode: session.mediaMode,
      livekit: session.livekit,
      participantId: selfId,
      socket,
      onStreamsChange: (snap) => setStreams(snap),
      onActiveSpeakerChange: (id) => setActiveSpeakerId(id),
      onAudioPlaybackBlocked: (blocked) => setAudioBlocked(Boolean(blocked)),
      onConnectionStateChange: (state, detail) => {
        setMediaState(state);
        if (state === "connected") {
          setMediaAlert((prev) => (prev?.severity === "error" ? null : prev));
        } else if (state === "failed") {
          setMediaAlert({
            severity: "error",
            message: formatMediaErrorMessage(detail, mtRef.current) || mtRef.current.mediaFailed,
            canRetry: true,
          });
        }
      },
      onError: (classified) => {
        const msg =
          typeof classified === "string"
            ? classified
            : formatMediaErrorMessage(classified, mtRef.current);
        setMediaAlert({
          severity: "error",
          message: msg,
          canRetry: classified?.kind === "server",
        });
      },
    });
    mediaRef.current = media;

    media
      .connect({
        initialAudio: Boolean(session.initialAudio),
        initialVideo: Boolean(session.initialVideo),
      })
      .then(() => {
        socket.send({
          type: "media:state",
          audioEnabled: media.audioEnabled,
          videoEnabled: media.videoEnabled,
          screenSharing: media.screenSharing,
        });
        enumerateAvDevices().then(setDevices);
      })
      .catch(() => {});

    const recorder = new LocalMeetingRecorder({
      onStatusChange: (active) => {
        setIsRecording(active);
        socket.send({ type: "recording:status", active });
      },
      onError: (msg) => showToast(msg),
    });
    recorderRef.current = recorder;

    return () => {
      recorder.destroy();
      media.destroy();
      socket.disconnect();
      recorderRef.current = null;
      mediaRef.current = null;
      socketRef.current = null;
    };
  }, [session, selfId, isHost, meetingCode, showToast]);

  const selfParticipant = useMemo(
    () => participants.find((p) => p.participantId === selfId) || null,
    [participants, selfId]
  );

  const activeRoomParticipants = useMemo(() => {
    const myBreakout = selfParticipant?.breakoutRoomId || null;
    const filtered = participants.filter((p) => (p.breakoutRoomId || null) === myBreakout);
    if (filtered.length === 0 && selfParticipant) return [selfParticipant];
    return filtered;
  }, [participants, selfParticipant]);

  // Persistent remote audio streams
  const remoteAudioTargets = useMemo(() => {
    const list = [];
    for (const p of activeRoomParticipants) {
      if (p.participantId === selfId) continue;
      const remote = streams.remoteStreams?.[p.participantId];
      if (!remote) continue;
      if (remote.cameraStream && remote.cameraStream.getAudioTracks().length > 0) {
        list.push({ key: `cam_aud_${p.participantId}`, stream: remote.cameraStream });
      }
      if (remote.screenStream && remote.screenStream.getAudioTracks().length > 0) {
        list.push({ key: `scr_aud_${p.participantId}`, stream: remote.screenStream });
      }
    }
    return list;
  }, [activeRoomParticipants, selfId, streams.remoteStreams]);

  useEffect(() => {
    mediaRef.current?.syncPeersWithParticipants(activeRoomParticipants);
  }, [activeRoomParticipants]);

  const handleVisibleVideoChange = useCallback((ids) => {
    mediaRef.current?.setVisibleVideoParticipants(ids);
  }, []);

  // ─── Honest Media & Device Actions (Never Fake Active State) ───────────────
  const handleToggleMic = async () => {
    if (micBusy) return;
    const next = !streams.audioEnabled;
    if (next && !isHost && !settings.allowParticipantUnmute) {
      showToast(mt.micBlockedByHost);
      return;
    }
    setMicBusy(true);
    try {
      const enabled = await mediaRef.current?.setMicrophoneEnabled(next);
      setMediaAlert((prev) => (prev?.severity === "error" && !prev?.canRetry ? null : prev));
      socketRef.current?.send({
        type: "media:state",
        audioEnabled: Boolean(enabled),
        videoEnabled: mediaRef.current?.videoEnabled || false,
        screenSharing: mediaRef.current?.screenSharing || false,
      });
      enumerateAvDevices().then(setDevices);
    } catch (err) {
      const classified = classifyMediaError(err, "microphone");
      setMediaAlert({
        severity: "error",
        message: formatMediaErrorMessage(classified, mt),
        canRetry: classified.code === "MEDIA_NOT_CONNECTED",
      });
    } finally {
      setMicBusy(false);
    }
  };

  const handleToggleCam = async () => {
    if (camBusy) return;
    const next = !streams.videoEnabled;
    if (next && !isHost && !settings.allowParticipantCamera) {
      showToast(mt.camBlockedByHost);
      return;
    }
    setCamBusy(true);
    try {
      const enabled = await mediaRef.current?.setCameraEnabled(next);
      setMediaAlert((prev) => (prev?.severity === "error" && !prev?.canRetry ? null : prev));
      socketRef.current?.send({
        type: "media:state",
        audioEnabled: mediaRef.current?.audioEnabled || false,
        videoEnabled: Boolean(enabled),
        screenSharing: mediaRef.current?.screenSharing || false,
      });
      enumerateAvDevices().then(setDevices);
    } catch (err) {
      const classified = classifyMediaError(err, "camera");
      setMediaAlert({
        severity: "error",
        message: formatMediaErrorMessage(classified, mt),
        canRetry: classified.code === "MEDIA_NOT_CONNECTED",
      });
    } finally {
      setCamBusy(false);
    }
  };

  const handleSwitchCamera = async () => {
    try {
      await mediaRef.current?.switchCameraFacing();
    } catch (err) {
      const classified = classifyMediaError(err, "camera");
      setMediaAlert({
        severity: "error",
        message: formatMediaErrorMessage(classified, mt),
        canRetry: false,
      });
    }
  };

  const handleToggleScreenShare = async () => {
    const next = !streams.screenSharing;
    if (next) {
      if (!isHost && !settings.allowParticipantScreenShare) {
        showToast(mt.screenBlockedByHost);
        return;
      }
      if (!capabilities.hasDisplayMedia) {
        showToast(mt.screenShareUnsupported);
        return;
      }
    }
    try {
      const active = await mediaRef.current?.setScreenShareEnabled(next);
      socketRef.current?.send({
        type: "media:state",
        audioEnabled: mediaRef.current?.audioEnabled || false,
        videoEnabled: mediaRef.current?.videoEnabled || false,
        screenSharing: Boolean(active),
      });
    } catch (err) {
      if (err?.message === "SCREEN_SHARE_UNSUPPORTED") {
        showToast(mt.screenShareUnsupported);
      } else if (err?.message === "MEDIA_NOT_CONNECTED") {
        setMediaAlert({
          severity: "error",
          message: mt.mediaNotConnectedError,
          canRetry: true,
        });
      } else if (err?.name !== "NotAllowedError") {
        showToast(err?.message || "Screen sharing failed.");
      }
    }
  };

  const handleRetryMedia = async () => {
    setMediaAlert(null);
    await mediaRef.current?.retryConnect();
  };

  const handleToggleRecord = async () => {
    if (isRecording) {
      recorderRef.current?.stop();
      return;
    }
    if (!isLocalRecordingSupported()) {
      showToast(mt.recordingUnsupported);
      return;
    }
    showToast(mt.localRecordingNotice);
    try {
      await recorderRef.current?.start({
        fallbackStream: streams.localStream,
        title: meetingMeta?.title || "DAR-AL-TAWHID-MEET",
      });
    } catch (err) {
      if (err?.name !== "NotAllowedError") {
        showToast(mt.recordingUnsupported);
      }
    }
  };

  const handleToggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      roomContainerRef.current?.requestFullscreen?.().catch(() => {});
    }
  };

  const handleLeave = () => {
    recorderRef.current?.destroy();
    mediaRef.current?.destroy();
    socketRef.current?.disconnect();
    clearMeetRoomSession(meetingCode);
    navigate("/meet");
  };

  const handleEndForAll = async () => {
    try {
      await meetApi.endMeeting(meetingCode, session.wsToken);
    } catch {}
    handleLeave();
  };

  // Host actions
  const handleUpdateSettings = async (patch) => {
    try {
      const res = await meetApi.updateSettings(meetingCode, { settings: patch }, session.wsToken);
      if (res?.meeting?.settings) setSettings(res.meeting.settings);
    } catch (err) {
      showToast(err?.message || "Failed to update settings.");
    }
  };

  const handleRenameMeeting = async (newTitle) => {
    try {
      const res = await meetApi.updateSettings(meetingCode, { title: newTitle }, session.wsToken);
      if (res?.meeting) setMeetingMeta(res.meeting);
    } catch (err) {
      showToast(err?.message || "Failed to rename meeting.");
    }
  };

  const handleRegeneratePasscode = async () => {
    try {
      const res = await meetApi.regeneratePasscode(meetingCode, session.wsToken);
      if (res?.passcode) {
        setCurrentPasscode(res.passcode);
        showToast(mt.newPasscodeGenerated);
      }
    } catch (err) {
      showToast(err?.message || "Failed to regenerate passcode.");
    }
  };

  const handleWaitingDecision = async (requestId, decision) => {
    try {
      await meetApi.decideWaitingRequest(meetingCode, requestId, decision, session.wsToken);
    } catch (err) {
      showToast(err?.message || "Decision failed.");
    }
  };

  const handleModerate = async (action, targetParticipantId) => {
    try {
      await meetApi.moderate(meetingCode, action, targetParticipantId, session.wsToken);
    } catch (err) {
      showToast(err?.message || "Moderation failed.");
    }
  };

  const handleCopyInvite = async () => {
    const url = `${window.location.origin}/meet/join?code=${encodeURIComponent(meetingCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {}
  };

  const anyoneRecording = participants.some((p) => p.recordingActive) || isRecording;
  const activeBreakoutName = selfParticipant?.breakoutRoomId
    ? breakoutRooms.find((r) => r.id === selfParticipant.breakoutRoomId)?.name
    : null;

  // Honest combined connection status (NEVER claims Connected if media server failed!)
  const overallStatus = useMemo(() => {
    if (mediaState === "failed" || mediaState === "disconnected") {
      return { tone: "error", label: mt.mediaFailed };
    }
    if (wsStatus !== "connected" || mediaState === "connecting" || mediaState === "reconnecting") {
      return {
        tone: "warn",
        label: mediaState === "connecting" ? mt.mediaConnecting : mt.connectionReconnecting,
      };
    }
    return {
      tone: "ok",
      label:
        streams.mode === "livekit-sfu" ? mt.mediaSfuActive : mt.connectionConnected,
    };
  }, [wsStatus, mediaState, streams.mode, mt]);

  if (bootLoading) {
    return (
      <div className="fixed inset-0 z-[60] h-[100dvh] bg-[#090F1A] text-white flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-[#0891B2] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (terminalNotice) {
    return (
      <div
        dir="rtl"
        style={{ fontFamily, lineHeight: 1.5 }}
        className="fixed inset-0 z-[60] h-[100dvh] bg-[#090F1A] text-white flex items-center justify-center p-6"
      >
        <div className="max-w-md w-full rounded-xl bg-[#0F172A] border border-slate-800 p-6 text-center space-y-4">
          <AlertTriangle className="w-10 h-10 mx-auto text-amber-400" />
          <h1 className="text-lg font-bold">{meetingMeta?.title || mt.brandTitle}</h1>
          <p className="text-sm text-slate-300">{terminalNotice}</p>
          <button
            type="button"
            onClick={() => navigate("/meet")}
            className="px-5 py-2.5 rounded-lg bg-[#155E75] hover:bg-[#0E7490] text-white text-sm font-bold"
          >
            {mt.backToMeet}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={roomContainerRef}
      dir="rtl"
      style={{ fontFamily, lineHeight: 1.4 }}
      className="fixed inset-0 z-[60] h-[100dvh] safe-area-top safe-area-bottom flex flex-col bg-[#090F1A] text-white overflow-hidden"
    >
      {/* Persistent Remote Audio Layer */}
      {remoteAudioTargets.map((item) => (
        <PersistentAudioElement
          key={item.key}
          stream={item.stream}
          volume={volume}
          sinkId={selectedAudioOut}
          unlockTick={audioUnlockTick}
          onAutoplayBlocked={handleAutoplayBlocked}
        />
      ))}

      {/* Top Room Header Bar */}
      <header className="bg-[#0F172A] border-b border-slate-800/90 px-3 sm:px-5 py-2.5 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#155E75] flex items-center justify-center shrink-0">
            <Shield className="w-4 h-4 text-[#A5F3FC]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-xs sm:text-sm font-bold truncate text-white">
                {meetingMeta?.title || mt.brandTitle}
              </h1>
              {settings.isLocked && (
                <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" title={mt.lockMeeting} />
              )}
              {activeBreakoutName && (
                <span className="text-[11px] text-[#A5F3FC] flex items-center gap-1 shrink-0">
                  <LayoutGrid className="w-3 h-3" />
                  {activeBreakoutName}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <button
                type="button"
                onClick={handleCopyInvite}
                className="font-mono tabular-nums hover:text-[#A5F3FC] flex items-center gap-1 transition-colors"
              >
                <span dir="ltr">{formatCode(meetingCode)}</span>
                {copiedCode ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
              </button>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <Clock className="w-3 h-3" />
                {formatDuration(elapsedSec)}
              </span>
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              <span className="hidden sm:inline text-[#A5F3FC] font-medium">
                {isHost ? mt.roleHost : mt.roleParticipant}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {audioBlocked && (
            <button
              type="button"
              onClick={handleUnlockAudio}
              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>{mt.unlockAudioBtn}</span>
            </button>
          )}

          {anyoneRecording && (
            <span className="text-red-400 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap">
              <Circle className="w-2.5 h-2.5 fill-red-500 text-red-500 animate-pulse" />
              <span className="hidden md:inline">{mt.recordingInProgressBanner}</span>
              <span className="md:hidden">REC</span>
            </span>
          )}

          {/* Honest Live Connection Indicator (Combines Signaling + Media Server) */}
          <div
            className={`flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${
              overallStatus.tone === "ok"
                ? "text-emerald-400"
                : overallStatus.tone === "error"
                ? "text-red-400"
                : "text-amber-300"
            }`}
          >
            {overallStatus.tone === "error" ? (
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Wifi className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="hidden sm:inline">{overallStatus.label}</span>
          </div>
        </div>
      </header>

      {/* Persistent Actionable Media / Permission Error Banner */}
      {mediaAlert && (
        <div
          className={`px-4 py-2.5 border-b flex items-center justify-between gap-3 text-xs shrink-0 ${
            mediaAlert.severity === "error"
              ? "bg-red-950/90 border-red-800/80 text-red-100"
              : "bg-amber-950/80 border-amber-800/70 text-amber-100"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="leading-snug">{mediaAlert.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {mediaAlert.canRetry && (
              <button
                type="button"
                onClick={handleRetryMedia}
                className="px-2.5 py-1 rounded-md bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{mt.retryConnection}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setMediaAlert(null)}
              aria-label={mt.dismiss}
              className="p-1 rounded hover:bg-white/10"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Brief Informational Toast */}
      {toastMsg && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-slate-900/95 border border-[#0891B2] text-xs font-semibold text-cyan-100 shadow-xl max-w-[90vw] text-center">
          {toastMsg}
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {activePanel === "whiteboard" ? (
          <div className="flex-1 p-2 sm:p-3 min-h-0 flex flex-col">
            <WhiteboardPanel
              ops={whiteboardOps}
              isHost={isHost}
              canEdit={isHost || settings.allowWhiteboardEdit}
              mt={mt}
              onSendOp={(op) => socketRef.current?.send({ type: "wb:op", op })}
              onUndo={() => socketRef.current?.send({ type: "wb:undo" })}
              onRedo={() => socketRef.current?.send({ type: "wb:redo" })}
              onClear={() => socketRef.current?.send({ type: "wb:clear" })}
              onClose={() => setActivePanel(null)}
            />
          </div>
        ) : (
          <VideoStage
            participants={activeRoomParticipants}
            selfId={selfId}
            localStream={streams.localStream}
            screenStream={streams.screenStream}
            remoteStreams={streams.remoteStreams}
            activeSpeakerId={activeSpeakerId}
            mediaConnected={mediaState === "connected"}
            reactions={reactions}
            mt={mt}
            onVisibleParticipantIdsChange={handleVisibleVideoChange}
          />
        )}

        {/* Side Drawer */}
        {activePanel && activePanel !== "whiteboard" && (
          <aside className="absolute inset-0 sm:static sm:inset-auto sm:w-[360px] sm:shrink-0 z-30 border-r border-slate-800 bg-[#0F172A]">
            {activePanel === "chat" && (
              <ChatAndQaPanel
                meetingCode={meetingCode}
                wsToken={session.wsToken}
                selfId={selfId}
                isHost={isHost}
                settings={settings}
                participants={participants}
                chat={chat}
                polls={polls}
                qa={qa}
                targetLang={targetLang}
                mt={mt}
                onSendChat={(payload) => socketRef.current?.send({ type: "chat:send", ...payload })}
                onDeleteChat={(messageId) =>
                  socketRef.current?.send({ type: "chat:delete", messageId })
                }
                onCreatePoll={(question, options) =>
                  socketRef.current?.send({ type: "poll:create", question, options })
                }
                onVotePoll={(pollId, optionId) =>
                  socketRef.current?.send({ type: "poll:vote", pollId, optionId })
                }
                onClosePoll={(pollId) => socketRef.current?.send({ type: "poll:close", pollId })}
                onAskQa={(question) => socketRef.current?.send({ type: "qa:ask", question })}
                onAnswerQa={(qaId, answer) =>
                  socketRef.current?.send({ type: "qa:answer", qaId, answer })
                }
                onUpvoteQa={(qaId) => socketRef.current?.send({ type: "qa:upvote", qaId })}
                onClose={() => setActivePanel(null)}
              />
            )}

            {activePanel === "participants" && (
              <ParticipantsPanel
                participants={participants}
                selfId={selfId}
                isHost={isHost}
                breakoutRooms={breakoutRooms}
                mt={mt}
                onMuteParticipant={(pid) => handleModerate("mute", pid)}
                onStopParticipantScreenShare={(pid) => handleModerate("stop_screenshare", pid)}
                onRemoveParticipant={(pid) => handleModerate("remove", pid)}
                onMuteAll={() => handleModerate("mute_all")}
                onClose={() => setActivePanel(null)}
              />
            )}

            {activePanel === "host" && isHost && (
              <HostControlDrawer
                meetingCode={meetingCode}
                meetingTitle={meetingMeta?.title || ""}
                settings={settings}
                waitingQueue={waitingQueue}
                currentPasscode={currentPasscode}
                mt={mt}
                onUpdateSettings={handleUpdateSettings}
                onRenameMeeting={handleRenameMeeting}
                onRegeneratePasscode={handleRegeneratePasscode}
                onMuteAll={() => handleModerate("mute_all")}
                onWaitingDecision={handleWaitingDecision}
                onEndForEveryone={handleEndForAll}
                onClose={() => setActivePanel(null)}
              />
            )}

            {activePanel === "breakout" && (
              <BreakoutRoomsPanel
                isHost={isHost}
                selfParticipant={selfParticipant}
                participants={participants}
                breakoutRooms={breakoutRooms}
                mt={mt}
                onConfigureRooms={(rooms, openNow) =>
                  socketRef.current?.send({ type: "breakout:configure", rooms, openNow })
                }
                onJoinBreakout={(breakoutRoomId) =>
                  socketRef.current?.send({ type: "breakout:join", breakoutRoomId })
                }
                onCloseRooms={() => socketRef.current?.send({ type: "breakout:close" })}
                onClose={() => setActivePanel(null)}
              />
            )}

            {activePanel === "translation" && (
              <LiveTranslationPanel
                lang={lang}
                setLang={setLang}
                languages={languages}
                targetLang={targetLang}
                setTargetLang={setTargetLang}
                captions={captions}
                chat={chat}
                wsToken={session.wsToken}
                mt={mt}
                onBroadcastCaption={(text, sourceLang) =>
                  socketRef.current?.send({ type: "caption:broadcast", text, sourceLang })
                }
                onClose={() => setActivePanel(null)}
              />
            )}
          </aside>
        )}
      </div>

      {/* Bottom Meeting Toolbar */}
      <MeetingToolbar
        isHost={isHost}
        audioEnabled={streams.audioEnabled}
        videoEnabled={streams.videoEnabled}
        screenSharing={streams.screenSharing}
        micBusy={micBusy}
        camBusy={camBusy}
        micLevel={micLevel}
        mediaConnected={mediaState === "connected"}
        handRaised={Boolean(selfParticipant?.handRaised)}
        isRecording={isRecording}
        isFullscreen={isFullscreen}
        activePanel={activePanel}
        unreadChatCount={unreadChatCount}
        participantsCount={participants.length}
        waitingCount={waitingQueue.length}
        capabilities={capabilities}
        devices={devices}
        selectedAudioIn={selectedAudioIn}
        selectedAudioOut={selectedAudioOut}
        selectedVideoIn={selectedVideoIn}
        videoQuality={videoQuality}
        volume={volume}
        mt={mt}
        onToggleMic={handleToggleMic}
        onToggleCam={handleToggleCam}
        onSwitchCamera={handleSwitchCamera}
        onToggleScreenShare={handleToggleScreenShare}
        onTogglePanel={(panel) => {
          setActivePanel((cur) => (cur === panel ? null : panel));
          if (panel === "chat") setUnreadChatCount(0);
        }}
        onToggleHand={() => socketRef.current?.send({ type: "hand:toggle" })}
        onSendReaction={(emoji) => socketRef.current?.send({ type: "reaction:send", emoji })}
        onToggleRecord={handleToggleRecord}
        onToggleFullscreen={handleToggleFullscreen}
        onSelectDevice={(kind, id) => {
          if (kind === "audioinput") setSelectedAudioIn(id);
          if (kind === "videoinput") setSelectedVideoIn(id);
          mediaRef.current?.selectDevice(kind, id).catch(() => {});
        }}
        onSelectAudioOutput={(id) => {
          setSelectedAudioOut(id);
          mediaRef.current?.selectDevice("audiooutput", id).catch(() => {});
        }}
        onChangeVideoQuality={(q) => {
          setVideoQuality(q);
          mediaRef.current?.setVideoQuality(q).catch(() => {});
        }}
        onChangeVolume={(v) => setVolume(v)}
        onLeave={handleLeave}
        onEndForAll={handleEndForAll}
      />
    </div>
  );
}
