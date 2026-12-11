import React, { useEffect, useRef, useState } from "react";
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
  MoreHorizontal,
  Loader2,
  X,
} from "lucide-react";

const REACTION_EMOJIS = ["👍", "👏", "❤️", "😂", "🤲", "🎉"];

export default function MeetingToolbar({
  isHost,
  audioEnabled,
  videoEnabled,
  screenSharing,
  micBusy = false,
  camBusy = false,
  micLevel = 0,
  mediaConnected = true,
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
  const toolbarRef = useRef(null);
  const [openMenu, setOpenMenu] = useState(null); // null | 'reactions' | 'devices' | 'leave' | 'more'

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu]);

  const toggleMenu = (name) => {
    setOpenMenu((cur) => (cur === name ? null : name));
  };

  const btnBase =
    "relative flex flex-col items-center justify-center gap-0.5 min-h-[46px] px-3 py-1.5 rounded-xl text-[11px] font-semibold transition-colors shrink-0 disabled:opacity-50";

  const mobileBtnBase =
    "relative flex-1 min-w-0 min-h-[48px] flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 rounded-xl text-[10px] font-semibold transition-colors disabled:opacity-50";

  const moreHasActiveTool =
    screenSharing ||
    handRaised ||
    isRecording ||
    activePanel === "whiteboard" ||
    activePanel === "breakout" ||
    activePanel === "translation" ||
    activePanel === "host";

  const micActiveClass = audioEnabled
    ? micLevel > 10
      ? "bg-[#155E75] hover:bg-[#0E7490] text-white ring-2 ring-[#A5F3FC]/70"
      : "bg-[#155E75] hover:bg-[#0E7490] text-white"
    : !mediaConnected
    ? "bg-slate-800/70 text-slate-400 border border-slate-700"
    : "bg-red-600/90 hover:bg-red-600 text-white";

  const camActiveClass = videoEnabled
    ? "bg-[#155E75] hover:bg-[#0E7490] text-white"
    : !mediaConnected
    ? "bg-slate-800/70 text-slate-400 border border-slate-700"
    : "bg-red-600/90 hover:bg-red-600 text-white";

  return (
    <div
      ref={toolbarRef}
      style={{ lineHeight: 1.25 }}
      className="relative z-40 bg-[#0F172A] border-t border-slate-800/90 px-2.5 sm:px-4 py-2.5 select-none shrink-0"
    >
      {/* Reactions Popover */}
      {openMenu === "reactions" && (
        <div
          dir="ltr"
          className="absolute bottom-full mb-2.5 left-1/2 -translate-x-1/2 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 flex items-center gap-2 shadow-2xl z-50"
        >
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                onSendReaction(emoji);
                setOpenMenu(null);
              }}
              className="w-10 h-10 rounded-lg hover:bg-slate-800 flex items-center justify-center text-xl transition-transform hover:scale-110"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* Devices & Quality Popover */}
      {openMenu === "devices" && (
        <div
          dir="rtl"
          className="absolute bottom-full mb-2.5 right-2 sm:right-8 w-[310px] max-w-[94vw] bg-slate-900 border border-slate-700 rounded-xl p-4 space-y-3 shadow-2xl text-white z-50"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="text-xs font-bold">{mt.devices}</span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">{mt.audioInput}</label>
              <select
                value={selectedAudioIn}
                onChange={(e) => onSelectDevice("audioinput", e.target.value)}
                style={{ minHeight: "auto" }}
                className="w-full rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-2 text-xs text-white"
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
                  style={{ minHeight: "auto" }}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-2 text-xs text-white"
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
                style={{ minHeight: "auto" }}
                className="w-full rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-2 text-xs text-white"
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
                style={{ minHeight: "auto" }}
                className="w-full rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-2 text-xs text-white"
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
                <span className="tabular-nums">{Math.round(volume * 100)}%</span>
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
      {openMenu === "leave" && (
        <div
          dir="rtl"
          className="absolute bottom-full mb-2.5 right-2 sm:right-4 bg-slate-900 border border-slate-700 rounded-xl p-2 space-y-1.5 shadow-2xl z-50 min-w-[200px]"
        >
          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              onLeave();
            }}
            className="w-full text-right px-3 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold"
          >
            {mt.leaveMeeting}
          </button>
          {isHost && (
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                onEndForAll();
              }}
              className="w-full text-right px-3 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
            >
              {mt.endForEveryone}
            </button>
          )}
        </div>
      )}

      {/* Mobile / Tablet Compact Tools Sheet */}
      {openMenu === "more" && (
        <div
          dir="ltr"
          className="lg:hidden absolute bottom-full mb-2.5 inset-x-2.5 max-w-md mx-auto bg-slate-900 border border-slate-700 rounded-xl p-3 shadow-2xl z-50 space-y-2.5"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-2 px-1">
            <span className="text-xs font-bold text-[#A5F3FC]">{mt.moreTools}</span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {videoEnabled && (
              <button
                type="button"
                onClick={() => {
                  onSwitchCamera();
                  setOpenMenu(null);
                }}
                className="flex flex-col items-center justify-center gap-1 min-h-[54px] px-2 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-[10px] font-semibold"
              >
                <SwitchCamera className="w-4 h-4 text-[#A5F3FC]" />
                <span className="truncate max-w-full">{mt.switchCamera}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onToggleScreenShare();
                setOpenMenu(null);
              }}
              className={`flex flex-col items-center justify-center gap-1 min-h-[54px] px-2 py-2 rounded-lg text-[10px] font-semibold ${
                screenSharing
                  ? "bg-[#0891B2] text-white"
                  : "bg-slate-800 hover:bg-slate-700 text-slate-100"
              }`}
            >
              {screenSharing ? <MonitorOff className="w-4 h-4" /> : <MonitorUp className="w-4 h-4" />}
              <span className="truncate max-w-full">
                {screenSharing ? mt.stopShare : mt.screenShare}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onTogglePanel("translation");
                setOpenMenu(null);
              }}
              className={`flex flex-col items-center justify-center gap-1 min-h-[54px] px-2 py-2 rounded-lg text-[10px] font-semibold ${
                activePanel === "translation"
                  ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
                  : "bg-slate-800 hover:bg-slate-700 text-slate-100"
              }`}
            >
              <Languages className="w-4 h-4" />
              <span className="truncate max-w-full">{mt.translation}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onTogglePanel("whiteboard");
                setOpenMenu(null);
              }}
              className={`flex flex-col items-center justify-center gap-1 min-h-[54px] px-2 py-2 rounded-lg text-[10px] font-semibold ${
                activePanel === "whiteboard"
                  ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
                  : "bg-slate-800 hover:bg-slate-700 text-slate-100"
              }`}
            >
              <PenTool className="w-4 h-4" />
              <span className="truncate max-w-full">{mt.whiteboard}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onTogglePanel("breakout");
                setOpenMenu(null);
              }}
              className={`flex flex-col items-center justify-center gap-1 min-h-[54px] px-2 py-2 rounded-lg text-[10px] font-semibold ${
                activePanel === "breakout"
                  ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
                  : "bg-slate-800 hover:bg-slate-700 text-slate-100"
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
              <span className="truncate max-w-full">{mt.breakoutRooms}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleHand();
                setOpenMenu(null);
              }}
              className={`flex flex-col items-center justify-center gap-1 min-h-[54px] px-2 py-2 rounded-lg text-[10px] font-semibold ${
                handRaised
                  ? "bg-amber-500 text-slate-950"
                  : "bg-slate-800 hover:bg-slate-700 text-slate-100"
              }`}
            >
              <Hand className="w-4 h-4" />
              <span className="truncate max-w-full">
                {handRaised ? mt.lowerHand : mt.raiseHand}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setOpenMenu("reactions")}
              className="flex flex-col items-center justify-center gap-1 min-h-[54px] px-2 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-[10px] font-semibold"
            >
              <Smile className="w-4 h-4" />
              <span className="truncate max-w-full">{mt.reactions}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleRecord();
                setOpenMenu(null);
              }}
              className={`flex flex-col items-center justify-center gap-1 min-h-[54px] px-2 py-2 rounded-lg text-[10px] font-semibold ${
                isRecording
                  ? "bg-red-600 text-white"
                  : "bg-slate-800 hover:bg-slate-700 text-slate-100"
              }`}
            >
              {isRecording ? (
                <Square className="w-4 h-4 fill-current" />
              ) : (
                <Circle className="w-4 h-4 text-red-400 fill-red-400" />
              )}
              <span className="truncate max-w-full">
                {isRecording ? mt.stopRecording : mt.recordLocal}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setOpenMenu("devices")}
              className="flex flex-col items-center justify-center gap-1 min-h-[54px] px-2 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-[10px] font-semibold"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span className="truncate max-w-full">{mt.devices}</span>
            </button>

            {isHost && (
              <button
                type="button"
                onClick={() => {
                  onTogglePanel("host");
                  setOpenMenu(null);
                }}
                className={`relative flex flex-col items-center justify-center gap-1 min-h-[54px] px-2 py-2 rounded-lg text-[10px] font-semibold ${
                  activePanel === "host"
                    ? "bg-[#0891B2] text-white ring-1 ring-[#A5F3FC]"
                    : "bg-[#155E75] hover:bg-[#0E7490] text-white"
                }`}
              >
                <Shield className="w-4 h-4" />
                <span className="truncate max-w-full">{mt.hostControls}</span>
                {waitingCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-400 text-slate-950 text-[10px] font-bold flex items-center justify-center">
                    {waitingCount}
                  </span>
                )}
              </button>
            )}

            {capabilities.hasFullscreen && (
              <button
                type="button"
                onClick={() => {
                  onToggleFullscreen();
                  setOpenMenu(null);
                }}
                className="flex flex-col items-center justify-center gap-1 min-h-[54px] px-2 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-[10px] font-semibold"
              >
                {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
                <span className="truncate max-w-full">
                  {isFullscreen ? mt.exitFullscreen : mt.fullscreen}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* MOBILE / TABLET 6-BUTTON PRIMARY BAR */}
      <div dir="ltr" className="flex lg:hidden items-center justify-between gap-1.5 w-full">
        <button
          type="button"
          disabled={micBusy}
          onClick={onToggleMic}
          className={`${mobileBtnBase} ${micActiveClass}`}
        >
          {micBusy ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : audioEnabled ? (
            <Mic className="w-5 h-5" />
          ) : (
            <MicOff className="w-5 h-5" />
          )}
          <span className="truncate max-w-full">{mt.mic}</span>
        </button>

        <button
          type="button"
          disabled={camBusy}
          onClick={onToggleCam}
          className={`${mobileBtnBase} ${camActiveClass}`}
        >
          {camBusy ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : videoEnabled ? (
            <Video className="w-5 h-5" />
          ) : (
            <VideoOff className="w-5 h-5" />
          )}
          <span className="truncate max-w-full">{mt.camera}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setOpenMenu(null);
            onTogglePanel("chat");
          }}
          className={`${mobileBtnBase} ${
            activePanel === "chat"
              ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          <MessageSquare className="w-5 h-5" />
          <span className="truncate max-w-full">{mt.chat}</span>
          {unreadChatCount > 0 && activePanel !== "chat" && (
            <span className="absolute -top-1 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#0891B2] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
              {unreadChatCount > 99 ? "99+" : unreadChatCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setOpenMenu(null);
            onTogglePanel("participants");
          }}
          className={`${mobileBtnBase} ${
            activePanel === "participants"
              ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          <Users className="w-5 h-5" />
          <span className="truncate max-w-full tabular-nums">
            {mt.participants} ({participantsCount})
          </span>
        </button>

        <button
          type="button"
          onClick={() => toggleMenu("more")}
          className={`${mobileBtnBase} ${
            openMenu === "more" || moreHasActiveTool
              ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          {isHost && waitingCount > 0 ? (
            <Shield className="w-5 h-5 text-amber-300" />
          ) : (
            <MoreHorizontal className="w-5 h-5" />
          )}
          <span className="truncate max-w-full">
            {isHost && waitingCount > 0 ? mt.hostControls : mt.moreTools}
          </span>
          {isHost && waitingCount > 0 && (
            <span className="absolute -top-1 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-400 text-slate-950 text-[10px] font-bold flex items-center justify-center tabular-nums">
              {waitingCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            if (isHost) {
              toggleMenu("leave");
            } else {
              onLeave();
            }
          }}
          className={`${mobileBtnBase} bg-red-600 hover:bg-red-700 text-white`}
        >
          <PhoneOff className="w-5 h-5" />
          <span className="truncate max-w-full">{mt.leaveMeeting}</span>
        </button>
      </div>

      {/* DESKTOP STUDIO CONTROL DOCK */}
      <div
        dir="ltr"
        className="hidden lg:flex items-center justify-center gap-1.5 overflow-x-auto scrollbar-hide"
      >
        {/* Group 1: Media */}
        <button
          type="button"
          disabled={micBusy}
          onClick={onToggleMic}
          className={`${btnBase} ${micActiveClass}`}
        >
          {micBusy ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : audioEnabled ? (
            <Mic className="w-5 h-5" />
          ) : (
            <MicOff className="w-5 h-5" />
          )}
          <span className="truncate max-w-[70px]">{mt.mic}</span>
        </button>

        <button
          type="button"
          disabled={camBusy}
          onClick={onToggleCam}
          className={`${btnBase} ${camActiveClass}`}
        >
          {camBusy ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : videoEnabled ? (
            <Video className="w-5 h-5" />
          ) : (
            <VideoOff className="w-5 h-5" />
          )}
          <span className="truncate max-w-[70px]">{mt.camera}</span>
        </button>

        {videoEnabled && (
          <button
            type="button"
            onClick={onSwitchCamera}
            title={mt.switchCamera}
            className={`${btnBase} bg-slate-800 hover:bg-slate-700 text-slate-200`}
          >
            <SwitchCamera className="w-5 h-5" />
            <span className="truncate max-w-[70px]">{mt.switchCamera}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleScreenShare}
          className={`${btnBase} ${
            screenSharing
              ? "bg-[#0891B2] text-white"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          {screenSharing ? <MonitorOff className="w-5 h-5" /> : <MonitorUp className="w-5 h-5" />}
          <span className="truncate max-w-[76px]">
            {screenSharing ? mt.stopShare : mt.screenShare}
          </span>
        </button>

        <div className="w-px h-7 bg-slate-800 mx-1 shrink-0" />

        {/* Group 2: Collaboration */}
        <button
          type="button"
          onClick={() => {
            setOpenMenu(null);
            onTogglePanel("chat");
          }}
          className={`${btnBase} ${
            activePanel === "chat"
              ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          <MessageSquare className="w-5 h-5" />
          <span className="truncate max-w-[70px]">{mt.chat}</span>
          {unreadChatCount > 0 && activePanel !== "chat" && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#0891B2] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
              {unreadChatCount > 99 ? "99+" : unreadChatCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setOpenMenu(null);
            onTogglePanel("participants");
          }}
          className={`${btnBase} ${
            activePanel === "participants"
              ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          <Users className="w-5 h-5" />
          <span className="truncate max-w-[78px] tabular-nums">
            {mt.participants} ({participantsCount})
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setOpenMenu(null);
            onTogglePanel("translation");
          }}
          className={`${btnBase} ${
            activePanel === "translation"
              ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          <Languages className="w-5 h-5" />
          <span className="truncate max-w-[76px]">{mt.translation}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setOpenMenu(null);
            onTogglePanel("whiteboard");
          }}
          className={`${btnBase} ${
            activePanel === "whiteboard"
              ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          <PenTool className="w-5 h-5" />
          <span className="truncate max-w-[74px]">{mt.whiteboard}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setOpenMenu(null);
            onTogglePanel("breakout");
          }}
          className={`${btnBase} ${
            activePanel === "breakout"
              ? "bg-[#155E75] text-white ring-1 ring-[#A5F3FC]"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          <LayoutGrid className="w-5 h-5" />
          <span className="truncate max-w-[76px]">{mt.breakoutRooms}</span>
        </button>

        <div className="w-px h-7 bg-slate-800 mx-1 shrink-0" />

        {/* Group 3: Engagement & Settings */}
        <button
          type="button"
          onClick={onToggleHand}
          className={`${btnBase} ${
            handRaised
              ? "bg-amber-500 text-slate-950"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          <Hand className="w-5 h-5" />
          <span className="truncate max-w-[70px]">
            {handRaised ? mt.lowerHand : mt.raiseHand}
          </span>
        </button>

        <button
          type="button"
          onClick={() => toggleMenu("reactions")}
          className={`${btnBase} bg-slate-800 hover:bg-slate-700 text-slate-200`}
        >
          <Smile className="w-5 h-5" />
          <span className="truncate max-w-[70px]">{mt.reactions}</span>
        </button>

        <button
          type="button"
          onClick={onToggleRecord}
          className={`${btnBase} ${
            isRecording
              ? "bg-red-600 text-white"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          {isRecording ? (
            <Square className="w-5 h-5 fill-current" />
          ) : (
            <Circle className="w-5 h-5 text-red-400 fill-red-400" />
          )}
          <span className="truncate max-w-[74px]">
            {isRecording ? mt.stopRecording : mt.recordLocal}
          </span>
        </button>

        <button
          type="button"
          onClick={() => toggleMenu("devices")}
          className={`${btnBase} bg-slate-800 hover:bg-slate-700 text-slate-200`}
        >
          <SlidersHorizontal className="w-5 h-5" />
          <span className="truncate max-w-[70px]">{mt.devices}</span>
        </button>

        {isHost && (
          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              onTogglePanel("host");
            }}
            className={`${btnBase} ${
              activePanel === "host"
                ? "bg-[#0891B2] text-white ring-1 ring-[#A5F3FC]"
                : "bg-[#155E75] hover:bg-[#0E7490] text-white"
            }`}
          >
            <Shield className="w-5 h-5" />
            <span className="truncate max-w-[76px]">{mt.hostControls}</span>
            {waitingCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-400 text-slate-950 text-[10px] font-bold flex items-center justify-center tabular-nums">
                {waitingCount}
              </span>
            )}
          </button>
        )}

        {capabilities.hasFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            className={`${btnBase} bg-slate-800 hover:bg-slate-700 text-slate-200`}
          >
            {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
            <span className="truncate max-w-[74px]">
              {isFullscreen ? mt.exitFullscreen : mt.fullscreen}
            </span>
          </button>
        )}

        <div className="w-px h-7 bg-slate-800 mx-1 shrink-0" />

        {/* Group 4: Leave / End */}
        <button
          type="button"
          onClick={() => {
            if (isHost) {
              toggleMenu("leave");
            } else {
              onLeave();
            }
          }}
          className={`${btnBase} bg-red-600 hover:bg-red-700 text-white px-4`}
        >
          <PhoneOff className="w-5 h-5" />
          <span className="truncate max-w-[70px]">{mt.leaveMeeting}</span>
        </button>
      </div>
    </div>
  );
}
