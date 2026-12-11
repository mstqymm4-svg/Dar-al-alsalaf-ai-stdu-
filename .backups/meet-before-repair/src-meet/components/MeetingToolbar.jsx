import React, { useState } from "react";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  SwitchCamera,
  MonitorUp,
  MonitorOff,
  MessageSquare,
  Users,
  Languages,
  PenTool,
  LayoutGrid,
  Hand,
  Smile,
  Circle,
  Square,
  Shield,
  SlidersHorizontal,
  Maximize,
  Minimize,
  PhoneOff,
  Volume2,
} from "lucide-react";

const REACTION_EMOJIS = ["👍", "👏", "❤️", "😂", "🤲", "🎉"];

export default function MeetingToolbar({
  isHost,
  audioEnabled,
  videoEnabled,
  screenSharing,
  handRaised,
  isRecording,
  isFullscreen,
  activePanel,
  unreadChatCount,
  participantsCount,
  waitingCount,
  capabilities,
  devices,
  selectedAudioIn,
  selectedAudioOut,
  selectedVideoIn,
  videoQuality,
  volume,
  mt,
  onToggleMic,
  onToggleCam,
  onSwitchCamera,
  onToggleScreenShare,
  onTogglePanel,
  onToggleHand,
  onSendReaction,
  onToggleRecord,
  onToggleFullscreen,
  onSelectDevice,
  onSelectAudioOutput,
  onChangeVideoQuality,
  onChangeVolume,
  onLeave,
  onEndForAll,
}) {
  const [showReactions, setShowReactions] = useState(false);
  const [showDevices, setShowDevices] = useState(false);
  const [showLeaveMenu, setShowLeaveMenu] = useState(false);

  const btnBase =
    "relative flex flex-col items-center justify-center gap-0.5 px-2.5 sm:px-3 py-2 rounded-xl text-[10px] sm:text-[11px] font-semibold transition-colors shrink-0";

  return (
    <div className="relative z-40 bg-[#0F172A] border-t border-slate-800 px-2 sm:px-4 py-2.5 select-none">
      {/* Reactions Popover */}
      {showReactions && (
        <div
          dir="ltr"
          className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 bg-slate-900 border border-slate-700 rounded-2xl px-3 py-2 flex items-center gap-2 shadow-xl z-50"
        >
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                onSendReaction(emoji);
                setShowReactions(false);
              }}
              className="w-9 h-9 rounded-xl hover:bg-slate-800 flex items-center justify-center text-xl transition-transform hover:scale-110"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* Devices & Quality Popover */}
      {showDevices && (
        <div
          dir="rtl"
          className="absolute bottom-full mb-2 right-3 sm:right-8 w-[300px] max-w-[92vw] bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3 shadow-2xl text-white z-50"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="text-xs font-bold">{mt.devices}</span>
            <button
              type="button"
              onClick={() => setShowDevices(false)}
              className="text-xs text-slate-400 hover:text-white"
            >
              {mt.close}
            </button>
          </div>

          <div className="space-y-2 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">{mt.audioInput}</label>
              <select
                value={selectedAudioIn}
                onChange={(e) => onSelectDevice("audioinput", e.target.value)}
                className="w-full rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-1.5 text-xs"
              >
                <option value="">Default</option>
                {(devices.audioInputs || []).map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Mic ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>

            {capabilities.hasAudioOutputSelect && (
              <div>
                <label className="block text-slate-400 mb-1">{mt.audioOutput}</label>
                <select
                  value={selectedAudioOut}
                  onChange={(e) => onSelectAudioOutput(e.target.value)}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-1.5 text-xs"
                >
                  <option value="">Default</option>
                  {(devices.audioOutputs || []).map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Speaker ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-slate-400 mb-1">{mt.videoInput}</label>
              <select
                value={selectedVideoIn}
                onChange={(e) => onSelectDevice("videoinput", e.target.value)}
                className="w-full rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-1.5 text-xs"
              >
                <option value="">Default</option>
                {(devices.videoInputs || []).map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Camera ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-slate-400 mb-1">{mt.videoQuality}</label>
              <select
                value={videoQuality}
                onChange={(e) => onChangeVideoQuality(e.target.value)}
                className="w-full rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-1.5 text-xs"
              >
                <option value="auto">{mt.qualityAuto}</option>
                <option value="high">{mt.qualityHigh}</option>
                <option value="medium">{mt.qualityMedium}</option>
                <option value="low">{mt.qualityLow}</option>
              </select>
            </div>

            <div>
              <label className="flex items-center justify-between text-slate-400 mb-1">
                <span className="flex items-center gap-1">
                  <Volume2 className="w-3.5 h-3.5" />
                  {mt.volume}
                </span>
                <span>{Math.round(volume * 100)}%</span>
              </label>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={volume}
                onChange={(e) => onChangeVolume(Number(e.target.value))}
                className="w-full accent-[#0891B2]"
              />
            </div>
          </div>
        </div>
      )}

      {/* Host Leave / End Menu */}
      {showLeaveMenu && (
        <div
          dir="rtl"
          className="absolute bottom-full mb-2 right-3 bg-slate-900 border border-slate-700 rounded-2xl p-2.5 space-y-1.5 shadow-2xl z-50 min-w-[190px]"
        >
          <button
            type="button"
            onClick={() => {
              setShowLeaveMenu(false);
              onLeave();
            }}
            className="w-full text-right px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold"
          >
            {mt.leaveMeeting}
          </button>
          {isHost && (
            <button
              type="button"
              onClick={() => {
                setShowLeaveMenu(false);
                onEndForAll();
              }}
              className="w-full text-right px-3 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
            >
              {mt.endForEveryone}
            </button>
          )}
        </div>
      )}

      {/* LOCKED Fixed-Order Button Strip — NEVER moves or flips across all 6 languages */}
      <div
        dir="ltr"
        className="flex items-center justify-start sm:justify-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar"
      >
        {/* 1. Microphone */}
        <button
          type="button"
          onClick={onToggleMic}
          className={`${btnBase} ${
            audioEnabled
              ? "bg-slate-800 hover:bg-slate-700 text-white"
              : "bg-red-600/90 hover:bg-red-600 text-white"
          }`}
        >
          {audioEnabled ? <Mic className="w-4 h-4 sm:w-5 sm:h-5" /> : <MicOff className="w-4 h-4 sm:w-5 sm:h-5" />}
          <span className="truncate max-w-[68px]">{mt.mic}</span>
        </button>

        {/* 2. Camera */}
        <button
          type="button"
          onClick={onToggleCam}
          className={`${btnBase} ${
            videoEnabled
              ? "bg-slate-800 hover:bg-slate-700 text-white"
              : "bg-red-600/90 hover:bg-red-600 text-white"
          }`}
        >
          {videoEnabled ? <Video className="w-4 h-4 sm:w-5 sm:h-5" /> : <VideoOff className="w-4 h-4 sm:w-5 sm:h-5" />}
          <span className="truncate max-w-[68px]">{mt.camera}</span>
        </button>

        {/* 2b. Switch Front/Rear Camera when video is active */}
        {videoEnabled && (
          <button
            type="button"
            onClick={onSwitchCamera}
            title={mt.switchCamera}
            className={`${btnBase} bg-slate-800 hover:bg-slate-700 text-slate-200`}
          >
            <SwitchCamera className="w-4 h-4 sm:w-5 sm:h-5" />
            <span className="truncate max-w-[68px]">{mt.switchCamera}</span>
          </button>
        )}

        {/* 3. Screen Share */}
        <button
          type="button"
          onClick={onToggleScreenShare}
          className={`${btnBase} ${
            screenSharing
              ? "bg-[#0891B2] text-white"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          {screenSharing ? (
            <MonitorOff className="w-4 h-4 sm:w-5 sm:h-5" />
          ) : (
            <MonitorUp className="w-4 h-4 sm:w-5 sm:h-5" />
          )}
          <span className="truncate max-w-[74px]">
            {screenSharing ? mt.stopShare : mt.screenShare}
          </span>
        </button>

        {/* 4. Chat / Polls / Q&A */}
        <button
          type="button"
          onClick={() => onTogglePanel("chat")}
          className={`${btnBase} ${
            activePanel === "chat"
              ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          <MessageSquare className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="truncate max-w-[68px]">{mt.chat}</span>
          {unreadChatCount > 0 && activePanel !== "chat" && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#0891B2] text-white text-[10px] font-bold flex items-center justify-center">
              {unreadChatCount > 99 ? "99+" : unreadChatCount}
            </span>
          )}
        </button>

        {/* 5. Participants */}
        <button
          type="button"
          onClick={() => onTogglePanel("participants")}
          className={`${btnBase} ${
            activePanel === "participants"
              ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          <Users className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="truncate max-w-[74px]">
            {mt.participants} ({participantsCount})
          </span>
        </button>

        {/* 6. Language & Live Translation */}
        <button
          type="button"
          onClick={() => onTogglePanel("translation")}
          className={`${btnBase} ${
            activePanel === "translation"
              ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          <Languages className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="truncate max-w-[74px]">{mt.translation}</span>
        </button>

        {/* 7. Whiteboard */}
        <button
          type="button"
          onClick={() => onTogglePanel("whiteboard")}
          className={`${btnBase} ${
            activePanel === "whiteboard"
              ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          <PenTool className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="truncate max-w-[74px]">{mt.whiteboard}</span>
        </button>

        {/* 8. Breakout Rooms */}
        <button
          type="button"
          onClick={() => onTogglePanel("breakout")}
          className={`${btnBase} ${
            activePanel === "breakout"
              ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          <LayoutGrid className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="truncate max-w-[74px]">{mt.breakoutRooms}</span>
        </button>

        {/* 9. Raise Hand */}
        <button
          type="button"
          onClick={onToggleHand}
          className={`${btnBase} ${
            handRaised
              ? "bg-amber-500 text-slate-950"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          <Hand className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="truncate max-w-[68px]">
            {handRaised ? mt.lowerHand : mt.raiseHand}
          </span>
        </button>

        {/* 10. Reactions */}
        <button
          type="button"
          onClick={() => {
            setShowReactions((v) => !v);
            setShowDevices(false);
            setShowLeaveMenu(false);
          }}
          className={`${btnBase} bg-slate-800 hover:bg-slate-700 text-slate-200`}
        >
          <Smile className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="truncate max-w-[68px]">{mt.reactions}</span>
        </button>

        {/* 11. Local Recording */}
        <button
          type="button"
          onClick={onToggleRecord}
          className={`${btnBase} ${
            isRecording
              ? "bg-red-600 text-white animate-pulse"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          {isRecording ? (
            <Square className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
          ) : (
            <Circle className="w-4 h-4 sm:w-5 sm:h-5 text-red-400 fill-red-400" />
          )}
          <span className="truncate max-w-[72px]">
            {isRecording ? mt.stopRecording : mt.recordLocal}
          </span>
        </button>

        {/* 12. Devices & Quality */}
        <button
          type="button"
          onClick={() => {
            setShowDevices((v) => !v);
            setShowReactions(false);
            setShowLeaveMenu(false);
          }}
          className={`${btnBase} bg-slate-800 hover:bg-slate-700 text-slate-200`}
        >
          <SlidersHorizontal className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="truncate max-w-[68px]">{mt.devices}</span>
        </button>

        {/* 13. Host Controls (Strictly Host ONLY) */}
        {isHost && (
          <button
            type="button"
            onClick={() => onTogglePanel("host")}
            className={`${btnBase} ${
              activePanel === "host"
                ? "bg-[#0891B2] text-white ring-1 ring-[#A5F3FC]"
                : "bg-[#155E75] hover:bg-[#0E7490] text-white"
            }`}
          >
            <Shield className="w-4 h-4 sm:w-5 sm:h-5" />
            <span className="truncate max-w-[74px]">{mt.hostControls}</span>
            {waitingCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-400 text-slate-950 text-[10px] font-bold flex items-center justify-center">
                {waitingCount}
              </span>
            )}
          </button>
        )}

        {/* 14. Fullscreen */}
        {capabilities.hasFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            className={`${btnBase} hidden md:flex bg-slate-800 hover:bg-slate-700 text-slate-200`}
          >
            {isFullscreen ? (
              <Minimize className="w-4 h-4 sm:w-5 sm:h-5" />
            ) : (
              <Maximize className="w-4 h-4 sm:w-5 sm:h-5" />
            )}
            <span className="truncate max-w-[72px]">
              {isFullscreen ? mt.exitFullscreen : mt.fullscreen}
            </span>
          </button>
        )}

        {/* 15. Leave / End Meeting */}
        <button
          type="button"
          onClick={() => {
            if (isHost) {
              setShowLeaveMenu((v) => !v);
              setShowDevices(false);
              setShowReactions(false);
            } else {
              onLeave();
            }
          }}
          className={`${btnBase} bg-red-600 hover:bg-red-700 text-white px-3.5`}
        >
          <PhoneOff className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="truncate max-w-[68px]">{mt.leaveMeeting}</span>
        </button>
      </div>
    </div>
  );
}
