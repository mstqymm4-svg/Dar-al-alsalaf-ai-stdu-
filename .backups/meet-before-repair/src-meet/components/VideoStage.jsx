import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Mic,
  MicOff,
  VideoOff,
  Pin,
  PinOff,
  EyeOff,
  Eye,
  Hand,
  MonitorUp,
  Circle,
  ChevronLeft,
  ChevronRight,
  Crown,
  Wifi,
} from "lucide-react";

function MediaStreamVideo({ stream, muted = false, mirror = false, volume = 1, sinkId = "", className = "" }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== (stream || null)) {
      el.srcObject = stream || null;
    }
  }, [stream]);

  useEffect(() => {
    const el = ref.current;
    if (!el || muted) return;
    try {
      el.volume = Math.max(0, Math.min(1, volume));
    } catch {}
  }, [volume, muted]);

  useEffect(() => {
    const el = ref.current;
    if (!el || muted || !sinkId || typeof el.setSinkId !== "function") return;
    el.setSinkId(sinkId).catch(() => {});
  }, [sinkId, muted]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={muted}
      className={`${className} ${mirror ? "scale-x-[-1]" : ""}`}
    />
  );
}

function HiddenAudioPlayer({ stream, volume = 1, sinkId = "" }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== (stream || null)) {
      el.srcObject = stream || null;
    }
  }, [stream]);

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

function getInitials(name) {
  const parts = String(name || "?").trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return String(name || "?").slice(0, 2).toUpperCase();
}

export default function VideoStage({
  participants,
  selfId,
  localStream,
  screenStream,
  remoteStreams,
  activeSpeakerId,
  reactions,
  volume,
  audioOutputDeviceId,
  mt,
  onVisibleParticipantIdsChange,
}) {
  const [pinnedId, setPinnedId] = useState(null);
  const [hiddenIds, setHiddenIds] = useState([]);
  const [page, setPage] = useState(0);
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.innerWidth < 768
  );

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const pageSize = isMobile ? 4 : 9;

  // Identify active screen share (prefer local if self is sharing, else first remote screen share)
  const activeScreenShare = useMemo(() => {
    if (screenStream && screenStream.getVideoTracks().length > 0) {
      const me = participants.find((p) => p.participantId === selfId);
      return {
        participantId: selfId,
        displayName: me?.displayName || "You",
        stream: screenStream,
        isSelf: true,
      };
    }
    for (const p of participants) {
      if (p.participantId === selfId) continue;
      const remote = remoteStreams?.[p.participantId];
      if (remote?.screenStream && remote.screenStream.getVideoTracks().length > 0) {
        return {
          participantId: p.participantId,
          displayName: p.displayName,
          stream: remote.screenStream,
          isSelf: false,
        };
      }
    }
    return null;
  }, [screenStream, participants, selfId, remoteStreams]);

  const visiblePool = useMemo(() => {
    const hiddenSet = new Set(hiddenIds);
    const filtered = participants.filter((p) => !hiddenSet.has(p.participantId));
    return filtered.sort((a, b) => {
      if (a.participantId === pinnedId) return -1;
      if (b.participantId === pinnedId) return 1;
      if (a.participantId === activeSpeakerId) return -1;
      if (b.participantId === activeSpeakerId) return 1;
      if (a.role === "host" && b.role !== "host") return -1;
      if (b.role === "host" && a.role !== "host") return 1;
      if (a.participantId === selfId) return -1;
      if (b.participantId === selfId) return 1;
      return 0;
    });
  }, [participants, hiddenIds, pinnedId, activeSpeakerId, selfId]);

  const totalPages = Math.max(1, Math.ceil(visiblePool.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);

  const pagedParticipants = useMemo(() => {
    const start = safePage * pageSize;
    return visiblePool.slice(start, start + pageSize);
  }, [visiblePool, safePage, pageSize]);

  // Notify media controller of visible video IDs for LiveKit SFU selective subscription
  useEffect(() => {
    const ids = pagedParticipants.map((p) => p.participantId);
    if (pinnedId && !ids.includes(pinnedId)) ids.push(pinnedId);
    if (activeSpeakerId && !ids.includes(activeSpeakerId)) ids.push(activeSpeakerId);
    onVisibleParticipantIdsChange?.(ids);
  }, [pagedParticipants, pinnedId, activeSpeakerId, onVisibleParticipantIdsChange]);

  const gridColsClass = useMemo(() => {
    const count = pagedParticipants.length;
    if (activeScreenShare) return "grid-cols-2 sm:grid-cols-4 lg:grid-cols-6";
    if (count <= 1) return "grid-cols-1 max-w-4xl mx-auto";
    if (count === 2) return "grid-cols-1 sm:grid-cols-2";
    if (count <= 4) return "grid-cols-2";
    if (count <= 6) return "grid-cols-2 sm:grid-cols-3";
    return "grid-cols-2 sm:grid-cols-3";
  }, [pagedParticipants.length, activeScreenShare]);

  const toggleHide = (pid) => {
    setHiddenIds((prev) => (prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid]));
    if (pinnedId === pid) setPinnedId(null);
  };

  // Remote audio players for participants NOT on the current gallery page so everyone's voice is still heard!
  const pagedIdsSet = new Set(pagedParticipants.map((p) => p.participantId));
  const offPageAudioStreams = participants.filter(
    (p) =>
      p.participantId !== selfId &&
      !pagedIdsSet.has(p.participantId) &&
      remoteStreams?.[p.participantId]?.cameraStream
  );

  return (
    <div className="relative flex-1 flex flex-col min-h-0 bg-[#0B1320] overflow-hidden p-2 sm:p-3 gap-2.5">
      {/* Off-page audio streams so audio never drops on paginated large rooms */}
      {offPageAudioStreams.map((p) => (
        <HiddenAudioPlayer
          key={`aud_${p.participantId}`}
          stream={remoteStreams[p.participantId].cameraStream}
          volume={volume}
          sinkId={audioOutputDeviceId}
        />
      ))}

      {/* Floating Reactions Overlay */}
      {reactions.length > 0 && (
        <div className="pointer-events-none absolute top-4 left-4 z-30 flex flex-col gap-1.5">
          {reactions.slice(-5).map((rx) => (
            <div
              key={rx.id}
              className="px-3 py-1.5 rounded-full bg-slate-900/85 border border-slate-700 text-white text-xs font-medium flex items-center gap-2 shadow-lg animate-bounce"
            >
              <span className="text-base">{rx.emoji}</span>
              <span className="truncate max-w-[140px]">{rx.displayName}</span>
            </div>
          ))}
        </div>
      )}

      {/* Restore Hidden Tiles Pill */}
      {hiddenIds.length > 0 && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setHiddenIds([])}
            className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[#A5F3FC] text-xs font-semibold flex items-center gap-1.5 border border-slate-700"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>
              {mt.showHidden} ({hiddenIds.length})
            </span>
          </button>
        </div>
      )}

      {/* Active Screen Share Stage */}
      {activeScreenShare && (
        <div className="relative flex-[2.2] min-h-[220px] rounded-2xl overflow-hidden bg-black border border-[#0891B2]/60 shadow-lg flex items-center justify-center">
          <MediaStreamVideo
            stream={activeScreenShare.stream}
            muted={activeScreenShare.isSelf}
            volume={volume}
            sinkId={audioOutputDeviceId}
            className="w-full h-full object-contain"
          />
          <div className="absolute top-3 right-3 px-3 py-1.5 rounded-lg bg-slate-950/80 border border-slate-700 text-white text-xs font-semibold flex items-center gap-2">
            <MonitorUp className="w-4 h-4 text-[#A5F3FC]" />
            <span>
              {mt.screenShare}: {activeScreenShare.displayName}
            </span>
          </div>
        </div>
      )}

      {/* Paginated Participant Video Grid */}
      <div
        className={`grid ${gridColsClass} gap-2.5 w-full ${
          activeScreenShare ? "flex-none max-h-[160px] overflow-y-auto" : "flex-1 min-h-0"
        } auto-rows-fr`}
      >
        {pagedParticipants.map((p) => {
          const isSelf = p.participantId === selfId;
          const stream = isSelf ? localStream : remoteStreams?.[p.participantId]?.cameraStream || null;
          const hasLiveVideo =
            Boolean(stream) &&
            stream.getVideoTracks().some((t) => t.readyState === "live" && t.enabled) &&
            (isSelf ? p.videoEnabled : true);
          const isSpeaking = activeSpeakerId === p.participantId;
          const isPinned = pinnedId === p.participantId;

          return (
            <div
              key={p.participantId}
              className={`group relative rounded-2xl overflow-hidden bg-slate-900 border transition-all flex items-center justify-center min-h-[120px] ${
                isSpeaking
                  ? "border-[#A5F3FC] ring-2 ring-[#0891B2]/60"
                  : isPinned
                  ? "border-[#0891B2]"
                  : "border-slate-800"
              }`}
            >
              {stream && hasLiveVideo ? (
                <MediaStreamVideo
                  stream={stream}
                  muted={isSelf}
                  mirror={isSelf}
                  volume={volume}
                  sinkId={audioOutputDeviceId}
                  className="w-full h-full object-cover"
                />
              ) : (
                <>
                  {/* Keep remote audio playing even if remote video is off */}
                  {!isSelf && stream && (
                    <HiddenAudioPlayer stream={stream} volume={volume} sinkId={audioOutputDeviceId} />
                  )}
                  <div className="flex flex-col items-center justify-center gap-2 p-4 text-center">
                    <div
                      className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center text-lg sm:text-xl font-bold border-2 ${
                        p.role === "host"
                          ? "bg-[#155E75] text-white border-[#A5F3FC]"
                          : "bg-slate-800 text-[#A5F3FC] border-slate-700"
                      }`}
                    >
                      {getInitials(p.displayName)}
                    </div>
                    <span className="text-[11px] text-slate-400 flex items-center gap-1">
                      <VideoOff className="w-3 h-3" />
                      {mt.cameraOff}
                    </span>
                  </div>
                </>
              )}

              {/* Top-Right Status Badges */}
              <div className="absolute top-2 right-2 flex items-center gap-1.5">
                {p.handRaised && (
                  <span className="px-2 py-0.5 rounded-md bg-amber-500 text-slate-950 text-[11px] font-bold flex items-center gap-1 shadow">
                    <Hand className="w-3 h-3" />
                  </span>
                )}
                {p.recordingActive && (
                  <span
                    title={mt.recordingInProgressBanner}
                    className="px-2 py-0.5 rounded-md bg-red-600/90 text-white text-[10px] font-bold flex items-center gap-1"
                  >
                    <Circle className="w-2.5 h-2.5 fill-current animate-pulse" />
                    REC
                  </span>
                )}
              </div>

              {/* Top-Left Pin / Hide Controls (hover/focus) */}
              <div className="absolute top-2 left-2 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                <button
                  type="button"
                  onClick={() => setPinnedId(isPinned ? null : p.participantId)}
                  title={isPinned ? mt.unpinParticipant : mt.pinParticipant}
                  className="p-1.5 rounded-lg bg-slate-950/75 hover:bg-slate-900 text-white border border-slate-700/80"
                >
                  {isPinned ? <PinOff className="w-3.5 h-3.5 text-[#A5F3FC]" /> : <Pin className="w-3.5 h-3.5" />}
                </button>
                {!isSelf && (
                  <button
                    type="button"
                    onClick={() => toggleHide(p.participantId)}
                    title={mt.hideLocally}
                    className="p-1.5 rounded-lg bg-slate-950/75 hover:bg-slate-900 text-white border border-slate-700/80"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Bottom Nameplate & Mic Status */}
              <div className="absolute bottom-2 inset-x-2 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-950/75 backdrop-blur-sm border border-slate-800/80">
                <div className="flex items-center gap-1.5 min-w-0">
                  {p.role === "host" && <Crown className="w-3.5 h-3.5 text-[#A5F3FC] shrink-0" />}
                  <span className="text-xs font-semibold text-white truncate">
                    {p.displayName}
                    {isSelf ? " (•)" : ""}
                  </span>
                  {p.isGuest && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
                      {mt.guestTag}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <Wifi
                    className={`w-3 h-3 ${
                      p.connectionQuality === "poor"
                        ? "text-red-400"
                        : p.connectionQuality === "good"
                        ? "text-amber-400"
                        : "text-emerald-400"
                    }`}
                  />
                  {p.audioEnabled ? (
                    <Mic className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <MicOff className="w-3.5 h-3.5 text-red-400" />
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Gallery Pagination Controls for Large Meetings */}
      {totalPages > 1 && (
        <div
          dir="ltr"
          className="flex items-center justify-center gap-3 pt-1 text-xs text-slate-300"
        >
          <button
            type="button"
            disabled={safePage === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 flex items-center gap-1"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>{mt.prevPage}</span>
          </button>
          <span className="font-mono">
            {mt.pageLabel} {safePage + 1} / {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages - 1}
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 flex items-center gap-1"
          >
            <span>{mt.nextPage}</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
