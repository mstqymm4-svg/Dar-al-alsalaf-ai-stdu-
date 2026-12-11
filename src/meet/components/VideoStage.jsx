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
  Loader2,
} from "lucide-react";

function MediaStreamVideo({ stream, mirror = false, className = "" }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== (stream || null)) {
      el.srcObject = stream || null;
    }
    if (stream) {
      el.play?.().catch(() => {});
    }
  }, [stream]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={`${className} ${mirror ? "scale-x-[-1]" : ""}`}
    />
  );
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
  mediaConnected = true,
  reactions,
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

  const activeScreenShare = useMemo(() => {
    if (screenStream && screenStream.getVideoTracks().some((t) => t.readyState === "live")) {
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
      if (
        remote?.screenStream &&
        remote.screenStream.getVideoTracks().some((t) => t.readyState === "live")
      ) {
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
    return "grid-cols-2 sm:grid-cols-3";
  }, [pagedParticipants.length, activeScreenShare]);

  const toggleHide = (pid) => {
    setHiddenIds((prev) => (prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid]));
    if (pinnedId === pid) setPinnedId(null);
  };

  return (
    <div
      style={{ lineHeight: 1.35 }}
      className="relative flex-1 flex flex-col min-h-0 bg-[#090F1A] overflow-hidden p-2.5 sm:p-4 gap-3"
    >
      {/* Floating Reactions Overlay */}
      {reactions.length > 0 && (
        <div className="pointer-events-none absolute top-4 left-4 z-30 flex flex-col gap-1.5">
          {reactions.slice(-5).map((rx) => (
            <div
              key={rx.id}
              className="px-3 py-1.5 rounded-lg bg-slate-900/90 border border-slate-700 text-white text-xs font-medium flex items-center gap-2 shadow-lg"
            >
              <span className="text-base">{rx.emoji}</span>
              <span className="truncate max-w-[140px]">{rx.displayName}</span>
            </div>
          ))}
        </div>
      )}

      {/* Restore Hidden Tiles Control */}
      {hiddenIds.length > 0 && (
        <div className="flex justify-center shrink-0">
          <button
            type="button"
            onClick={() => setHiddenIds([])}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[#A5F3FC] text-xs font-semibold flex items-center gap-1.5 border border-slate-700"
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
        <div className="relative flex-[2.3] min-h-[200px] rounded-xl overflow-hidden bg-black border border-[#0891B2]/60 flex items-center justify-center">
          <MediaStreamVideo
            stream={activeScreenShare.stream}
            className="w-full h-full object-contain"
          />
          <div className="absolute top-3 right-3 px-3 py-1.5 rounded-lg bg-slate-950/85 border border-slate-700 text-white text-xs font-semibold flex items-center gap-2">
            <MonitorUp className="w-4 h-4 text-[#A5F3FC]" />
            <span className="truncate max-w-[220px]">
              {mt.screenShare}: {activeScreenShare.displayName}
            </span>
          </div>
        </div>
      )}

      {/* Connecting Placeholder */}
      {pagedParticipants.length === 0 ? (
        <div className="flex-1 min-h-0 flex items-center justify-center">
          <div className="rounded-xl bg-[#0F172A] border border-slate-800 px-8 py-8 flex flex-col items-center gap-3 text-slate-300">
            <Loader2 className="w-7 h-7 text-[#0891B2] animate-spin" />
            <span className="text-xs font-semibold">{mt.connectionReconnecting}</span>
          </div>
        </div>
      ) : (
        <div
          className={`grid ${gridColsClass} gap-2.5 sm:gap-3 w-full ${
            activeScreenShare
              ? "flex-none max-h-[140px] sm:max-h-[164px] overflow-y-auto"
              : "flex-1 min-h-0 overflow-y-auto"
          } auto-rows-fr`}
        >
          {pagedParticipants.map((p) => {
            const isSelf = p.participantId === selfId;
            const stream = isSelf ? localStream : remoteStreams?.[p.participantId]?.cameraStream || null;
            const hasLiveVideo =
              Boolean(stream) &&
              stream.getVideoTracks().some((t) => t.readyState === "live" && t.enabled) &&
              p.videoEnabled !== false;
            const isSpeaking = activeSpeakerId === p.participantId;
            const isPinned = pinnedId === p.participantId;
            const micActive = isSelf ? Boolean(p.audioEnabled && mediaConnected) : Boolean(p.audioEnabled);

            return (
              <div
                key={p.participantId}
                className={`group relative rounded-xl overflow-hidden bg-[#0F172A] border transition-colors flex items-center justify-center min-h-[120px] ${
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
                    mirror={isSelf}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center gap-2.5 p-4 text-center">
                    <div
                      className={`w-14 h-14 sm:w-18 sm:h-18 rounded-full flex items-center justify-center text-base sm:text-xl font-bold border-2 ${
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
                )}

                {/* Top-Right Hand / Recording Indicators */}
                <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                  {p.handRaised && (
                    <span className="p-1.5 rounded-lg bg-amber-500 text-slate-950 shadow">
                      <Hand className="w-3.5 h-3.5" />
                    </span>
                  )}
                  {p.recordingActive && (
                    <span
                      title={mt.recordingInProgressBanner}
                      className="px-2 py-0.5 rounded-md bg-red-600/90 text-white text-[10px] font-bold flex items-center gap-1"
                    >
                      <Circle className="w-2 h-2 fill-current animate-pulse" />
                      REC
                    </span>
                  )}
                </div>

                {/* Top-Left Pin / Hide Controls */}
                <div className="absolute top-2.5 left-2.5 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => setPinnedId(isPinned ? null : p.participantId)}
                    title={isPinned ? mt.unpinParticipant : mt.pinParticipant}
                    className="p-1.5 rounded-lg bg-slate-950/80 hover:bg-slate-900 text-white border border-slate-700/80"
                  >
                    {isPinned ? (
                      <PinOff className="w-3.5 h-3.5 text-[#A5F3FC]" />
                    ) : (
                      <Pin className="w-3.5 h-3.5" />
                    )}
                  </button>
                  {!isSelf && (
                    <button
                      type="button"
                      onClick={() => toggleHide(p.participantId)}
                      title={mt.hideLocally}
                      className="p-1.5 rounded-lg bg-slate-950/80 hover:bg-slate-900 text-white border border-slate-700/80"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Measured Contrast Scrim + Nameplate */}
                <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent pt-6 pb-2.5 px-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {p.role === "host" && (
                      <Crown className="w-3.5 h-3.5 text-[#A5F3FC] shrink-0" title={mt.roleHost} />
                    )}
                    <span className="text-xs font-semibold text-white truncate">
                      {p.displayName}
                    </span>
                    {p.isGuest && (
                      <span className="text-[11px] text-slate-300 shrink-0">· {mt.guestTag}</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {micActive ? (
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
      )}

      {/* Gallery Pagination Controls */}
      {totalPages > 1 && (
        <div
          dir="ltr"
          className="flex items-center justify-center gap-3 pt-1 text-xs text-slate-300 shrink-0"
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
          <span className="font-mono tabular-nums">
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
