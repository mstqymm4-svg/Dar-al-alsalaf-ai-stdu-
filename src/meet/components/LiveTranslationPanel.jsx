import React, { useEffect, useRef, useState } from "react";
import { Languages, Mic, MicOff, FileText, Globe, X, Loader2, Info } from "lucide-react";
import { meetApi } from "../services/meetApi";

const SPEECH_LANG_MAP = {
  ar: "ar-SA",
  en: "en-US",
  ur: "ur-PK",
  hi: "hi-IN",
  tr: "tr-TR",
  fr: "fr-FR",
};

export default function LiveTranslationPanel({
  lang,
  setLang,
  languages,
  targetLang,
  setTargetLang,
  captions,
  chat,
  wsToken,
  mt,
  onBroadcastCaption,
  onClose,
}) {
  const [capturing, setCapturing] = useState(false);
  const [summary, setSummary] = useState("");
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState("");
  const [translatedCaptions, setTranslatedCaptions] = useState({});
  const recognitionRef = useRef(null);
  const translatedKeysRef = useRef(new Set());

  const SpeechRecognitionCtor =
    typeof window !== "undefined"
      ? window.SpeechRecognition || window.webkitSpeechRecognition || null
      : null;

  // Reset caption translation cache when target language changes
  useEffect(() => {
    translatedKeysRef.current = new Set();
    setTranslatedCaptions({});
  }, [targetLang]);

  // Auto-translate new incoming captions into targetLang
  useEffect(() => {
    const latest = captions[captions.length - 1];
    if (!latest) return;
    const cacheKey = `${latest.id}:${targetLang}`;
    if (translatedKeysRef.current.has(cacheKey)) return;
    if (latest.sourceLang === targetLang) return;
    translatedKeysRef.current.add(cacheKey);
    let active = true;
    meetApi
      .translateText({ text: latest.text, targetLang }, wsToken)
      .then((res) => {
        if (active && res?.translatedText) {
          setTranslatedCaptions((prev) => ({ ...prev, [latest.id]: res.translatedText }));
        }
      })
      .catch(() => {
        translatedKeysRef.current.delete(cacheKey);
      });
    return () => {
      active = false;
    };
  }, [captions, targetLang, wsToken]);

  // Clean up speech recognition on unmount
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {}
      recognitionRef.current = null;
    };
  }, []);

  const toggleSpeechCapture = () => {
    if (!SpeechRecognitionCtor) return;
    if (capturing) {
      try {
        recognitionRef.current?.stop();
      } catch {}
      recognitionRef.current = null;
      setCapturing(false);
      return;
    }

    try {
      const rec = new SpeechRecognitionCtor();
      rec.lang = SPEECH_LANG_MAP[lang] || "ar-SA";
      rec.continuous = true;
      rec.interimResults = false;
      rec.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) {
            const transcript = String(event.results[i][0]?.transcript || "").trim();
            if (transcript) {
              onBroadcastCaption(transcript, lang);
            }
          }
        }
      };
      rec.onerror = () => {
        setCapturing(false);
      };
      rec.onend = () => {
        setCapturing(false);
      };
      rec.start();
      recognitionRef.current = rec;
      setCapturing(true);
    } catch {
      setCapturing(false);
    }
  };

  const handleGenerateSummary = async () => {
    setSummarizing(true);
    setSummaryError("");
    try {
      const entries = [
        ...captions.map((c) => ({ speaker: c.speakerName, text: c.text })),
        ...chat
          .filter((m) => m.scope !== "private" && !m.deleted && m.text)
          .map((m) => ({ speaker: m.senderName, text: m.text })),
      ];
      const res = await meetApi.summarizeMeeting({ entries, targetLang }, wsToken);
      setSummary(res?.summary || "");
    } catch (err) {
      setSummaryError(err?.message || "Unable to generate summary.");
    } finally {
      setSummarizing(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#0F172A] text-slate-100">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-2 font-bold text-sm">
          <Languages className="w-4 h-4 text-[#A5F3FC]" />
          <span>{mt.translation}</span>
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
        {/* Independent 6-Language UI Selector (Text & Font Only — Layout Locked) */}
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-2.5">
          <label className="text-xs font-bold text-[#A5F3FC] flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5" />
            <span>{mt.interfaceLanguage}</span>
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {languages.map((l) => (
              <button
                key={l.code}
                type="button"
                onClick={() => setLang(l.code)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                  lang === l.code
                    ? "bg-[#155E75] border-[#A5F3FC] text-white"
                    : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>
        </div>

        {/* Translation Target Language */}
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-2">
          <label className="text-xs font-bold text-slate-300 block">{mt.targetTranslationLang}</label>
          <select
            value={targetLang}
            onChange={(e) => setTargetLang(e.target.value)}
            style={{ minHeight: "auto" }}
            className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-xs text-white"
          >
            {languages.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        {/* Live Captions Speech Capture */}
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-2.5">
          <h3 className="text-xs font-bold text-[#A5F3FC]">{mt.liveCaptions}</h3>
          {SpeechRecognitionCtor ? (
            <button
              type="button"
              onClick={toggleSpeechCapture}
              className={`w-full py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors ${
                capturing
                  ? "bg-red-600 hover:bg-red-700 text-white"
                  : "bg-[#0891B2] hover:bg-[#0E7490] text-white"
              }`}
            >
              {capturing ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span>{capturing ? mt.stopCaptions : mt.startCaptions}</span>
            </button>
          ) : (
            <div className="rounded-lg bg-slate-800/80 border border-slate-700 p-2.5 text-[11px] text-slate-300 flex items-start gap-2">
              <Info className="w-4 h-4 text-[#A5F3FC] shrink-0 mt-0.5" />
              <span>{mt.captionsUnavailable}</span>
            </div>
          )}

          {/* Captions Feed (Original & Translated strictly separated) */}
          {captions.length > 0 && (
            <div className="space-y-2 max-h-56 overflow-y-auto pt-1">
              {captions.slice(-25).map((cap) => (
                <div
                  key={cap.id}
                  className="rounded-lg bg-slate-800/70 border border-slate-700 p-2.5 text-xs space-y-1"
                >
                  <div className="text-[10px] font-bold text-[#A5F3FC]">{cap.speakerName}</div>
                  <div className="text-slate-200">
                    <span className="text-[10px] text-slate-400 ml-1">[{mt.originalText}]</span>
                    {cap.text}
                  </div>
                  {translatedCaptions[cap.id] && (
                    <div className="text-cyan-100 pt-1 border-t border-slate-700">
                      <span className="text-[10px] text-[#A5F3FC] ml-1">
                        [{mt.translatedText}]
                      </span>
                      {translatedCaptions[cap.id]}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Optional Translated Meeting Summary */}
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-2.5">
          <button
            type="button"
            disabled={summarizing}
            onClick={handleGenerateSummary}
            className="w-full py-2.5 rounded-xl bg-[#155E75] hover:bg-[#0E7490] text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {summarizing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileText className="w-4 h-4" />
            )}
            <span>{summarizing ? mt.generatingSummary : mt.generateSummary}</span>
          </button>

          {summaryError && <p className="text-[11px] text-red-400">{summaryError}</p>}

          {summary && (
            <div className="rounded-lg bg-slate-800/80 border border-slate-700 p-3 text-xs text-slate-100 whitespace-pre-wrap leading-relaxed">
              {summary}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
