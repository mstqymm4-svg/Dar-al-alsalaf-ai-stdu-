import React, { useEffect, useState } from "react";
import {
  Shield,
  Lock,
  Unlock,
  MicOff,
  Copy,
  Check,
  RefreshCw,
  UserCheck,
  UserX,
  Edit3,
  Power,
  X,
} from "lucide-react";

function formatCode(code) {
  const digits = String(code || "").replace(/\D/g, "");
  if (digits.length === 9) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
  }
  return code || "";
}

export default function HostControlDrawer({
  meetingCode,
  meetingTitle,
  settings,
  waitingQueue,
  currentPasscode,
  mt,
  onUpdateSettings,
  onRenameMeeting,
  onRegeneratePasscode,
  onMuteAll,
  onWaitingDecision,
  onEndForEveryone,
  onClose,
}) {
  const [titleDraft, setTitleDraft] = useState(meetingTitle || "");
  const [copiedKey, setCopiedKey] = useState("");
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    setTitleDraft(meetingTitle || "");
  }, [meetingTitle]);

  const inviteUrl = `${window.location.origin}/meet/join?code=${encodeURIComponent(meetingCode)}`;

  const copyText = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(""), 2000);
    } catch {}
  };

  const handleCopyFullInvite = () => {
    const lines = [
      meetingTitle || mt.brandTitle,
      `${mt.meetingIdLabel}: ${formatCode(meetingCode)}`,
      ...(currentPasscode ? [`${mt.passcodeLabel}: ${currentPasscode}`] : []),
      `${mt.inviteLinkLabel}: ${inviteUrl}`,
    ];
    copyText(lines.join("\n"), "all");
  };

  const handleToggle = async (key) => {
    setBusy(key);
    try {
      await onUpdateSettings({ [key]: !settings[key] });
    } finally {
      setBusy("");
    }
  };

  const handleRenameSubmit = async (e) => {
    e.preventDefault();
    if (!titleDraft.trim()) return;
    setBusy("rename");
    try {
      await onRenameMeeting(titleDraft.trim());
    } finally {
      setBusy("");
    }
  };

  const handleRegen = async () => {
    setBusy("regen");
    try {
      await onRegeneratePasscode();
    } finally {
      setBusy("");
    }
  };

  const toggles = [
    { key: "waitingRoomEnabled", label: mt.enableWaitingRoom },
    { key: "allowParticipantUnmute", label: mt.allowUnmute },
    { key: "allowParticipantCamera", label: mt.allowCamera },
    { key: "allowParticipantScreenShare", label: mt.allowScreenShare },
    { key: "allowPublicChat", label: mt.allowPublicChat },
    { key: "allowPrivateChat", label: mt.allowPrivateChat },
    { key: "allowFileShare", label: mt.allowFileShare },
    { key: "allowWhiteboardEdit", label: mt.allowWhiteboard },
  ];

  return (
    <div className="flex flex-col h-full bg-[#0F172A] text-slate-100">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-2 font-bold text-sm">
          <Shield className="w-4 h-4 text-[#A5F3FC]" />
          <span>{mt.hostControls}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* Waiting Room Queue */}
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-[#A5F3FC]">
              {mt.waitingRoomRequests} ({waitingQueue.length})
            </h3>
          </div>
          {waitingQueue.length === 0 ? (
            <p className="text-xs text-slate-400">{mt.noWaitingRequests}</p>
          ) : (
            <div className="space-y-2">
              {waitingQueue.map((req) => (
                <div
                  key={req.requestId}
                  className="flex items-center justify-between gap-2 rounded-lg bg-slate-800/70 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{req.displayName}</div>
                    {req.isGuest && (
                      <span className="text-[10px] text-slate-400">{mt.guestTag}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onWaitingDecision(req.requestId, "approved")}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>{mt.approve}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onWaitingDecision(req.requestId, "rejected")}
                      className="px-2.5 py-1 rounded-lg bg-red-600/80 hover:bg-red-600 text-white text-[11px] font-semibold flex items-center gap-1"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      <span>{mt.reject}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Quick Actions: Lock & Mute All */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy === "isLocked"}
            onClick={() => handleToggle("isLocked")}
            className={`px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors ${
              settings.isLocked
                ? "bg-amber-500/20 border-amber-500/60 text-amber-300"
                : "bg-slate-800 border-slate-700 text-white hover:bg-slate-700"
            }`}
          >
            {settings.isLocked ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            <span>{settings.isLocked ? mt.unlockMeeting : mt.lockMeeting}</span>
          </button>

          <button
            type="button"
            onClick={onMuteAll}
            className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <MicOff className="w-4 h-4 text-red-400" />
            <span>{mt.muteAll}</span>
          </button>
        </div>

        {/* Meeting Info & Passcode Regeneration */}
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">{mt.meetingIdLabel}</span>
            <span dir="ltr" className="font-mono font-bold text-[#A5F3FC]">
              {formatCode(meetingCode)}
            </span>
          </div>

          {currentPasscode && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">{mt.passcodeLabel}</span>
              <span dir="ltr" className="font-mono font-bold tracking-widest text-emerald-300">
                {currentPasscode}
              </span>
            </div>
          )}

          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={handleCopyFullInvite}
              className="w-full px-3 py-2 rounded-lg bg-[#155E75] hover:bg-[#0E7490] text-white text-xs font-bold flex items-center justify-center gap-1.5"
            >
              {copiedKey === "all" ? (
                <Check className="w-3.5 h-3.5 text-emerald-300" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedKey === "all" ? mt.copied : mt.copyDetails}</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => copyText(inviteUrl, "link")}
                className="flex-1 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                {copiedKey === "link" ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey === "link" ? mt.copied : mt.copyLink}</span>
              </button>
              <button
                type="button"
                disabled={busy === "regen"}
                onClick={handleRegen}
                className="flex-1 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy === "regen" ? "animate-spin" : ""}`} />
                <span>{mt.regeneratePasscode}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Rename Meeting */}
        <form onSubmit={handleRenameSubmit} className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
            <Edit3 className="w-3.5 h-3.5" />
            <span>{mt.renameMeeting}</span>
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              maxLength={160}
              style={{ minHeight: "auto" }}
              className="flex-1 rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#0891B2]"
            />
            <button
              type="submit"
              disabled={busy === "rename"}
              className="px-3 py-2 rounded-xl bg-[#155E75] hover:bg-[#0E7490] text-white text-xs font-semibold"
            >
              {mt.save}
            </button>
          </div>
        </form>

        {/* Permission Toggles */}
        <div className="space-y-2">
          <h3 className="text-xs font-bold text-slate-400">{mt.securityOptions}</h3>
          {toggles.map((item) => (
            <label
              key={item.key}
              className="flex items-center justify-between gap-2 rounded-xl bg-slate-900 border border-slate-800 px-3 py-2.5 cursor-pointer"
            >
              <span className="text-xs">{item.label}</span>
              <input
                type="checkbox"
                checked={Boolean(settings[item.key])}
                disabled={busy === item.key}
                onChange={() => handleToggle(item.key)}
                className="w-4 h-4 accent-[#0891B2] rounded cursor-pointer shrink-0"
              />
            </label>
          ))}
        </div>

        {/* End Meeting For Everyone */}
        <div className="pt-2 border-t border-slate-800">
          {!confirmEnd ? (
            <button
              type="button"
              onClick={() => setConfirmEnd(true)}
              className="w-full py-2.5 rounded-xl bg-red-600/20 hover:bg-red-600/30 border border-red-600/50 text-red-300 text-xs font-bold flex items-center justify-center gap-2"
            >
              <Power className="w-4 h-4" />
              <span>{mt.endForEveryone}</span>
            </button>
          ) : (
            <div className="rounded-xl bg-red-950/60 border border-red-700 p-3 space-y-2 text-center">
              <p className="text-xs text-red-200 font-semibold">{mt.endForEveryone}?</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onEndForEveryone}
                  className="flex-1 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
                >
                  {mt.endForEveryone}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmEnd(false)}
                  className="flex-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                >
                  {mt.cancel}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
