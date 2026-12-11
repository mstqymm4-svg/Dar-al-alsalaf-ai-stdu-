import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  MessageSquare,
  BarChart3,
  HelpCircle,
  Send,
  Paperclip,
  Trash2,
  Languages,
  Megaphone,
  Search,
  ThumbsUp,
  Plus,
  Download,
  Lock,
  X,
  Loader2,
} from "lucide-react";
import { meetApi } from "../services/meetApi";

export default function ChatAndQaPanel({
  meetingCode,
  wsToken,
  selfId,
  isHost,
  settings,
  participants,
  chat,
  polls,
  qa,
  targetLang,
  mt,
  onSendChat,
  onDeleteChat,
  onCreatePoll,
  onVotePoll,
  onClosePoll,
  onAskQa,
  onAnswerQa,
  onUpvoteQa,
  onClose,
}) {
  const [tab, setTab] = useState("chat"); // 'chat' | 'polls' | 'qa'
  const [chatText, setChatText] = useState("");
  const [chatScope, setChatScope] = useState("public"); // 'public' | 'private' | 'announcement'
  const [recipientId, setRecipientId] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [translations, setTranslations] = useState({});
  const [translatingId, setTranslatingId] = useState("");
  const fileInputRef = useRef(null);
  const messagesEndRef = useRef(null);

  // Polls draft state
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [pollError, setPollError] = useState("");

  // Q&A draft state
  const [qaQuestion, setQaQuestion] = useState("");
  const [answerDrafts, setAnswerDrafts] = useState({});

  const otherParticipants = useMemo(
    () => participants.filter((p) => p.participantId !== selfId),
    [participants, selfId]
  );

  const filteredChat = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return chat;
    return chat.filter(
      (m) =>
        String(m.text || "").toLowerCase().includes(q) ||
        String(m.senderName || "").toLowerCase().includes(q)
    );
  }, [chat, searchQuery]);

  const canSendPublic = isHost || settings.allowPublicChat;
  const canSendPrivate = isHost || settings.allowPrivateChat;
  const canShareFile = isHost || settings.allowFileShare;

  // Auto-fallback chatScope if host toggles chat permissions live
  useEffect(() => {
    if (chatScope === "public" && !canSendPublic) {
      if (canSendPrivate && otherParticipants.length > 0) setChatScope("private");
      else if (isHost) setChatScope("announcement");
    } else if (chatScope === "private" && (!canSendPrivate || otherParticipants.length === 0)) {
      if (canSendPublic) setChatScope("public");
      else if (isHost) setChatScope("announcement");
    }
  }, [chatScope, canSendPublic, canSendPrivate, isHost, otherParticipants.length]);

  // Auto-scroll to latest chat message when not filtering by search
  useEffect(() => {
    if (tab === "chat" && !searchQuery.trim()) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [chat.length, tab, searchQuery]);

  const handleSendChatSubmit = (e) => {
    e.preventDefault();
    const text = chatText.trim();
    if (!text) return;
    if (chatScope === "private" && !recipientId) return;
    onSendChat({
      scope: chatScope,
      text,
      recipientId: chatScope === "private" ? recipientId : undefined,
    });
    setChatText("");
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadError("");
    if (file.size > 10 * 1024 * 1024) {
      setUploadError("Max file size is 10 MB.");
      return;
    }
    setUploading(true);
    try {
      const dataBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      await meetApi.uploadFile(
        meetingCode,
        {
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          dataBase64,
        },
        wsToken
      );
    } catch (err) {
      setUploadError(err?.message || "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const handleTranslateMessage = async (msg) => {
    if (!msg?.text || translatingId === msg.id) return;
    setTranslatingId(msg.id);
    try {
      const res = await meetApi.translateText({ text: msg.text, targetLang }, wsToken);
      if (res?.translatedText) {
        setTranslations((prev) => ({ ...prev, [msg.id]: res.translatedText }));
      }
    } catch (err) {
      setTranslations((prev) => ({
        ...prev,
        [msg.id]: err?.message || "Translation unavailable",
      }));
    } finally {
      setTranslatingId("");
    }
  };

  const handleLaunchPoll = (e) => {
    e.preventDefault();
    const cleanOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!pollQuestion.trim() || cleanOpts.length < 2) {
      setPollError(`${mt.pollQuestionPlaceholder} (2+ ${mt.pollOptionPlaceholder})`);
      return;
    }
    setPollError("");
    onCreatePoll(pollQuestion.trim(), cleanOpts);
    setPollQuestion("");
    setPollOptions(["", ""]);
  };

  const handleAskQaSubmit = (e) => {
    e.preventDefault();
    if (!qaQuestion.trim()) return;
    onAskQa(qaQuestion.trim());
    setQaQuestion("");
  };

  return (
    <div className="flex flex-col h-full bg-[#0F172A] text-slate-100">
      {/* Header + Tabs */}
      <div className="border-b border-slate-800 shrink-0">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-1.5">
            {[
              { id: "chat", label: mt.chat, Icon: MessageSquare },
              { id: "polls", label: mt.polls, Icon: BarChart3 },
              { id: "qa", label: mt.qa, Icon: HelpCircle },
            ].map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  tab === id
                    ? "bg-[#155E75] text-white"
                    : "text-slate-400 hover:bg-slate-800 hover:text-white"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* TAB 1: CHAT */}
      {tab === "chat" && (
        <>
          {/* Search bar */}
          <div className="px-3 py-2 border-b border-slate-800 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 right-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={mt.searchChat}
                className="w-full rounded-xl bg-slate-900 border border-slate-700 pr-8 pl-3 py-1.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#0891B2]"
              />
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {filteredChat.map((msg) => {
              const isAnnouncement = msg.scope === "announcement";
              const isPrivate = msg.scope === "private";
              return (
                <div
                  key={msg.id}
                  className={`rounded-xl p-3 text-xs space-y-1.5 border ${
                    isAnnouncement
                      ? "bg-cyan-950/60 border-[#0891B2]"
                      : isPrivate
                      ? "bg-amber-950/30 border-amber-700/50"
                      : "bg-slate-900 border-slate-800"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                      {isAnnouncement && <Megaphone className="w-3.5 h-3.5 text-[#A5F3FC] shrink-0" />}
                      <span className="font-bold text-[#A5F3FC] truncate">{msg.senderName}</span>
                      {isPrivate && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-900/50 text-amber-200 flex items-center gap-0.5">
                          <Lock className="w-2.5 h-2.5" />
                          {mt.privateTo}: {msg.recipientName}
                        </span>
                      )}
                      {isAnnouncement && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#155E75] text-white">
                          {mt.sendAnnouncement}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!msg.deleted && msg.text && !msg.file && (
                        <button
                          type="button"
                          onClick={() => handleTranslateMessage(msg)}
                          title={mt.translateMsg}
                          className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-[#A5F3FC]"
                        >
                          {translatingId === msg.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Languages className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                      {isHost && !msg.deleted && (
                        <button
                          type="button"
                          onClick={() => onDeleteChat(msg.id)}
                          title={mt.deleteMsg}
                          className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {msg.deleted ? (
                    <p className="italic text-slate-500">{mt.messageDeleted}</p>
                  ) : msg.file ? (
                    <a
                      href={meetApi.getFileDownloadUrl(msg.file.url, wsToken)}
                      download={msg.file.name}
                      className="flex items-center justify-between gap-2 rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-2 text-cyan-200"
                    >
                      <span className="truncate font-medium">{msg.file.name}</span>
                      <Download className="w-4 h-4 shrink-0" />
                    </a>
                  ) : (
                    <>
                      <p className="text-slate-100 whitespace-pre-wrap break-words leading-relaxed">
                        {msg.text}
                      </p>
                      {translations[msg.id] && (
                        <div className="mt-1.5 pt-1.5 border-t border-slate-700/80 space-y-0.5">
                          <span className="text-[10px] font-bold text-[#A5F3FC]">
                            {mt.translatedText} ({targetLang.toUpperCase()}):
                          </span>
                          <p className="text-cyan-100 whitespace-pre-wrap break-words leading-relaxed">
                            {translations[msg.id]}
                          </p>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {/* Chat Composer */}
          <form
            onSubmit={handleSendChatSubmit}
            className="p-3 border-t border-slate-800 space-y-2 shrink-0 bg-slate-950/50"
          >
            <div className="flex items-center gap-1.5 flex-wrap">
              <select
                value={chatScope}
                onChange={(e) => setChatScope(e.target.value)}
                style={{ minHeight: "auto" }}
                className="rounded-lg bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] text-slate-200"
              >
                {canSendPublic && <option value="public">{mt.publicChat}</option>}
                {canSendPrivate && otherParticipants.length > 0 && (
                  <option value="private">{mt.privateTo}</option>
                )}
                {isHost && <option value="announcement">{mt.sendAnnouncement}</option>}
              </select>

              {chatScope === "private" && (
                <select
                  value={recipientId}
                  onChange={(e) => setRecipientId(e.target.value)}
                  style={{ minHeight: "auto" }}
                  className="flex-1 rounded-lg bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] text-slate-200"
                >
                  <option value="">--</option>
                  {otherParticipants.map((p) => (
                    <option key={p.participantId} value={p.participantId}>
                      {p.displayName}
                    </option>
                  ))}
                </select>
              )}

              {canShareFile && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.docx"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    title={mt.shareFile}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                  >
                    {uploading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Paperclip className="w-3.5 h-3.5" />
                    )}
                  </button>
                </>
              )}
            </div>

            {uploadError && <p className="text-[11px] text-red-400">{uploadError}</p>}

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                disabled={!canSendPublic && !canSendPrivate && !isHost}
                placeholder={mt.sendMessagePlaceholder}
                className="flex-1 rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#0891B2] disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!chatText.trim() || (chatScope === "private" && !recipientId)}
                className="p-2.5 rounded-xl bg-[#155E75] hover:bg-[#0E7490] text-white disabled:opacity-40"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        </>
      )}

      {/* TAB 2: POLLS */}
      {tab === "polls" && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {isHost && (
            <form
              onSubmit={handleLaunchPoll}
              className="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2.5"
            >
              <h3 className="text-xs font-bold text-[#A5F3FC]">{mt.createPoll}</h3>
              <input
                type="text"
                value={pollQuestion}
                onChange={(e) => setPollQuestion(e.target.value)}
                placeholder={mt.pollQuestionPlaceholder}
                className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-xs text-white"
              />
              {pollOptions.map((opt, idx) => (
                <input
                  key={idx}
                  type="text"
                  value={opt}
                  onChange={(e) => {
                    const copy = [...pollOptions];
                    copy[idx] = e.target.value;
                    setPollOptions(copy);
                  }}
                  placeholder={`${mt.pollOptionPlaceholder} ${idx + 1}`}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-1.5 text-xs text-white"
                />
              ))}
              {pollError && <p className="text-[11px] text-amber-300">{pollError}</p>}
              <div className="flex items-center justify-between gap-2">
                {pollOptions.length < 6 && (
                  <button
                    type="button"
                    onClick={() => setPollOptions((prev) => [...prev, ""])}
                    className="text-xs text-[#A5F3FC] hover:underline flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {mt.addOption}
                  </button>
                )}
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-lg bg-[#155E75] hover:bg-[#0E7490] text-white text-xs font-bold mr-auto"
                >
                  {mt.launchPoll}
                </button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {polls.map((poll) => {
              const totalVotes = poll.options.reduce((sum, o) => sum + (o.votes || 0), 0);
              const myVote = poll.voterIds?.[selfId];
              return (
                <div
                  key={poll.id}
                  className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-xs font-bold text-white">{poll.question}</h4>
                    {isHost && !poll.isClosed && (
                      <button
                        type="button"
                        onClick={() => onClosePoll(poll.id)}
                        className="text-[10px] px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 shrink-0"
                      >
                        {mt.closePoll}
                      </button>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {poll.options.map((opt) => {
                      const pct = totalVotes > 0 ? Math.round((opt.votes / totalVotes) * 100) : 0;
                      const selected = myVote === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={poll.isClosed}
                          onClick={() => onVotePoll(poll.id, opt.id)}
                          className={`w-full text-right rounded-lg border px-3 py-2 text-xs relative overflow-hidden transition-colors ${
                            selected
                              ? "border-[#0891B2] bg-cyan-950/50"
                              : "border-slate-800 bg-slate-800/50 hover:border-slate-600"
                          }`}
                        >
                          <div
                            className="absolute inset-y-0 right-0 bg-[#0891B2]/25 pointer-events-none"
                            style={{ width: `${pct}%` }}
                          />
                          <div className="relative flex items-center justify-between gap-2">
                            <span className="font-medium">{opt.text}</span>
                            <span className="text-[11px] text-slate-300 font-mono">
                              {opt.votes} ({pct}%)
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {totalVotes} {mt.votes}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: Q&A */}
      {tab === "qa" && (
        <>
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {qa.map((item) => {
              const upvoted = (item.upvoterIds || []).includes(selfId);
              return (
                <div
                  key={item.id}
                  className="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <span className="text-[11px] font-bold text-[#A5F3FC]">{item.authorName}</span>
                      <p className="text-slate-100 leading-relaxed">{item.question}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpvoteQa(item.id)}
                      className={`px-2 py-1 rounded-lg border text-[11px] flex items-center gap-1 shrink-0 ${
                        upvoted
                          ? "bg-[#155E75] border-[#0891B2] text-white"
                          : "bg-slate-800 border-slate-700 text-slate-300"
                      }`}
                    >
                      <ThumbsUp className="w-3 h-3" />
                      <span>{(item.upvoterIds || []).length}</span>
                    </button>
                  </div>

                  {item.answer ? (
                    <div className="rounded-lg bg-cyan-950/40 border border-cyan-900/60 p-2.5 space-y-0.5">
                      <span className="text-[10px] font-bold text-[#A5F3FC]">
                        {mt.roleHost}: {item.answeredBy}
                      </span>
                      <p className="text-cyan-50">{item.answer}</p>
                    </div>
                  ) : (
                    isHost && (
                      <div className="flex items-center gap-1.5 pt-1">
                        <input
                          type="text"
                          value={answerDrafts[item.id] || ""}
                          onChange={(e) =>
                            setAnswerDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          placeholder={mt.answerPlaceholder}
                          className="flex-1 rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const ans = (answerDrafts[item.id] || "").trim();
                            if (!ans) return;
                            onAnswerQa(item.id, ans);
                            setAnswerDrafts((prev) => ({ ...prev, [item.id]: "" }));
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[#155E75] hover:bg-[#0E7490] text-white text-[11px] font-semibold"
                        >
                          {mt.sendAnswer}
                        </button>
                      </div>
                    )
                  )}
                </div>
              );
            })}
          </div>

          <form
            onSubmit={handleAskQaSubmit}
            className="p-3 border-t border-slate-800 flex items-center gap-2 shrink-0 bg-slate-950/50"
          >
            <input
              type="text"
              value={qaQuestion}
              onChange={(e) => setQaQuestion(e.target.value)}
              placeholder={mt.askQuestionPlaceholder}
              className="flex-1 rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#0891B2]"
            />
            <button
              type="submit"
              disabled={!qaQuestion.trim()}
              className="p-2.5 rounded-xl bg-[#155E75] hover:bg-[#0E7490] text-white disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </>
      )}
    </div>
  );
}
