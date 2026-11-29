/**
 * DAR AL TAWHID — Backend PDF Image OCR Service (`server/ocrService.ts`)
 *
 * Integrates `tesseract.js` (`urd+ara` bilingual recognition with paragraph, line, and word
 * bounding-box extraction) alongside Gemini Vision OCR and PDF layer reconciliation.
 *
 * Guarantees:
 * 1. Multi-stage separation between raw OCR output (`originalExtractedText`) and cleaned,
 *    Nastaliq-normalized text (`ocrCorrectedText`, `originalText`, `cleanedPronunciationText`).
 * 2. Strict Nastaliq Urdu & Arabic Unicode NFC normalization:
 *    - Preserves Heh Goal (ہ U+06C1) vs Do-Chashmi Heh (ھ U+06BE), Farsi Yeh (ی U+06CC) vs Bari Ye (ے U+06D2),
 *      Keheh (ک U+06A9), Gaf (گ U+06AF), and Noon Ghunna (ں U+06BA).
 *    - Prevents character concatenation across ZWNJ (\u200C) and strictly word-final letters (ے، ں، ۃ، ة).
 *    - Prevents character fragmentation on aspirated Urdu digraphs (بھ، پھ، تھ، ٹھ، جھ، چھ، دھ، ڈھ، ڑھ، کھ، گھ)
 *      and detached word-final letters.
 * 3. Rich UI Coordinate Metadata at Block, Line, and Word levels:
 *    - `box2d`: `[ymin, xmin, ymax, xmax]` normalized to `0..1000`
 *    - `rect`: `{ topPct, leftPct, widthPct, heightPct }` (`0..100%` for direct UI overlay rendering)
 *    - `bbox`: `{ x0, y0, x1, y1, width, height }` (pixel coordinates relative to the source image)
 *    - `lineItems`: RTL-ordered word coordinate items for 1-to-1 sentence/word highlighting in the reader UI
 *    - `words`: Structured word tokens with individual bounding boxes and confidence scores
 */

import { GoogleGenAI, Type } from "@google/genai";
import Tesseract from "tesseract.js";

// ─── Coordinate & Cleaned JSON Interfaces for the UI Layer ───

export interface PixelBoundingBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  width: number;
  height: number;
}

export interface UiPercentageRect {
  topPct: number;
  leftPct: number;
  widthPct: number;
  heightPct: number;
}

export interface OcrWordCoordinateItem {
  str: string;
  rawPdfStr: string;
  normX: number;
  normY: number;
  normW: number;
  normH: number;
  confidence: number;
  box2d: [number, number, number, number];
  rect: UiPercentageRect;
  bbox: PixelBoundingBox;
}

export interface OcrUiWordToken {
  word: string;
  text: string;
  rawText: string;
  wordIndex: number;
  confidence: number;
  box2d: [number, number, number, number];
  rect: UiPercentageRect;
  bbox: PixelBoundingBox;
}

export interface OcrLineMetadata {
  lineIndex: number;
  rawText: string;
  text: string;
  confidence: number;
  box2d: [number, number, number, number];
  rect: UiPercentageRect;
  bbox: PixelBoundingBox;
  words: OcrUiWordToken[];
}

export type OcrSegmentBlockType =
  | "heading"
  | "quran"
  | "hadith"
  | "dua"
  | "arabic_quote"
  | "urdu_body"
  | "footnote";

export interface OcrCleanedBlock {
  blockIndex: number;
  blockType: OcrSegmentBlockType;
  language: "ur" | "ar";
  originalExtractedText: string;
  ocrCorrectedText: string;
  originalText: string;
  cleanedPronunciationText: string;
  confidence: number;
  surahNumber: number;
  ayahNumber: number;
  box2d: [number, number, number, number];
  rect: UiPercentageRect;
  bbox: PixelBoundingBox;
  lineItems: OcrWordCoordinateItem[];
  lines: OcrLineMetadata[];
  words: OcrUiWordToken[];
}

export interface OcrPageRequestParams {
  imageBase64: string;
  mimeType?: string;
  pageNumber?: number;
  imageWidth?: number;
  imageHeight?: number;
  rawPdfTextHint?: string;
  preferLocalOcr?: boolean;
}

export interface OcrPageResponsePayload {
  ok: boolean;
  engine: string;
  pageNumber: number;
  primaryLanguage: "ur" | "ar";
  qualityScore: number;
  hasOcrWarnings: boolean;
  ocrWarningMessage: string;
  detectedAnomalies: string[];
  coordinateSpace: {
    imageWidth: number;
    imageHeight: number;
    normalizedScale: 1000;
    percentageScale: 100;
  };
  blocks: OcrCleanedBlock[];
  fallbackToRawText?: boolean;
}

// ─── Linguistic & Orthographic Constants ───

const STRICTLY_WORD_FINAL_SERVER = new Set(["ے", "ں", "ة", "ى", "ۃ"]);
const NON_CONNECTING_AFTER_SERVER = new Set([
  "ا",
  "آ",
  "أ",
  "إ",
  "ٱ",
  "د",
  "ڈ",
  "ذ",
  "ر",
  "ڑ",
  "ز",
  "ژ",
  "و",
  "ؤ",
  "ے",
  "ں",
  "ة",
  "ۃ",
  "ى",
]);

const KNOWN_WORDS_SERVER_LIST = [
  "کے", "کی", "کا", "کو", "سے", "نے", "پر", "میں", "ہے", "ہیں",
  "تھا", "تھے", "تھی", "اور", "یہ", "وہ", "اس", "ان", "اب", "جب",
  "تب", "سب", "رب", "دل", "دم", "غم", "کم", "ہم", "تم", "جو", "تو",
  "بھی", "ہی", "نہ", "نا", "کہ", "ہر", "اک", "ایک", "دو", "تین", "چار", "پانچ",
  "آپ", "خود", "کچھ", "کوئی", "کس", "کسی", "کون", "کیا", "کیوں", "کیسے",
  "کہاں", "جہاں", "وہاں", "یہاں", "اگر", "مگر", "لیکن", "بلکہ", "تاکہ",
  "کیونکہ", "چونکہ", "لہذا", "یعنی", "صرف", "فقط", "بالکل",
  "بہت", "زیادہ", "تھوڑا", "پورا", "سارا", "سارے", "ساری", "اپنا", "اپنے", "اپنی",
  "ہمارا", "ہمارے", "ہماری", "تمہارا", "تمہارے", "تمہاری", "جن", "جنہیں", "جس", "جسے",
  "اندر", "باہر", "اوپر", "نیچے", "آگے", "پیچھے", "پہلے", "بعد", "ساتھ", "بغیر", "لیے",
  "ہو", "ہوا", "ہوئے", "ہوئی", "ہوتا", "ہوتے", "ہوتی", "ہونا", "ہونے", "ہوگا", "ہوگی", "ہوں",
  "کر", "کرا", "کرے", "کریں", "کرتا", "کرتے", "کرتی", "کرنا", "کرنے", "کیے",
  "رہا", "رہے", "رہی", "رہنا", "رہتا", "رہتے", "رہتی", "جائے", "جائیں", "جاتا", "جاتے", "جاتی",
  "آیا", "آئے", "آئی", "آتا", "آتے", "آتی", "آنا", "آنے", "لانا", "لانے", "لاتا", "لاتے",
  "دیا", "دیے", "دیتا", "دیتے", "دیتی", "دینا", "دینے", "لیا", "لیتا", "لیتے", "لینا",
  "کہا", "کہتے", "کہتا", "کہتی", "کہنا", "فرمایا", "فرماتے", "سمجھنا", "سمجھتا", "سمجھتے",
  "چاہیے", "سکتا", "سکتے", "سکتی", "لگا", "لگے", "لگی", "پڑا", "پڑے", "پڑی", "پیدا",
  "وسوسہ", "وسوسے", "وساوس", "شیطان", "شیاطین", "انسان", "مسلمان", "مسلمانوں",
  "مومن", "مومنین", "ایمان", "اسلام", "قرآن", "حدیث", "سنت", "نماز", "روزہ", "زکوۃ", "حج",
  "علاج", "شفا", "ذکر", "اذکار", "دعا", "دعائیں", "توبہ", "استغفار", "اللہ", "تعالیٰ", "تعالی",
  "رسول", "نبی", "کریم", "صحابہ", "کرام", "رضی", "عنہ", "عنہم", "عنہا", "رحمہ",
  "ہتھیار", "ذریعے", "ذریعہ", "دلوں", "شکوک", "شبہات", "شک", "شبہ", "اتنا", "مضبوط",
  "متاثر", "نہیں", "کبھی", "ایسے", "ایسا", "ایسی", "خیالات", "خیال", "زبان", "گوارا",
  "عرض", "برا", "خوفزدہ", "خوف", "خالص", "علامت", "بات", "روشن", "دلیل", "طریقہ",
  "عقیدہ", "فائدہ", "قاعدہ", "مسئلہ", "مسائل", "حکم", "احکام", "علم", "علماء", "کتاب",
  "من", "عن", "في", "فى", "على", "إلى", "مع", "بين", "عند", "حتى", "قد", "لا", "ما", "هو", "هي", "هم",
  "ثم", "بل", "أن", "إن", "قال", "كان", "كانت", "ذلك", "ذلک", "هذا", "هذه", "الذي", "التي", "الذين",
  "الحمد", "للہ", "لله", "الله", "اللهم", "العالمین", "العالمين", "الرحمن", "الرحیم", "الرحيم",
  "صریح", "صريح", "الایمان", "الإيمان", "شر", "الوسواس", "الخناس", "یوسوس", "يوسوس",
  "صدور", "الناس", "اعوذ", "أعوذ", "برب", "كيف", "کیف", "تنقذ", "نفسك", "نفسک", "ورطة", "ورطۃ",
  "الوسوسة", "الوسوسۃ", "الشيطان", "واضع", "خطمه", "قلب", "ابن", "آدم", "حاشية", "حاشیہ",
  "نیت", "نیتوں", "نیتیں", "اخلاص", "اعمال", "عمل", "مقصد", "مقاصد", "بندہ", "بندے", "ثواب", "اجر", "ہجرت", "دنیا", "آخرت",
];

const KNOWN_WORDS_SERVER_SET = new Set(KNOWN_WORDS_SERVER_LIST);
const SORTED_KNOWN_WORDS_SERVER = [...KNOWN_WORDS_SERVER_LIST]
  .filter((w) => w.length >= 2)
  .sort((a, b) => b.length - a.length);

const DUAL_JOINING_SERVER_REGEX = /^[بپتٹثجچحخسشصضطظعغفقکكگلمنہهھیيئ]$/;
const SINGLE_LETTER_SERVER_REGEX = /^[\u0600-\u06FF\u0750-\u077F][\u064B-\u065F\u0670]*$/;

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

// ─── Coordinate Conversion Helpers ───

export function normalizePixelBboxToCoordinates(
  rawBbox: { x0?: number; y0?: number; x1?: number; y1?: number } | null | undefined,
  imgW: number,
  imgH: number,
  fallbackBox2d: [number, number, number, number] = [80, 70, 200, 930]
): {
  box2d: [number, number, number, number];
  rect: UiPercentageRect;
  bbox: PixelBoundingBox;
} {
  const safeW = Math.max(100, Number(imgW) || 1190);
  const safeH = Math.max(100, Number(imgH) || 1684);

  let ymin = fallbackBox2d[0];
  let xmin = fallbackBox2d[1];
  let ymax = fallbackBox2d[2];
  let xmax = fallbackBox2d[3];

  if (
    rawBbox &&
    typeof rawBbox.x0 === "number" &&
    typeof rawBbox.y0 === "number" &&
    typeof rawBbox.x1 === "number" &&
    typeof rawBbox.y1 === "number"
  ) {
    ymin = Math.max(0, Math.min(985, Math.round((rawBbox.y0 / safeH) * 1000)));
    xmin = Math.max(0, Math.min(985, Math.round((rawBbox.x0 / safeW) * 1000)));
    ymax = Math.max(ymin + 14, Math.min(998, Math.round((rawBbox.y1 / safeH) * 1000)));
    xmax = Math.max(xmin + 14, Math.min(998, Math.round((rawBbox.x1 / safeW) * 1000)));
  }

  const box2d: [number, number, number, number] = [ymin, xmin, ymax, xmax];
  const rect: UiPercentageRect = {
    topPct: Math.round((ymin / 10) * 100) / 100,
    leftPct: Math.round((xmin / 10) * 100) / 100,
    widthPct: Math.max(1.2, Math.round(((xmax - xmin) / 10) * 100) / 100),
    heightPct: Math.max(1.4, Math.round(((ymax - ymin) / 10) * 100) / 100),
  };

  const x0 = Math.round((xmin / 1000) * safeW);
  const y0 = Math.round((ymin / 1000) * safeH);
  const x1 = Math.round((xmax / 1000) * safeW);
  const y1 = Math.round((ymax / 1000) * safeH);

  return {
    box2d,
    rect,
    bbox: {
      x0,
      y0,
      x1,
      y1,
      width: Math.max(4, x1 - x0),
      height: Math.max(4, y1 - y0),
    },
  };
}

export function buildProportionalWordCoordinatesFromBox2d(
  words: string[],
  box2d: [number, number, number, number],
  imgW: number,
  imgH: number,
  confidence = 90
): {
  lineItems: OcrWordCoordinateItem[];
  uiWords: OcrUiWordToken[];
} {
  const cleanWords = words.filter(Boolean);
  if (cleanWords.length === 0) {
    return { lineItems: [], uiWords: [] };
  }

  const [ymin, xmin, ymax, xmax] = box2d;
  const totalWidth = Math.max(40, xmax - xmin);
  const normH = Math.max(16, ymax - ymin);
  const totalCharWeight = Math.max(
    1,
    cleanWords.reduce((sum, w) => sum + Math.max(2, w.length), 0)
  );

  let rtlCursorMaxX = xmax;
  const lineItems: OcrWordCoordinateItem[] = [];
  const uiWords: OcrUiWordToken[] = [];

  for (let idx = 0; idx < cleanWords.length; idx++) {
    const w = cleanWords[idx];
    const weight = Math.max(2, w.length) / totalCharWeight;
    const normW = Math.max(12, Math.min(totalWidth, Math.round(totalWidth * weight)));
    const normX = Math.max(xmin, rtlCursorMaxX - normW);
    rtlCursorMaxX = Math.max(xmin, normX - 4);

    const wordBox2d: [number, number, number, number] = [
      ymin,
      normX,
      ymin + normH,
      Math.min(1000, normX + normW),
    ];
    const coords = normalizePixelBboxToCoordinates(null, imgW, imgH, wordBox2d);

    lineItems.push({
      str: w,
      rawPdfStr: w,
      normX,
      normY: ymin,
      normW,
      normH,
      confidence,
      box2d: coords.box2d,
      rect: coords.rect,
      bbox: coords.bbox,
    });

    uiWords.push({
      word: w,
      text: w,
      rawText: w,
      wordIndex: idx,
      confidence,
      box2d: coords.box2d,
      rect: coords.rect,
      bbox: coords.bbox,
    });
  }

  return { lineItems, uiWords };
}

// ─── Nastaliq Urdu & Arabic Unicode Normalization & Anti-Fragmentation / Anti-Concatenation ───

export function canonicalizeTextForLanguageServer(
  text: string,
  isArabic: boolean
): string {
  if (!text) return "";
  let s = String(text);
  if (isArabic) {
    s = s
      .replace(/\u06C1/g, "\u0647") // ہ -> ه
      .replace(/\u06A9/g, "\u0643") // ک -> ك
      .replace(/\u06CC/g, "\u064A") // ی -> ي
      .replace(/\u06D2/g, "\u0649") // ے -> ى
      .replace(/[\u06C2\u06C3]/g, "\u0629") // ۂ/ۃ -> ة
      .replace(/\u06D4/g, "."); // ۔ -> .
  } else {
    s = s
      .replace(/\u0643/g, "\u06A9") // ك -> ک
      .replace(/[\u0649\u064A]/g, "\u06CC") // ى / ي -> ی
      .replace(/\u0647/g, "\u06C1"); // ه -> ہ
  }
  try {
    return s.normalize("NFC");
  } catch {
    return s;
  }
}

export function scoreRtlPlausibilityServer(text: string): {
  score: number;
  recognizedWords: number;
  totalWords: number;
  initialFinalViolations: number;
} {
  const clean = String(text || "")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .trim();
  if (!clean) {
    return {
      score: 0,
      recognizedWords: 0,
      totalWords: 0,
      initialFinalViolations: 0,
    };
  }

  const words = clean
    .split(/\s+/)
    .map((w) => w.replace(/[۔.،؛؟!:"'«»﴿﴾\(\)\[\]—–-]/g, ""))
    .filter((w) => w.length >= 2);

  if (words.length === 0) {
    return {
      score: 0,
      recognizedWords: 0,
      totalWords: 0,
      initialFinalViolations: 0,
    };
  }

  let score = 0;
  let recognizedWords = 0;
  let initialFinalViolations = 0;

  for (const w of words) {
    const asAr = canonicalizeTextForLanguageServer(w, true);
    const asUr = canonicalizeTextForLanguageServer(w, false);

    if (
      KNOWN_WORDS_SERVER_SET.has(w) ||
      KNOWN_WORDS_SERVER_SET.has(asAr) ||
      KNOWN_WORDS_SERVER_SET.has(asUr)
    ) {
      score += 4;
      recognizedWords++;
      continue;
    }

    if (/^[ےںةۃھ]/.test(w)) {
      score -= 6;
      initialFinalViolations++;
      continue;
    }

    if (/^(?:ال|وال|بال|فال|كال|لل)[\u0621-\u06D3]{2,}$/.test(asAr)) {
      score += 3;
      recognizedWords++;
      continue;
    }

    if (
      /[ےںةۃى]$/.test(w) ||
      /(?:وں|یں|ات|ان|ین|ين|ون|ہا|ها|ہم|هم|کم|كم|نا|تہ|نہ|یہ)$/.test(w)
    ) {
      score += 2;
      recognizedWords++;
      continue;
    }

    if (w.length >= 4 && w.endsWith("لا") && !w.startsWith("ال")) {
      score -= 3;
    }
  }

  return {
    score,
    recognizedWords,
    totalWords: words.length,
    initialFinalViolations,
  };
}

function detectAndFixVisualRtlReversalServer(lineText: string): string {
  const line = String(lineText || "").trim();
  if (!line || line.length < 3 || !/[\u0600-\u06FF\u0750-\u077F]/.test(line)) {
    return line;
  }

  const forwardStats = scoreRtlPlausibilityServer(line);
  if (forwardStats.initialFinalViolations === 0) {
    return line;
  }

  const wholeReversed = [...line].reverse().join("");
  const wholeRevStats = scoreRtlPlausibilityServer(wholeReversed);

  const perTokenReversed = line
    .split(/\s+/)
    .map((tk) =>
      /[\u0600-\u06FF\u0750-\u077F]/.test(tk) ? [...tk].reverse().join("") : tk
    )
    .join(" ");
  const tokenRevStats = scoreRtlPlausibilityServer(perTokenReversed);

  let bestText = line;
  let bestScore = forwardStats.score;

  if (
    wholeRevStats.initialFinalViolations === 0 &&
    wholeRevStats.score >= bestScore + 6 &&
    wholeRevStats.recognizedWords > forwardStats.recognizedWords
  ) {
    bestText = wholeReversed;
    bestScore = wholeRevStats.score;
  }
  if (
    tokenRevStats.initialFinalViolations === 0 &&
    tokenRevStats.score >= bestScore + 6 &&
    tokenRevStats.recognizedWords > forwardStats.recognizedWords
  ) {
    bestText = perTokenReversed;
  }

  return bestText;
}

function segmentLetterRunServer(letterTokens: string[]): string[] {
  const n = letterTokens.length;
  if (n === 0) return [];
  if (n === 1) return [letterTokens[0]];

  const bases = letterTokens.map((t) =>
    t.replace(/[\u064B-\u065F\u0670۔،؛؟!:"'«»﴿﴾\(\)\[\]]/g, "")
  );

  const matchKnownWordAt = (startIdx: number): number => {
    if (letterTokens.length - startIdx < 2) return 0;
    const sub = bases
      .slice(startIdx, Math.min(letterTokens.length, startIdx + 10))
      .join("");
    for (const kw of SORTED_KNOWN_WORDS_SERVER) {
      if (sub.startsWith(kw)) {
        const afterIdx = startIdx + kw.length;
        const nextTwo = bases.slice(afterIdx, afterIdx + 2).join("");
        if ((nextTwo === "وں" || nextTwo === "یں") && kw.length >= 3) {
          return kw.length + 2;
        }
        return kw.length;
      }
    }
    return 0;
  };

  const resultWords: string[] = [];
  let currentWord = "";
  let currentClean = "";
  let idx = 0;

  while (idx < letterTokens.length) {
    if (!currentWord) {
      const matchLen = matchKnownWordAt(idx);
      if (matchLen >= 2) {
        let built = "";
        for (let m = 0; m < matchLen; m++) {
          built += letterTokens[idx + m];
          if (/[۔،؛؟!:]$/.test(letterTokens[idx + m])) {
            idx += m + 1;
            resultWords.push(built);
            built = "";
            break;
          }
        }
        if (built) {
          resultWords.push(built);
          idx += matchLen;
        }
        continue;
      }
    }

    const piece = letterTokens[idx];
    const baseChar = bases[idx];
    const hasTrailingPunct = /[۔،؛؟!:]$/.test(piece);

    currentWord += piece;
    currentClean += baseChar;
    idx++;

    if (hasTrailingPunct) {
      resultWords.push(currentWord);
      currentWord = "";
      currentClean = "";
      continue;
    }

    if (STRICTLY_WORD_FINAL_SERVER.has(baseChar) && currentClean.length >= 2) {
      resultWords.push(currentWord);
      currentWord = "";
      currentClean = "";
      continue;
    }

    if (baseChar === "ہ" && currentClean.length >= 3) {
      resultWords.push(currentWord);
      currentWord = "";
      currentClean = "";
      continue;
    }

    if (KNOWN_WORDS_SERVER_SET.has(currentClean) && idx < letterTokens.length) {
      const nextTwo = bases.slice(idx, idx + 2).join("");
      if (nextTwo !== "وں" && nextTwo !== "یں") {
        resultWords.push(currentWord);
        currentWord = "";
        currentClean = "";
        continue;
      }
    }

    if (
      currentClean.length >= 2 &&
      idx < letterTokens.length &&
      (NON_CONNECTING_AFTER_SERVER.has(baseChar) || currentClean.length >= 3)
    ) {
      if (matchKnownWordAt(idx) >= 2) {
        resultWords.push(currentWord);
        currentWord = "";
        currentClean = "";
        continue;
      }
    }
  }

  if (currentWord) resultWords.push(currentWord);
  return resultWords;
}

export function rejoinFragmentedUrduArabicLettersServer(rawText: string): string {
  if (!rawText) return "";
  let s = String(rawText)
    // Prevent character concatenation when ZWNJ (\u200C) or ZWSP (\u200B) separates two dual-joining letters
    .replace(
      /([بپتثجچحخسشصضطظعغفقکگلمنهہھےیئ][\u064B-\u065F\u0670]*)[\u200B\u200C]+(?=[\u0621-\u06BD\u06BF-\u06D3])/g,
      "$1 "
    )
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .replace(/[\uFBA6-\uFBA9]/g, "ہ")
    .replace(/[\uFBAA-\uFBAD]/g, "ھ")
    .replace(/[\uFBFC-\uFBFF]/g, "ی")
    .replace(/[\uFBAE\uFBAF]/g, "ے")
    .replace(/[\uFB8E-\uFB91]/g, "ک")
    .replace(/[\uFB92-\uFB95]/g, "گ")
    .replace(/[\uFB9E\uFB9F]/g, "ں")
    .replace(/[\uFB66-\uFB69]/g, "ٹ")
    .replace(/[\uFB88\uFB89]/g, "ڈ")
    .replace(/[\uFB8C\uFB8D]/g, "ڑ")
    .replace(/[\uFB56-\uFB59]/g, "پ")
    .replace(/[\uFB7A-\uFB7D]/g, "چ")
    .replace(/[\uFB8A\uFB8B]/g, "ژ")
    .replace(/[\uFB50-\uFDF9\uFDFC\uFDFE-\uFDFF\uFE70-\uFEFF]+/g, (m) =>
      m.normalize("NFKC")
    )
    // Rejoin fragmented aspirated Urdu digraphs (بھ پھ تھ ٹھ جھ چھ دھ ڈھ ڑھ کھ گھ)
    .replace(
      /([بپتٹجچدڈرڑکگلمنوی][\u064B-\u065F\u0670]*)\s+(ھ[\u0621-\u06D3\u064B-\u065F\u0670]*)/g,
      "$1$2"
    )
    // Rejoin detached word-final letters (ں, ے, ۂ, ۃ, ة)
    .replace(
      /([\u0621-\u06D3][\u064B-\u065F\u0670]*)\s+([ںےۂةۃ][\u064B-\u065F\u0670]*)(?=\s|$|[۔.،؛؟!:\(\)\[\]«»"'])/g,
      "$1$2"
    )
    // Prevent mid-word concatenation after strictly word-final letters (ے, ں, ۃ, ة)
    .replace(
      /([ےںۃة][\u064B-\u065F\u0670]*)(?=[\u0621-\u064A\u0671-\u06D3])/g,
      "$1 "
    );

  try {
    s = s.normalize("NFC");
  } catch {}

  const lines = s.split(/\n+/);
  return lines
    .map((rawLine) => {
      const line = detectAndFixVisualRtlReversalServer(rawLine.trim());
      const rawTokens = line.split(/\s+/).filter(Boolean);
      if (rawTokens.length < 2) return line;
      const isSingle = (tk: string) =>
        SINGLE_LETTER_SERVER_REGEX.test(
          tk.replace(/[۔،؛؟!:"'«»﴿﴾\(\)\[\]]/g, "")
        );
      if (rawTokens.filter(isSingle).length < 2) {
        return detectAndFixVisualRtlReversalServer(rawTokens.join(" "));
      }

      const out: string[] = [];
      let i = 0;
      while (i < rawTokens.length) {
        if (isSingle(rawTokens[i])) {
          let j = i;
          while (j < rawTokens.length && isSingle(rawTokens[j])) j++;
          if (j - i === 1) {
            const ch = rawTokens[i];
            if (
              ch !== "و" &&
              out.length > 0 &&
              DUAL_JOINING_SERVER_REGEX.test(out[out.length - 1].slice(-1))
            ) {
              out[out.length - 1] += ch;
            } else {
              out.push(ch);
            }
            i++;
            continue;
          }
          const reconstructed = segmentLetterRunServer(rawTokens.slice(i, j));
          out.push(...reconstructed);
          i = j;
        } else {
          out.push(rawTokens[i]);
          i++;
        }
      }
      return detectAndFixVisualRtlReversalServer(out.join(" "));
    })
    .join("\n")
    .trim();
}

export function cleanAndNormalizeOcrText(rawText: string): {
  rawText: string;
  cleanedText: string;
  isUrdu: boolean;
} {
  const raw = String(rawText || "").trim();
  const rejoined = rejoinFragmentedUrduArabicLettersServer(raw)
    .replace(/[~^|¦§¨©ª¬®°±²³´µ¶·¸¹º¼½¾¿×÷]+/g, " ")
    // Fix reversed Bidi brackets and guillemets
    .replace(/»\s*([^«»\n]{1,220}?)\s*«/g, "«$1»")
    .replace(/﴾\s*([^﴿﴾\n]{1,260}?)\s*﴿/g, "﴿$1﴾")
    .replace(/\)\s*([^\(\)\n]{1,160}?)\s*\(/g, "($1)")
    .replace(/\]\s*([^\[\]\n]{1,160}?)\s*\[/g, "[$1]")
    .replace(/\s+([۔،؛؟!:])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  const isUrdu = detectIsUrduScriptServer(rejoined);
  const cleanedText = canonicalizeTextForLanguageServer(rejoined, !isUrdu);

  return {
    rawText: raw,
    cleanedText,
    isUrdu,
  };
}

export function detectIsUrduScriptServer(text: string): boolean {
  const s = rejoinFragmentedUrduArabicLettersServer(text);
  if (!s) return false;
  const sUrNorm = s
    .replace(/\u0643/g, "\u06A9")
    .replace(/[\u0649\u064A]/g, "\u06CC")
    .replace(/\u0647/g, "\u06C1");
  const strictUrduChars = (s.match(/[ٹڈڑںےھپچژگ]/g) || []).length;
  const exclusiveUrduWords = (
    sUrNorm.match(
      /(?:^|\s)(?:کے|کی|کا|میں|ہے|ہیں|تھا|تھے|تھی|تھیں|اور|پر|سے|کو|نے|بھی|کیونکہ|لیکن|تاکہ|ہوتا|ہوتی|ہوتے|ہوئی|ہوئے|ہوگا|ہوگی|ہوں|کرتا|کرتے|کرتی|کیا|کیے|کئے|گیا|گئی|گئے|رہا|رہی|رہے|جائے|والا|والے|والی|لیے|لئے|ساتھ|بغیر|ذریعہ|ذریعے|تحت|متعلق|اندر|باہر|پہلے|فرمایا|فرماتے|وسوسے|آپ|اپنے|اپنی|اپنا|نہیں|کبھی|ایسے|جنہیں|سمجھنا|ہونا|چاہیے|چاہئے|سکتا|سکتے|سکتی|کیوں|کیسے|کہاں|یہاں|وہاں|معلومات|وضاحت|تعریف|رہنمائیاں|نشانیاں|بیماریاں|طریقے)(?=\s|$|[۔،؟!:])/g
    ) || []
  ).length;

  const arabicAlMatches = (
    s.match(/(?:^|\s)(?:ال|وال|بال|كال|فال|لل)[\u0621-\u064A\u0671-\u06D3]{2,}/g) ||
    []
  ).length;
  const arabicMarkers = (
    s.match(
      /(?:^|\s)(?:الحمد|لله|للہ|رب|العالمين|العالمین|قال|رسول|النبي|صلى|صلی|وسلم|رضي|رضی|اللهم|أعوذ|اعوذ|بالله|باللہ|من|في|على|إلى|عن|مع|بين|عند|حتى|أن|إن|قد|لم|لن|لا|ما|هو|هي|هم|كان|كانت|ذلك|ذَلِكَ|ذلک|هذا|هذه|الذي|التي|الذين|صريح|صَرِيحُ|الإيمان|الْإِيمَانِ|كيف|کیف|تنقذ|نفسك|نفسک|ورطة|ورطۃ|الوسوسة|الوسوسۃ|إغاثة|القاعدة|الفقهية|الدعاء)(?=\s|$|[۔.،؛؟!:"'»﴾])/g
    ) || []
  ).length;
  const strictArabicChars = (s.match(/[ةإأؤئ]/g) || []).length;
  const tashkeelCount = (s.match(/[\u064B-\u0652\u0670]/g) || []).length;

  const urduScore = strictUrduChars * 2.5 + exclusiveUrduWords * 3.5;
  const arabicScore =
    arabicMarkers * 2.5 +
    arabicAlMatches * 2.5 +
    strictArabicChars * 1.5 +
    (tashkeelCount >= 3 ? 3 : 0);

  if (urduScore === 0) return false;
  if (exclusiveUrduWords >= 1 && strictUrduChars >= 1 && tashkeelCount < 4) {
    return true;
  }
  if (exclusiveUrduWords >= 2 && arabicAlMatches <= 1 && tashkeelCount < 4) {
    return true;
  }
  return urduScore >= arabicScore;
}

// ─── Persistent Tesseract.js Worker Pool (`urd+ara`) ───

let _tesseractWorkerPromise: Promise<any> | null = null;

export async function getTesseractOcrWorker() {
  if (!_tesseractWorkerPromise) {
    _tesseractWorkerPromise = Tesseract.createWorker("urd+ara").catch((err) => {
      _tesseractWorkerPromise = null;
      throw err;
    });
  }
  return _tesseractWorkerPromise;
}

function inferBlockSegmentType(
  cleanedText: string,
  isUrdu: boolean,
  blockIdx: number,
  ymin: number
): OcrSegmentBlockType {
  if (ymin > 835 && /^\s*[\(\[\d٠-٩۰-۹]/.test(cleanedText)) {
    return "footnote";
  }
  if (/[﴿﴾]/.test(cleanedText) && !isUrdu) {
    return "quran";
  }
  if (blockIdx === 0 && cleanedText.length < 75 && !/[۔.]$/.test(cleanedText)) {
    return "heading";
  }
  if (!isUrdu) {
    if (/(?:اللهم|ربنا|أعوذ\s+بالله|سبحان\s+الله)/.test(cleanedText)) {
      return "dua";
    }
    if (/(?:قال\s+رسول|صلى\s+الله\s+عليه|رواه|أخرجه|حدثنا|عن\s+أبي)/.test(cleanedText)) {
      return "hadith";
    }
    return "arabic_quote";
  }
  return "urdu_body";
}

// ─── Main PDF Image OCR Processing Service ───

export async function processPdfImageOcr({
  imageBase64,
  mimeType = "image/jpeg",
  pageNumber = 1,
  imageWidth = 1190,
  imageHeight = 1684,
  rawPdfTextHint = "",
  preferLocalOcr = false,
}: OcrPageRequestParams): Promise<OcrPageResponsePayload> {
  const imgW = Math.max(100, Number(imageWidth) || 1190);
  const imgH = Math.max(100, Number(imageHeight) || 1684);
  const cleanBase64 = String(imageBase64 || "").replace(
    /^data:image\/[a-zA-Z0-9+.-]+;base64,/,
    ""
  );
  const repairedHint = rejoinFragmentedUrduArabicLettersServer(
    String(rawPdfTextHint || "")
  );

  // 1. Primary AI Vision Engine (Gemini Vision OCR with structured schema & normalized 0..1000 coordinates)
  const ai = !preferLocalOcr ? getAiClient() : null;
  if (ai) {
    const prompt = `أنت محرك استخراج نصوص (OCR) علمي متخصص في الكتب الإسلامية الأردية (بخط نستعليق Nastaliq) والعربية داخل تطبيق DAR AL TAWHID.
افحص صورة الصفحة رقم ${pageNumber} بدقة عالية واستخرج جميع النصوص مع الحفاظ التام على نص المؤلف الأصلي دون أي تغيير أو ترجمة أو تلخيص.

المطلوب:
1. استخرج الفقرات والجمل بالترتيب الصحيح للقراءة من اليمين إلى اليسار (RTL) ومن الأعلى إلى الأسفل.
2. حدد نوع كل كتلة نصية بدقة:
   - "heading": عنوان رئيسي أو فرعي
   - "quran": آية قرآنية كريمة (إن وجدت، واذكر رقم السورة ورقم الآية إن أمكن التحقق منها بدقة)
   - "hadith": حديث نبوي شريف أو أثر
   - "dua": دعاء مأثور
   - "arabic_quote": اقتباس أو عبارة باللغة العربية داخل النص الأردي
   - "urdu_body": نص أردي عادي (خط نستعليق أو نسخ)
   - "footnote": حاشية أو مرجع في أسفل الصفحة
3. لا تدمج أرقام الصفحات أو الهوامش داخل الجمل.
4. صحح أخطاء تقطع الحروف الأردية (مثل: ی، ے، ہ، ھ، ک، گ، ں) مع الحفاظ الكامل على كلمات المؤلف الأصلية.
5. حدد إحداثيات كل فقرة في الصفحة كنسب مئوية تقريبية (ymin, xmin, ymax, xmax من 0 إلى 1000).
6. قيّم جودة الاستخراج من 0 إلى 100.`;

    const ocrSchema = {
      type: Type.OBJECT,
      properties: {
        pageNumber: { type: Type.INTEGER },
        primaryLanguage: { type: Type.STRING },
        qualityScore: { type: Type.INTEGER },
        hasOcrWarnings: { type: Type.BOOLEAN },
        ocrWarningMessage: { type: Type.STRING },
        detectedAnomalies: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        blocks: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              blockType: { type: Type.STRING },
              language: { type: Type.STRING },
              originalText: { type: Type.STRING },
              cleanedPronunciationText: { type: Type.STRING },
              surahNumber: { type: Type.INTEGER },
              ayahNumber: { type: Type.INTEGER },
              box2d: {
                type: Type.ARRAY,
                items: { type: Type.INTEGER },
              },
            },
            required: [
              "blockType",
              "language",
              "originalText",
              "cleanedPronunciationText",
              "box2d",
            ],
          },
        },
      },
      required: ["qualityScore", "primaryLanguage", "blocks"],
    };

    const candidateModels = [
      "gemini-4-hydrogen",
      "gemini-3-flash-preview",
      "gemini-2.5-flash",
    ];

    for (const modelName of candidateModels) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: cleanBase64,
                  },
                },
                { text: prompt },
              ],
            },
          ],
          config: {
            responseMimeType: "application/json",
            responseSchema: ocrSchema,
          },
        });
        const candidateJson = JSON.parse(response.text || "{}");
        if (
          candidateJson &&
          Array.isArray(candidateJson.blocks) &&
          candidateJson.blocks.length > 0
        ) {
          const enrichedBlocks: OcrCleanedBlock[] = candidateJson.blocks.map(
            (b: any, idx: number) => {
              const rawOrig = String(b.originalText || "").trim();
              const { cleanedText, isUrdu } = cleanAndNormalizeOcrText(rawOrig);
              const lang: "ur" | "ar" =
                b.language === "ar" || b.language === "ur"
                  ? b.language
                  : isUrdu
                  ? "ur"
                  : "ar";
              const rawBox = Array.isArray(b.box2d) && b.box2d.length >= 4
                ? ([
                    Number(b.box2d[0]) || 80,
                    Number(b.box2d[1]) || 70,
                    Number(b.box2d[2]) || 200,
                    Number(b.box2d[3]) || 930,
                  ] as [number, number, number, number])
                : ([80, 70, 200, 930] as [number, number, number, number]);

              const blockCoords = normalizePixelBboxToCoordinates(
                null,
                imgW,
                imgH,
                rawBox
              );
              const wordTokens = cleanedText.split(/\s+/).filter(Boolean);
              const { lineItems, uiWords } =
                buildProportionalWordCoordinatesFromBox2d(
                  wordTokens,
                  blockCoords.box2d,
                  imgW,
                  imgH,
                  candidateJson.qualityScore ?? 94
                );

              return {
                blockIndex: idx,
                blockType: (b.blockType ||
                  inferBlockSegmentType(
                    cleanedText,
                    lang === "ur",
                    idx,
                    blockCoords.box2d[0]
                  )) as OcrSegmentBlockType,
                language: lang,
                originalExtractedText: rawOrig,
                ocrCorrectedText: cleanedText,
                originalText: cleanedText,
                cleanedPronunciationText:
                  cleanAndNormalizeOcrText(
                    String(b.cleanedPronunciationText || cleanedText)
                  ).cleanedText || cleanedText,
                confidence: Number(candidateJson.qualityScore) || 94,
                surahNumber: Number(b.surahNumber) || 0,
                ayahNumber: Number(b.ayahNumber) || 0,
                box2d: blockCoords.box2d,
                rect: blockCoords.rect,
                bbox: blockCoords.bbox,
                lineItems,
                lines: [
                  {
                    lineIndex: 0,
                    rawText: rawOrig,
                    text: cleanedText,
                    confidence: Number(candidateJson.qualityScore) || 94,
                    box2d: blockCoords.box2d,
                    rect: blockCoords.rect,
                    bbox: blockCoords.bbox,
                    words: uiWords,
                  },
                ],
                words: uiWords,
              };
            }
          );

          const urCount = enrichedBlocks.filter((b) => b.language === "ur").length;
          return {
            ok: true,
            engine: modelName,
            pageNumber,
            primaryLanguage:
              candidateJson.primaryLanguage === "ur" ||
              candidateJson.primaryLanguage === "ar"
                ? candidateJson.primaryLanguage
                : urCount >= enrichedBlocks.length / 2
                ? "ur"
                : "ar",
            qualityScore: Number(candidateJson.qualityScore) || 94,
            hasOcrWarnings: Boolean(candidateJson.hasOcrWarnings),
            ocrWarningMessage: String(candidateJson.ocrWarningMessage || ""),
            detectedAnomalies: Array.isArray(candidateJson.detectedAnomalies)
              ? candidateJson.detectedAnomalies
              : [],
            coordinateSpace: {
              imageWidth: imgW,
              imageHeight: imgH,
              normalizedScale: 1000,
              percentageScale: 100,
            },
            blocks: enrichedBlocks,
          };
        }
      } catch {
        // Fall through to next model or Tesseract.js
      }
    }
  }

  // 2. Local Library Visual OCR Engine: Server-Side Tesseract.js (`urd+ara`) with Real Bounding Boxes
  try {
    const imgBuffer = Buffer.from(cleanBase64, "base64");
    const worker = await getTesseractOcrWorker();
    const tessResult = await worker.recognize(
      imgBuffer,
      {},
      { blocks: true, tsv: true }
    );

    const structuredBlocks: OcrCleanedBlock[] = [];
    const rawBlocks = Array.isArray(tessResult?.data?.blocks)
      ? tessResult.data.blocks
      : [];

    for (const blk of rawBlocks) {
      const paragraphs = Array.isArray(blk?.paragraphs) ? blk.paragraphs : [blk];
      for (const para of paragraphs) {
        const rawUnmodifiedPara = String(para?.text || "").trim();
        const { cleanedText, isUrdu } = cleanAndNormalizeOcrText(rawUnmodifiedPara);
        if (
          cleanedText.length < 4 ||
          !/[\u0600-\u06FF\u0750-\u077F]/.test(cleanedText)
        ) {
          continue;
        }

        const paraCoords = normalizePixelBboxToCoordinates(
          para?.bbox || blk?.bbox,
          imgW,
          imgH
        );
        const paraConfidence = Math.round(
          Number(para?.confidence ?? blk?.confidence ?? tessResult?.data?.confidence ?? 86)
        );

        const lineItems: OcrWordCoordinateItem[] = [];
        const linesMeta: OcrLineMetadata[] = [];
        const blockWords: OcrUiWordToken[] = [];
        let runningWordIdx = 0;

        const paraLines = Array.isArray(para?.lines) ? para.lines : [];
        for (let lIdx = 0; lIdx < paraLines.length; lIdx++) {
          const ln = paraLines[lIdx];
          const rawLineText = String(ln?.text || "").trim();
          const cleanedLineObj = cleanAndNormalizeOcrText(rawLineText);
          if (!cleanedLineObj.cleanedText) continue;

          const lineCoords = normalizePixelBboxToCoordinates(
            ln?.bbox,
            imgW,
            imgH,
            paraCoords.box2d
          );
          const lineConf = Math.round(
            Number(ln?.confidence ?? paraConfidence)
          );

          // Extract and sort words on this RTL line from Right-to-Left (descending x1)
          const rawLineWords = Array.isArray(ln?.words) ? [...ln.words] : [];
          rawLineWords.sort((a, b) => {
            const ax = Number(a?.bbox?.x1 ?? a?.bbox?.x0 ?? 0);
            const bx = Number(b?.bbox?.x1 ?? b?.bbox?.x0 ?? 0);
            return bx - ax;
          });

          const lineWordTokens: OcrUiWordToken[] = [];
          for (const wObj of rawLineWords) {
            const rawWordStr = String(wObj?.text || "").trim();
            const { cleanedText: wStr } = cleanAndNormalizeOcrText(rawWordStr);
            if (!wStr || !/[\u0600-\u06FF\u0750-\u077F\w]/.test(wStr)) continue;

            const wCoords = normalizePixelBboxToCoordinates(
              wObj?.bbox,
              imgW,
              imgH,
              lineCoords.box2d
            );
            const wConf = Math.round(Number(wObj?.confidence ?? lineConf));

            const item: OcrWordCoordinateItem = {
              str: wStr,
              rawPdfStr: rawWordStr || wStr,
              normX: wCoords.box2d[1],
              normY: wCoords.box2d[0],
              normW: Math.max(12, wCoords.box2d[3] - wCoords.box2d[1]),
              normH: Math.max(16, wCoords.box2d[2] - wCoords.box2d[0]),
              confidence: wConf,
              box2d: wCoords.box2d,
              rect: wCoords.rect,
              bbox: wCoords.bbox,
            };
            lineItems.push(item);

            const uiToken: OcrUiWordToken = {
              word: wStr,
              text: wStr,
              rawText: rawWordStr || wStr,
              wordIndex: runningWordIdx++,
              confidence: wConf,
              box2d: wCoords.box2d,
              rect: wCoords.rect,
              bbox: wCoords.bbox,
            };
            lineWordTokens.push(uiToken);
            blockWords.push(uiToken);
          }

          linesMeta.push({
            lineIndex: lIdx,
            rawText: rawLineText,
            text: cleanedLineObj.cleanedText,
            confidence: lineConf,
            box2d: lineCoords.box2d,
            rect: lineCoords.rect,
            bbox: lineCoords.bbox,
            words: lineWordTokens,
          });
        }

        // If Tesseract paragraph had no nested word boxes, synthesize proportional RTL word coordinates within paraCoords.box2d
        if (lineItems.length === 0) {
          const fallbackWords = cleanedText.split(/\s+/).filter(Boolean);
          const synth = buildProportionalWordCoordinatesFromBox2d(
            fallbackWords,
            paraCoords.box2d,
            imgW,
            imgH,
            paraConfidence
          );
          lineItems.push(...synth.lineItems);
          blockWords.push(...synth.uiWords);
        }

        const blockIdx = structuredBlocks.length;
        structuredBlocks.push({
          blockIndex: blockIdx,
          blockType: inferBlockSegmentType(
            cleanedText,
            isUrdu,
            blockIdx,
            paraCoords.box2d[0]
          ),
          language: isUrdu ? "ur" : "ar",
          originalExtractedText: rawUnmodifiedPara,
          ocrCorrectedText: cleanedText,
          originalText: cleanedText,
          cleanedPronunciationText: cleanedText,
          confidence: paraConfidence,
          surahNumber: 0,
          ayahNumber: 0,
          box2d: paraCoords.box2d,
          rect: paraCoords.rect,
          bbox: paraCoords.bbox,
          lineItems,
          lines: linesMeta,
          words: blockWords,
        });
      }
    }

    // Fallback when `tessResult.data.blocks` is empty but `tessResult.data.text` has recognized text
    if (structuredBlocks.length === 0 && tessResult?.data?.text) {
      const rawFullText = String(tessResult.data.text || "");
      const rawParagraphs = rawFullText
        .split(/\n{2,}|\r\n{2,}/)
        .map((p) => p.trim())
        .filter((p) => p.length > 3 && /[\u0600-\u06FF\u0750-\u077F]/.test(p));

      rawParagraphs.forEach((rawPara, idx) => {
        const { cleanedText, isUrdu } = cleanAndNormalizeOcrText(rawPara);
        if (!cleanedText) return;
        const yStart = Math.min(
          900,
          70 + idx * Math.floor(820 / Math.max(1, rawParagraphs.length))
        );
        const yEnd = Math.min(
          960,
          yStart + Math.max(45, Math.floor(780 / Math.max(1, rawParagraphs.length)))
        );
        const coords = normalizePixelBboxToCoordinates(null, imgW, imgH, [
          yStart,
          70,
          yEnd,
          930,
        ]);
        const conf = Math.max(
          75,
          Math.round(Number(tessResult?.data?.confidence) || 84)
        );
        const synth = buildProportionalWordCoordinatesFromBox2d(
          cleanedText.split(/\s+/).filter(Boolean),
          coords.box2d,
          imgW,
          imgH,
          conf
        );

        structuredBlocks.push({
          blockIndex: idx,
          blockType: inferBlockSegmentType(cleanedText, isUrdu, idx, yStart),
          language: isUrdu ? "ur" : "ar",
          originalExtractedText: rawPara,
          ocrCorrectedText: cleanedText,
          originalText: cleanedText,
          cleanedPronunciationText: cleanedText,
          confidence: conf,
          surahNumber: 0,
          ayahNumber: 0,
          box2d: coords.box2d,
          rect: coords.rect,
          bbox: coords.bbox,
          lineItems: synth.lineItems,
          lines: [
            {
              lineIndex: 0,
              rawText: rawPara,
              text: cleanedText,
              confidence: conf,
              box2d: coords.box2d,
              rect: coords.rect,
              bbox: coords.bbox,
              words: synth.uiWords,
            },
          ],
          words: synth.uiWords,
        });
      });
    }

    if (structuredBlocks.length > 0) {
      const urCount = structuredBlocks.filter((b) => b.language === "ur").length;
      return {
        ok: true,
        engine: "tesseract-urd-ara-ocr",
        pageNumber,
        primaryLanguage: urCount >= structuredBlocks.length / 2 ? "ur" : "ar",
        qualityScore: Math.max(
          75,
          Math.round(Number(tessResult?.data?.confidence) || 84)
        ),
        hasOcrWarnings: false,
        ocrWarningMessage: "",
        detectedAnomalies: [],
        coordinateSpace: {
          imageWidth: imgW,
          imageHeight: imgH,
          normalizedScale: 1000,
          percentageScale: 100,
        },
        blocks: structuredBlocks,
      };
    }
  } catch (tessErr: any) {
    console.warn(
      "[DAR AL TAWHID OCR Service Tesseract Warning]:",
      tessErr?.message || tessErr
    );
  }

  // 3. Last-resort fallback: Reconstruct structured blocks with coordinates from repaired PDF hint lines
  const hintLines = repairedHint
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 1 && scoreRtlPlausibilityServer(l).score >= 0);

  if (hintLines.length > 0) {
    const blocks: OcrCleanedBlock[] = hintLines.map((line, idx) => {
      const { cleanedText, isUrdu } = cleanAndNormalizeOcrText(line);
      const yStart = Math.min(
        900,
        80 + idx * Math.floor(800 / Math.max(1, hintLines.length))
      );
      const yEnd = Math.min(
        960,
        yStart + Math.max(40, Math.floor(750 / Math.max(1, hintLines.length)))
      );
      const coords = normalizePixelBboxToCoordinates(null, imgW, imgH, [
        yStart,
        70,
        yEnd,
        930,
      ]);
      const synth = buildProportionalWordCoordinatesFromBox2d(
        cleanedText.split(/\s+/).filter(Boolean),
        coords.box2d,
        imgW,
        imgH,
        82
      );

      return {
        blockIndex: idx,
        blockType: inferBlockSegmentType(cleanedText, isUrdu, idx, yStart),
        language: isUrdu ? "ur" : "ar",
        originalExtractedText: line,
        ocrCorrectedText: cleanedText,
        originalText: cleanedText,
        cleanedPronunciationText: cleanedText,
        confidence: 82,
        surahNumber: 0,
        ayahNumber: 0,
        box2d: coords.box2d,
        rect: coords.rect,
        bbox: coords.bbox,
        lineItems: synth.lineItems,
        lines: [
          {
            lineIndex: 0,
            rawText: line,
            text: cleanedText,
            confidence: 82,
            box2d: coords.box2d,
            rect: coords.rect,
            bbox: coords.bbox,
            words: synth.uiWords,
          },
        ],
        words: synth.uiWords,
      };
    });

    const urCount = blocks.filter((b) => b.language === "ur").length;
    return {
      ok: true,
      engine: "server-hint-recovery",
      pageNumber,
      primaryLanguage: urCount >= blocks.length / 2 ? "ur" : "ar",
      qualityScore: 82,
      hasOcrWarnings: false,
      ocrWarningMessage: "",
      detectedAnomalies: [],
      coordinateSpace: {
        imageWidth: imgW,
        imageHeight: imgH,
        normalizedScale: 1000,
        percentageScale: 100,
      },
      blocks,
    };
  }

  return {
    ok: false,
    engine: "none",
    pageNumber,
    primaryLanguage: "ar",
    qualityScore: 0,
    hasOcrWarnings: false,
    ocrWarningMessage: "",
    detectedAnomalies: [],
    coordinateSpace: {
      imageWidth: imgW,
      imageHeight: imgH,
      normalizedScale: 1000,
      percentageScale: 100,
    },
    fallbackToRawText: true,
    blocks: [],
  };
}
