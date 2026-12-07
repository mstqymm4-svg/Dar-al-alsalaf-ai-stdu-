/**
 * DAR AL TAWHID — Smart Word & Sentence Highlight Overlay Layer (القسم 10)
 *
 * Overlays synchronized per-line sentence and word highlights directly over the PDF page
 * without altering the original PDF canvas layout.
 * Subscribes locally to intelligentAudioEngine so high-frequency word ticks ONLY re-render
 * this lightweight overlay — NEVER the PDF canvas, annotation layer, or viewer root!
 */

import React, { useState, useEffect, useMemo } from "react";
import { intelligentAudioEngine } from "@/lib/intelligentReader/audioEngine";
import { getHighlightColorConfig } from "@/lib/intelligentReader/readerSettings";
import { useT } from "@/lib/i18n";

function readHighlightState(snap, pageNumber, isAudioOpen) {
  const isAudioRunning =
    snap.playerState === "playing" ||
    snap.playerState === "paused" ||
    snap.playerState === "loading";
  const isThisPage =
    Boolean(isAudioOpen) &&
    isAudioRunning &&
    Number(snap.pageNumber) === Number(pageNumber);

  return {
    isActive: isThisPage,
    sentenceIndex: isThisPage ? Number(snap.sentenceIndex ?? -1) : -1,
    wordIndex: isThisPage ? Number(snap.wordIndex ?? -1) : -1,
  };
}

function SmartWordHighlightLayer({
  pageData,
  pageNumber,
  isAudioOpen = false,
  wordHighlightEnabled = true,
  sentenceHighlightEnabled = true,
  highlightColorId = "cyan",
  isAnnotationActive = false,
  onSelectSentenceOrWord,
}) {
  const t = useT();
  const resolvedPageNum = Number(pageNumber || pageData?.pageNumber || 0);

  const [hlState, setHlState] = useState(() =>
    readHighlightState(
      intelligentAudioEngine.getSnapshot(),
      resolvedPageNum,
      isAudioOpen
    )
  );

  useEffect(() => {
    const sync = (snap) => {
      const next = readHighlightState(snap, resolvedPageNum, isAudioOpen);
      setHlState((prev) =>
        prev.isActive === next.isActive &&
        prev.sentenceIndex === next.sentenceIndex &&
        prev.wordIndex === next.wordIndex
          ? prev
          : next
      );
    };

    sync(intelligentAudioEngine.getSnapshot());
    if (!isAudioOpen) return undefined;
    return intelligentAudioEngine.subscribe(sync);
  }, [resolvedPageNum, isAudioOpen]);

  const colorCfg = useMemo(
    () => getHighlightColorConfig(highlightColorId),
    [highlightColorId]
  );

  if (
    !pageData ||
    !Array.isArray(pageData.sentences) ||
    pageData.sentences.length === 0
  ) {
    return null;
  }

  const {
    isActive: isPlayingOrPaused,
    sentenceIndex: activeSentenceIndex,
    wordIndex: activeWordIndex,
  } = hlState;

  return (
    <div
      className="absolute inset-0 overflow-hidden select-none"
      style={{
        pointerEvents: isAnnotationActive ? "none" : "auto",
        zIndex: 12,
      }}
    >
      {pageData.sentences.map((sent, sIdx) => {
        const isCurrentSentence =
          isPlayingOrPaused && sIdx === activeSentenceIndex;
        const hasLineBoxes =
          Array.isArray(sent.lineBoxes) && sent.lineBoxes.length > 0;
        const fallbackBox =
          Array.isArray(sent.box2d) && sent.box2d.length >= 4
            ? sent.box2d
            : null;

        const lineRects = hasLineBoxes
          ? sent.lineBoxes
          : fallbackBox
          ? [
              {
                topPct: Math.max(0, Math.min(98, fallbackBox[0] / 10)),
                leftPct: Math.max(0, Math.min(98, fallbackBox[1] / 10)),
                widthPct: Math.max(
                  2,
                  Math.min(98, (fallbackBox[3] - fallbackBox[1]) / 10)
                ),
                heightPct: Math.max(
                  1.8,
                  Math.min(45, (fallbackBox[2] - fallbackBox[0]) / 10)
                ),
              },
            ]
          : [];

        return (
          <React.Fragment key={`sent-box-${sIdx}`}>
            {/* Per-Line Sentence Highlight Boxes */}
            {lineRects.map((rect, lIdx) => (
              <div
                key={`sent-line-${sIdx}-${lIdx}`}
                onClick={(e) => {
                  if (isAnnotationActive) return;
                  e.stopPropagation();
                  onSelectSentenceOrWord?.(sIdx, 0, resolvedPageNum, pageData);
                }}
                title={
                  t.readerTapToReadSentence ||
                  "اضغط لبدء القراءة الصوتية من هذه الجملة"
                }
                className="absolute transition-colors duration-100 rounded-md cursor-pointer group"
                style={{
                  top: `${rect.topPct}%`,
                  left: `${rect.leftPct}%`,
                  width: `${rect.widthPct}%`,
                  height: `${rect.heightPct}%`,
                  backgroundColor:
                    isCurrentSentence && sentenceHighlightEnabled
                      ? colorCfg.sentenceBg
                      : "transparent",
                  border:
                    isCurrentSentence && sentenceHighlightEnabled
                      ? `1.5px solid ${colorCfg.wordBorder}`
                      : "1px solid transparent",
                  boxShadow:
                    isCurrentSentence && sentenceHighlightEnabled
                      ? `0 0 8px ${colorCfg.sentenceBg}`
                      : "none",
                  zIndex: 12,
                }}
              >
                {!isCurrentSentence && !isAnnotationActive && (
                  <div className="w-full h-full opacity-0 group-hover:opacity-100 transition-opacity rounded-md border border-dashed border-[#0891B2]/45 bg-[#A5F3FC]/10" />
                )}
              </div>
            ))}

            {/* Individual Word Boxes */}
            {Array.isArray(sent.words) &&
              sent.words.map((wObj, wIdx) => {
                if (!wObj?.rect) return null;
                const resolvedWordIdx =
                  typeof wObj.wordIndex === "number" ? wObj.wordIndex : wIdx;
                const isCurrentWord =
                  isCurrentSentence &&
                  wordHighlightEnabled &&
                  resolvedWordIdx === activeWordIndex;
                const isUncertainWord = Boolean(wObj.isUncertain);

                return (
                  <div
                    key={wObj.wordId || `word-box-${sIdx}-${wIdx}`}
                    data-word-id={wObj.wordId || `w_p${resolvedPageNum}_s${sIdx}_w${resolvedWordIdx}`}
                    data-word-index={resolvedWordIdx}
                    data-uncertain={isUncertainWord ? "true" : "false"}
                    onClick={(e) => {
                      if (isAnnotationActive) return;
                      e.stopPropagation();
                      onSelectSentenceOrWord?.(
                        sIdx,
                        resolvedWordIdx,
                        resolvedPageNum,
                        pageData
                      );
                    }}
                    title={
                      isUncertainWord
                        ? `${t.readerUncertainWordTip || "كلمة غير مؤكدة في الاستخراج — لم يتم تخمينها"}${wObj.word ? ` (${wObj.word})` : ""}`
                        : wObj.word
                        ? (t.readerReadFromWord || "اقرأ من: {word}").replace(
                            "{word}",
                            wObj.word
                          )
                        : t.readerTapToReadWord || "اضغط للقراءة من هذه الكلمة"
                    }
                    className={`absolute rounded-[4px] cursor-pointer ${
                      !isCurrentWord && !isAnnotationActive
                        ? "hover:bg-[#0891B2]/25 hover:ring-1 hover:ring-[#0891B2]"
                        : ""
                    }`}
                    style={{
                      top: `${wObj.rect.topPct}%`,
                      left: `${wObj.rect.leftPct}%`,
                      width: `${wObj.rect.widthPct}%`,
                      height: `${wObj.rect.heightPct}%`,
                      backgroundColor: isCurrentWord
                        ? colorCfg.wordBg
                        : isUncertainWord
                        ? "rgba(245, 158, 11, 0.12)"
                        : undefined,
                      borderBottom: isCurrentWord
                        ? `3px solid ${colorCfg.wordBorder}`
                        : isUncertainWord
                        ? "2px dashed rgba(245, 158, 11, 0.75)"
                        : undefined,
                      boxShadow: isCurrentWord
                        ? `0 2px 6px ${colorCfg.wordBg}`
                        : undefined,
                      transform: isCurrentWord ? "scale(1.04)" : undefined,
                      zIndex: isCurrentWord ? 18 : 15,
                    }}
                  />
                );
              })}
          </React.Fragment>
        );
      })}
    </div>
  );
}

export default React.memo(SmartWordHighlightLayer);
