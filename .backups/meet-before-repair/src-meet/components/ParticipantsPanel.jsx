import React, { useMemo, useState } from "react";
import {
  Users,
  Search,
  Mic,
  MicOff,
  Video,
  VideoOff,
  Hand,
  Crown,
  MonitorOff,
  UserMinus,
  Wifi,
  X,
} from "lucide-react";

export default function ParticipantsPanel({
  participants,
  selfId,
  isHost,
  breakoutRooms,
  mt,
  onMuteParticipant,
  onStopParticipantScreenShare,
  onRemoveParticipant,
  onMuteAll,
  onClose,
}) {
  const [query, setQuery] = useState("");

  const breakoutNameMap = useMemo(() => {
    const map = {};
    for (const r of breakoutRooms || []) {
      map[r.id] = r.name;
    }
    return map;
  }, [breakoutRooms]);

  const sortedAndFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...participants]
      .filter((p) => !q || String(p.displayName || "").toLowerCase().includes(q))
      .sort((a, b) => {
        if (a.role === "host" && b.role !== "host") return -1;
        if (b.role === "host" && a.role !== "host") return 1;
        if (a.handRaised && !b.handRaised) return -1;
        if (!a.handRaised && b.handRaised) return 1;
        return String(a.displayName || "").localeCompare(String(b.displayName || ""));
      });
  }, [participants, query]);

  return (
    <div className="flex flex-col h-full bg-[#0F172A] text-slate-100">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-2 font-bold text-sm">
          <Users className="w-4 h-4 text-[#A5F3FC]" />
          <span>
            {mt.participants} ({participants.length})
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Search + Host Mute All */}
      <div className="p-3 border-b border-slate-800 space-y-2 shrink-0">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 right-3" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={mt.participants}
            className="w-full rounded-xl bg-slate-900 border border-slate-700 pr-9 pl-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#0891B2]"
          />
        </div>
        {isHost && (
          <button
            type="button"
            onClick={onMuteAll}
            className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 text-slate-100"
          >
            <MicOff className="w-3.5 h-3.5 text-red-400" />
            <span>{mt.muteAll}</span>
          </button>
        )}
      </div>

      {/* Participant List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {sortedAndFiltered.map((p) => {
          const isSelf = p.participantId === selfId;
          const canModerate = isHost && !isSelf && p.role !== "host";

          return (
            <div
              key={p.participantId}
              className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2.5 flex items-center justify-between gap-2"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  {p.role === "host" && <Crown className="w-3.5 h-3.5 text-[#A5F3FC] shrink-0" />}
                  <span className="text-xs font-bold truncate">
                    {p.displayName}
                    {isSelf ? " (•)" : ""}
                  </span>
                  {p.handRaised && <Hand className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap text-[10px] text-slate-400">
                  <span>{p.role === "host" ? mt.roleHost : mt.roleParticipant}</span>
                  {p.isGuest && (
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                      {mt.guestTag}
                    </span>
                  )}
                  {p.breakoutRoomId && breakoutNameMap[p.breakoutRoomId] && (
                    <span className="px-1.5 py-0.5 rounded bg-cyan-950 text-[#A5F3FC]">
                      {breakoutNameMap[p.breakoutRoomId]}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <Wifi
                  className={`w-3.5 h-3.5 ${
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
                  <MicOff className="w-3.5 h-3.5 text-slate-500" />
                )}
                {p.videoEnabled ? (
                  <Video className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <VideoOff className="w-3.5 h-3.5 text-slate-500" />
                )}

                {/* Host Moderation Controls — NEVER remotely activates participant mic/cam */}
                {canModerate && (
                  <div className="flex items-center gap-1 border-r border-slate-700 pr-1.5 mr-1">
                    {p.audioEnabled && (
                      <button
                        type="button"
                        onClick={() => onMuteParticipant(p.participantId)}
                        title={mt.muteParticipant}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300"
                      >
                        <MicOff className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {p.screenSharing && (
                      <button
                        type="button"
                        onClick={() => onStopParticipantScreenShare(p.participantId)}
                        title={mt.stopShare}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300"
                      >
                        <MonitorOff className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveParticipant(p.participantId)}
                      title={mt.removeParticipant}
                      className="p-1.5 rounded-lg bg-red-950/60 hover:bg-red-900 text-red-300"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
