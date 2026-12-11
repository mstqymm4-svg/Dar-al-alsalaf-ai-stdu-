import React, { useEffect, useState } from "react";
import { LayoutGrid, Shuffle, DoorOpen, DoorClosed, ArrowRightLeft, X } from "lucide-react";

export default function BreakoutRoomsPanel({
  isHost,
  selfParticipant,
  participants,
  breakoutRooms,
  mt,
  onConfigureRooms,
  onJoinBreakout,
  onCloseRooms,
  onClose,
}) {
  const [roomCount, setRoomCount] = useState(2);
  const [draftRooms, setDraftRooms] = useState([]);

  useEffect(() => {
    if (breakoutRooms.length > 0) {
      setDraftRooms(breakoutRooms);
    }
  }, [breakoutRooms]);

  const nonHostParticipants = participants.filter((p) => p.role !== "host");

  const handleAutoAssign = () => {
    const count = Math.max(2, Math.min(12, Number(roomCount) || 2));
    const rooms = Array.from({ length: count }, (_, idx) => ({
      id: `br_${idx + 1}`,
      name: `${mt.breakoutRooms} ${idx + 1}`,
      assignedParticipantIds: [],
    }));
    nonHostParticipants.forEach((p, idx) => {
      rooms[idx % count].assignedParticipantIds.push(p.participantId);
    });
    setDraftRooms(rooms);
  };

  const activeRooms = breakoutRooms.length > 0 ? breakoutRooms : draftRooms;

  const handleMoveParticipant = (participantId, targetRoomId) => {
    const baseRooms = breakoutRooms.length > 0 ? breakoutRooms : draftRooms;
    const nextRooms = baseRooms.map((room) => {
      const without = room.assignedParticipantIds.filter((id) => id !== participantId);
      if (room.id === targetRoomId) {
        return { ...room, assignedParticipantIds: [...without, participantId] };
      }
      return { ...room, assignedParticipantIds: without };
    });
    setDraftRooms(nextRooms);
    if (breakoutRooms.length > 0) {
      onConfigureRooms(nextRooms, true);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#0F172A] text-slate-100">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-2 font-bold text-sm">
          <LayoutGrid className="w-4 h-4 text-[#A5F3FC]" />
          <span>{mt.breakoutRooms}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Current Room Banner */}
        {selfParticipant?.breakoutRoomId && (
          <div className="rounded-xl bg-cyan-950/60 border border-[#0891B2] p-3 space-y-2">
            <div className="text-xs font-bold text-[#A5F3FC]">
              {breakoutRooms.find((r) => r.id === selfParticipant.breakoutRoomId)?.name ||
                mt.breakoutRooms}
            </div>
            <button
              type="button"
              onClick={() => onJoinBreakout(null)}
              className="w-full py-2 rounded-lg bg-[#155E75] hover:bg-[#0E7490] text-white text-xs font-bold"
            >
              {mt.returnToMain}
            </button>
          </div>
        )}

        {/* Host Controls */}
        {isHost && (
          <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-300">{mt.roomCount}</label>
              <input
                type="number"
                min={2}
                max={12}
                value={roomCount}
                onChange={(e) => setRoomCount(Number(e.target.value))}
                style={{ minHeight: "auto" }}
                className="w-20 rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-1 text-xs text-center text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleAutoAssign}
                className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Shuffle className="w-3.5 h-3.5 text-[#A5F3FC]" />
                <span>{mt.autoAssign}</span>
              </button>
              <button
                type="button"
                disabled={activeRooms.length === 0}
                onClick={() => onConfigureRooms(activeRooms, true)}
                className="py-2 rounded-lg bg-[#155E75] hover:bg-[#0E7490] disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <DoorOpen className="w-3.5 h-3.5" />
                <span>{mt.openRooms}</span>
              </button>
            </div>

            {breakoutRooms.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onCloseRooms();
                  setDraftRooms([]);
                }}
                className="w-full py-2 rounded-lg bg-red-600/20 hover:bg-red-600/30 border border-red-600/50 text-red-300 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <DoorClosed className="w-3.5 h-3.5" />
                <span>{mt.closeRooms}</span>
              </button>
            )}
          </div>
        )}

        {/* Rooms List */}
        {activeRooms.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
            {mt.mainRoom} ({participants.length})
          </div>
        ) : (
          <div className="space-y-3">
            {activeRooms.map((room) => {
              const members = participants.filter((p) =>
                room.assignedParticipantIds.includes(p.participantId)
              );
              const isAssignedHere = room.assignedParticipantIds.includes(
                selfParticipant?.participantId
              );
              const isInThisRoom = selfParticipant?.breakoutRoomId === room.id;

              return (
                <div
                  key={room.id}
                  className="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#A5F3FC]">
                      {room.name} ({members.length})
                    </span>
                    {breakoutRooms.length > 0 && (isHost || isAssignedHere) && !isInThisRoom && (
                      <button
                        type="button"
                        onClick={() => onJoinBreakout(room.id)}
                        className="px-2.5 py-1 rounded-lg bg-[#0891B2] hover:bg-[#0E7490] text-white text-[11px] font-semibold"
                      >
                        {mt.joinRoom}
                      </button>
                    )}
                  </div>

                  {members.length > 0 && (
                    <div className="space-y-1.5">
                      {members.map((m) => (
                        <div
                          key={m.participantId}
                          className="flex items-center justify-between gap-2 rounded-lg bg-slate-800/60 px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="truncate">{m.displayName}</span>
                          {isHost && (
                            <select
                              aria-label="Move participant"
                              value={room.id}
                              onChange={(e) => handleMoveParticipant(m.participantId, e.target.value)}
                              style={{ minHeight: "auto" }}
                              className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-white"
                            >
                              {activeRooms.map((target) => (
                                <option key={target.id} value={target.id}>
                                  {target.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Unassigned Participants for Host manual assignment */}
            {isHost && (
              <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-3 space-y-2">
                <div className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>{mt.mainRoom}</span>
                </div>
                {nonHostParticipants
                  .filter(
                    (p) => !activeRooms.some((r) => r.assignedParticipantIds.includes(p.participantId))
                  )
                  .map((p) => (
                    <div
                      key={p.participantId}
                      className="flex items-center justify-between gap-2 text-[11px] bg-slate-800/50 rounded-lg px-2.5 py-1.5"
                    >
                      <span className="truncate">{p.displayName}</span>
                      <select
                        value=""
                        onChange={(e) => {
                          if (e.target.value) handleMoveParticipant(p.participantId, e.target.value);
                        }}
                        style={{ minHeight: "auto" }}
                        className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-white"
                      >
                        <option value="">--</option>
                        {activeRooms.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
