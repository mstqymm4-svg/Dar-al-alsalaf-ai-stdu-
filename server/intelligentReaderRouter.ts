/**
 * DAR AL TAWHID — Server-Side Intelligent Book Reader API (v4)
 *
 * Provides:
 * 1. POST /api/reader/ocr-page       — Gemini Vision OCR + Server Tesseract.js (urd+ara with real bounding-box blocks)
 * 2. POST /api/reader/verify-quran   — Authentic Quranic verse verification + recorded recitation audio resolution
 * 3. POST /api/reader/tts            — Multi-provider Neural TTS (Microsoft Edge Neural TTS ur-PK-AsadNeural / ar-SA-HamedNeural with hardware WordBoundary timings + language-aware Unicode canonicalization)
 * 4. GET  /api/reader/quran-audio    — Proxy for authentic Quran verse MP3s (AlQuran.cloud / EveryAyah CDN) to avoid CORS issues
 */

import express from "express";
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import {
  processPdfImageOcr,
  rejoinFragmentedUrduArabicLettersServer,
  detectIsUrduScriptServer,
  canonicalizeTextForLanguageServer,
  scoreRtlPlausibilityServer,
  cleanAndNormalizeOcrText,
} from "./ocrService.ts";
import {
  diacritizeArabicContextually,
  processArabicLinguisticsAndVocalization,
  processUrduLinguisticsAndPhonetics,
} from "../src/lib/intelligentReader/linguisticAccuracyAndQA.js";

export {
  processPdfImageOcr,
  rejoinFragmentedUrduArabicLettersServer,
  detectIsUrduScriptServer,
  canonicalizeTextForLanguageServer,
  scoreRtlPlausibilityServer,
  cleanAndNormalizeOcrText,
  diacritizeArabicContextually,
  processArabicLinguisticsAndVocalization,
  processUrduLinguisticsAndPhonetics,
};

export const intelligentReaderRouter = express.Router();

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

// ─── Canonical Quranic Verse Reference Index (Fast Exact Lookup + API Verification) ───
interface CanonicalAyah {
  surahNumber: number;
  surahNameAr: string;
  ayahNumber: number;
  globalAyahNumber: number;
  uthmaniText: string;
  normalizedKey: string;
}

const CANONICAL_QURAN_INDEX: CanonicalAyah[] = [
  {
    surahNumber: 114,
    surahNameAr: "سورة الناس",
    ayahNumber: 4,
    globalAyahNumber: 6234,
    uthmaniText: "مِن شَرِّ الْوَسْوَاسِ الْخَنَّاسِ",
    normalizedKey: "من شر الوسواس الخناس",
  },
  {
    surahNumber: 114,
    surahNameAr: "سورة الناس",
    ayahNumber: 5,
    globalAyahNumber: 6235,
    uthmaniText: "الَّذِي يُوَسْوِسُ فِي صُدُورِ النَّاسِ",
    normalizedKey: "الذي يوسوس في صدور الناس",
  },
  {
    surahNumber: 7,
    surahNameAr: "سورة الأعراف",
    ayahNumber: 200,
    globalAyahNumber: 1154,
    uthmaniText: "وَإِمَّا يَنزَغَنَّكَ مِنَ الشَّيْطَانِ نَزْغٌ فَاسْتَعِذْ بِاللَّهِ إِنَّهُ سَمِيعٌ عَلِيمٌ",
    normalizedKey: "واما ينزغنك من الشيطان نزغ فاستعذ بالله انه سميع عليم",
  },
  {
    surahNumber: 41,
    surahNameAr: "سورة فصلت",
    ayahNumber: 36,
    globalAyahNumber: 4254,
    uthmaniText: "وَإِمَّا يَنزَغَنَّكَ مِنَ الشَّيْطَانِ نَزْغٌ فَاسْتَعِذْ بِاللَّهِ إِنَّهُ هُوَ السَّمِيعُ الْعَلِيمُ",
    normalizedKey: "واما ينزغنك من الشيطان نزغ فاستعذ بالله انه هو السميع العليم",
  },
  {
    surahNumber: 23,
    surahNameAr: "سورة المؤمنون",
    ayahNumber: 97,
    globalAyahNumber: 2770,
    uthmaniText: "وَقُل رَّبِّ أَعُوذُ بِكَ مِنْ هَمَزَاتِ الشَّيَاطِينِ",
    normalizedKey: "وقل رب اعوذ بك من همزات الشياطين",
  },
  {
    surahNumber: 23,
    surahNameAr: "سورة المؤمنون",
    ayahNumber: 98,
    globalAyahNumber: 2771,
    uthmaniText: "وَأَعُوذُ بِكَ رَبِّ أَن يَحْضُرُونِ",
    normalizedKey: "واعوذ بك رب ان يحضرون",
  },
  {
    surahNumber: 13,
    surahNameAr: "سورة الرعد",
    ayahNumber: 28,
    globalAyahNumber: 1735,
    uthmaniText: "أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ",
    normalizedKey: "الا بذكر الله تطمئن القلوب",
  },
  {
    surahNumber: 2,
    surahNameAr: "سورة البقرة",
    ayahNumber: 286,
    globalAyahNumber: 293,
    uthmaniText: "لَا يُكَلِّفُ اللَّهُ نَفْسًا إِلَّا وُسْعَهَا",
    normalizedKey: "لا يكلف الله نفسا الا وسعها",
  },
  {
    surahNumber: 50,
    surahNameAr: "سورة ق",
    ayahNumber: 16,
    globalAyahNumber: 4646,
    uthmaniText: "وَلَقَدْ خَلَقْنَا الْإِنسَانَ وَنَعْلَمُ مَا تُوَسْوِسُ بِهِ نَفْسُهُ وَنَحْنُ أَقْرَبُ إِلَيْهِ مِنْ حَبْلِ الْوَرِيدِ",
    normalizedKey: "ولقد خلقنا الانسان ونعلم ما توسوس به نفسه ونحن اقرب اليه من حبل الوريد",
  },
  {
    surahNumber: 1,
    surahNameAr: "سورة الفاتحة",
    ayahNumber: 1,
    globalAyahNumber: 1,
    uthmaniText: "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ",
    normalizedKey: "بسم الله الرحمن الرحيم",
  },
  {
    surahNumber: 39,
    surahNameAr: "سورة الزمر",
    ayahNumber: 2,
    globalAyahNumber: 4060,
    uthmaniText: "فَاعْبُدِ اللَّهَ مُخْلِصًا لَّهُ الدِّينَ",
    normalizedKey: "فاعبد الله مخلصا له الدين",
  },
  {
    surahNumber: 25,
    surahNameAr: "سورة الفرقان",
    ayahNumber: 23,
    globalAyahNumber: 2878,
    uthmaniText: "وَقَدِمْنَا إِلَىٰ مَا عَمِلُوا مِنْ عَمَلٍ فَجَعَلْنَاهُ هَبَاءً مَّنثُورًا",
    normalizedKey: "وقدمنا الي ما عملوا من عمل فجعلناه هباء منثورا",
  },
  {
    surahNumber: 4,
    surahNameAr: "سورة النساء",
    ayahNumber: 125,
    globalAyahNumber: 618,
    uthmaniText: "وَمَنْ أَحْسَنُ دِينًا مِّمَّنْ أَسْلَمَ وَجْهَهُ لِلَّهِ وَهُوَ مُحْسِنٌ وَاتَّبَعَ مِلَّةَ إِبْرَاهِيمَ حَنِيفًا وَاتَّخَذَ اللَّهُ إِبْرَاهِيمَ خَلِيلًا",
    normalizedKey: "ومن احسن دينا ممن اسلم وجهه لله وهو محسن واتبع مله ابراهيم حنيفا واتخذ الله ابراهيم خليلا",
  },
  {
    surahNumber: 2,
    surahNameAr: "سورة البقرة",
    ayahNumber: 112,
    globalAyahNumber: 119,
    uthmaniText: "بَلَىٰ مَنْ أَسْلَمَ وَجْهَهُ لِلَّهِ وَهُوَ مُحْسِنٌ فَلَهُ أَجْرُهُ عِندَ رَبِّهِ وَلَا خَوْفٌ عَلَيْهِمْ وَلَا هُمْ يَحْزَنُونَ",
    normalizedKey: "بلي من اسلم وجهه لله وهو محسن فله اجره عند ربه ولا خوف عليهم ولا هم يحزنون",
  },
  {
    surahNumber: 98,
    surahNameAr: "سورة البينة",
    ayahNumber: 5,
    globalAyahNumber: 6135,
    uthmaniText: "وَمَا أُمِرُوا إِلَّا لِيَعْبُدُوا اللَّهَ مُخْلِصِينَ لَهُ الدِّينَ حُنَفَاءَ وَيُقِيمُوا الصَّلَاةَ وَيُؤْتُوا الزَّكَاةَ وَذَٰلِكَ دِينُ الْقَيِّمَةِ",
    normalizedKey: "وما امروا الا ليعبدوا الله مخلصين له الدين حنفاء ويقيموا الصلاه ويؤتوا الزكاه وذلك دين القيمه",
  },
  {
    surahNumber: 18,
    surahNameAr: "سورة الكهف",
    ayahNumber: 110,
    globalAyahNumber: 2250,
    uthmaniText: "فَمَن كَانَ يَرْجُو لِقَاءَ رَبِّهِ فَلْيَعْمَلْ عَمَلًا صَالِحًا وَلَا يُشْرِكْ بِعِبَادَةِ رَبِّهِ أَحَدًا",
    normalizedKey: "فمن كان يرجو لقاء ربه فليعمل عملا صالحا ولا يشرك بعباده ربه احدا",
  },
  {
    surahNumber: 67,
    surahNameAr: "سورة الملك",
    ayahNumber: 2,
    globalAyahNumber: 5243,
    uthmaniText: "الَّذِي خَلَقَ الْمَوْتَ وَالْحَيَاةَ لِيَبْلُوَكُمْ أَيُّكُمْ أَحْسَنُ عَمَلًا وَهُوَ الْعَزِيزُ الْغَفُورُ",
    normalizedKey: "الذي خلق الموت والحياه ليبلوكم ايكم احسن عملا وهو العزيز الغفور",
  },
  {
    surahNumber: 11,
    surahNameAr: "سورة هود",
    ayahNumber: 15,
    globalAyahNumber: 1488,
    uthmaniText: "مَن كَانَ يُرِيدُ الْحَيَاةَ الدُّنْيَا وَزِينَتَهَا نُوَفِّ إِلَيْهِمْ أَعْمَالَهُمْ فِيهَا وَهُمْ فِيهَا لَا يُبْخَسُونَ",
    normalizedKey: "من كان يريد الحياه الدنيا وزينتها نوف اليهم اعمالهم فيها وهم فيها لا يبخسون",
  },
  {
    surahNumber: 11,
    surahNameAr: "سورة هود",
    ayahNumber: 16,
    globalAyahNumber: 1489,
    uthmaniText: "أُولَٰئِكَ الَّذِينَ لَيْسَ لَهُمْ فِي الْآخِرَةِ إِلَّا النَّارُ وَحَبِطَ مَا صَنَعُوا فِيهَا وَبَاطِلٌ مَّا كَانُوا يَعْمَلُونَ",
    normalizedKey: "اوليك الذين ليس لهم في الاخره الا النار وحبط ما صنعوا فيها وباطل ما كانوا يعملون",
  },
  {
    surahNumber: 39,
    surahNameAr: "سورة الزمر",
    ayahNumber: 3,
    globalAyahNumber: 4061,
    uthmaniText: "أَلَا لِلَّهِ الدِّينُ الْخَالِصُ",
    normalizedKey: "الا لله الدين الخالص",
  },
  {
    surahNumber: 39,
    surahNameAr: "سورة الزمر",
    ayahNumber: 11,
    globalAyahNumber: 4069,
    uthmaniText: "قُلْ إِنِّي أُمِرْتُ أَنْ أَعْبُدَ اللَّهَ مُخْلِصًا لَّهُ الدِّينَ",
    normalizedKey: "قل اني امرت ان اعبد الله مخلصا له الدين",
  },
  {
    surahNumber: 39,
    surahNameAr: "سورة الزمر",
    ayahNumber: 14,
    globalAyahNumber: 4072,
    uthmaniText: "قُلِ اللَّهَ أَعْبُدُ مُخْلِصًا لَّهُ دِينِي",
    normalizedKey: "قل الله اعبد مخلصا له ديني",
  },
  {
    surahNumber: 39,
    surahNameAr: "سورة الزمر",
    ayahNumber: 65,
    globalAyahNumber: 4123,
    uthmaniText: "وَلَقَدْ أُوحِيَ إِلَيْكَ وَإِلَى الَّذِينَ مِن قَبْلِكَ لَئِنْ أَشْرَكْتَ لَيَحْبَطَنَّ عَمَلُكَ وَلَتَكُونَنَّ مِنَ الْخَاسِرِينَ",
    normalizedKey: "ولقد اوحي اليك والي الذين من قبلك لين اشركت ليحبطن عملك ولتكونن من الخاسرين",
  },
];

export function normalizeArabicForQuranMatch(text: string): string {
  return String(text || "")
    .replace(/\uFEFF/g, "")
    .replace(/[\(\)\[\]\{\}]\s*[٠-٩۰-۹\d]+\s*[\(\)\[\]\{\}]/g, " ")
    .replace(/[﴿﴾«»"'\(\)\[\]\{\}۞٭،؛؟!۔.:—–\-]/g, " ")
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0610-\u061A\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/[ةۃہ]/g, "ه")
    .replace(/[ىیے]/g, "ي")
    .replace(/ک/g, "ك")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[٠-٩۰-۹\d]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeQuranOrthographicNoSpace(normalizedText: string): string {
  return String(normalizedText || "")
    .replace(/\s+/g, "")
    .replace(/صلوه/g, "صلاه")
    .replace(/زكوه/g, "زكاه")
    .replace(/حيوه/g, "حياه")
    .replace(/مشكوه/g, "مشكاه")
    .replace(/غدوه/g, "غداه")
    .replace(/نجوه/g, "نجاه")
    .replace(/منوه/g, "مناه")
    .replace(/ربوا/g, "ربا")
    .replace(/اولائك|اوليك/g, "اوليك")
    .replace(/هولاء|هاولاء/g, "هولا")
    .replace(/ياايها|يايها/g, "يايها")
    .replace(/سماوات|سموات/g, "سموت")
    .replace(/عالمين|علمين/g, "علمين")
    .replace(/رحمان|رحمن/g, "رحمن")
    .replace(/ابراهيم|ابرهم/g, "ابراهيم")
    .replace(/اسماعيل|اسمعيل/g, "اسمعيل")
    .replace(/اسحاق|اسحق/g, "اسحق")
    .replace(/سليمان|سليمن/g, "سليمن")
    .replace(/هارون|هرون/g, "هرون")
    .replace(/شيطان|شيطن/g, "شيطن")
    .replace(/قران/g, "قران");
}

function buildEveryAyahUrl(
  surahNumber: number,
  ayahNumber: number,
  reciterFolder = "Saood_ash-Shuraym_128kbps"
): string {
  const s = String(surahNumber).padStart(3, "0");
  const a = String(ayahNumber).padStart(3, "0");
  return `https://everyayah.com/data/${reciterFolder}/${s}${a}.mp3`;
}

function buildIslamicNetworkAudioUrl(
  globalAyahNumber: number,
  edition = "ar.saoodshuraym"
): string {
  const bitrate = edition === "ar.saoodshuraym" ? 64 : 128;
  return `https://cdn.islamic.network/quran/audio/${bitrate}/${edition}/${globalAyahNumber}.mp3`;
}

const RECITER_FOLDER_MAP: Record<string, string> = {
  "ar.saoodshuraym": "Saood_ash-Shuraym_128kbps",
  "ar.abdurrahmaansudais": "Abdurrahmaan_As-Sudais_192kbps",
  "ar.alafasy": "Alafasy_128kbps",
  "ar.abdulbasitmurattal": "Abdul_Basit_Murattal_192kbps",
  "ar.husary": "Husary_128kbps",
  "ar.minshawi": "Minshawy_Murattal_128kbps",
};

const RECITER_QURAN_COM_ID: Record<string, number> = {
  "ar.saoodshuraym": 10,
  "ar.abdurrahmaansudais": 3,
  "ar.alafasy": 7,
  "ar.abdulbasitmurattal": 2,
  "ar.husary": 6,
  "ar.minshawi": 9,
};

interface QuranComAyahSegmentsData {
  audioUrl: string;
  segments: Array<{ wordNum: number; startMs: number; endMs: number }>;
  maxWordNum: number;
}

interface QuranComCacheEntry {
  value: QuranComAyahSegmentsData | null;
  expiresAt: number;
}

const _quranComSegmentsCache = new Map<string, QuranComCacheEntry>();
const QURAN_COM_HIT_TTL_MS = 24 * 60 * 60 * 1000;
const QURAN_COM_MISS_TTL_MS = 5 * 60 * 1000;

async function getQuranComAyahSegments(
  surahNumber: number,
  ayahNumber: number,
  reciter = "ar.saoodshuraym"
): Promise<QuranComAyahSegmentsData | null> {
  const qId = RECITER_QURAN_COM_ID[reciter] || 10;
  const cacheKey = `${qId}:${surahNumber}:${ayahNumber}`;
  const cachedEntry = _quranComSegmentsCache.get(cacheKey);
  if (cachedEntry && cachedEntry.expiresAt > Date.now()) {
    return cachedEntry.value;
  }

  try {
    const url = `https://api.quran.com/api/v4/recitations/${qId}/by_ayah/${surahNumber}:${ayahNumber}?fields=segments`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) {
      _quranComSegmentsCache.set(cacheKey, { value: null, expiresAt: Date.now() + QURAN_COM_MISS_TTL_MS });
      return null;
    }
    const json: any = await res.json();
    const audioFile = Array.isArray(json?.audio_files) ? json.audio_files[0] : null;
    const rawRelUrl = String(audioFile?.url || "").trim();
    const rawSegs = Array.isArray(audioFile?.segments) ? audioFile.segments : [];
    if (!rawRelUrl || rawSegs.length === 0) {
      _quranComSegmentsCache.set(cacheKey, { value: null, expiresAt: Date.now() + QURAN_COM_MISS_TTL_MS });
      return null;
    }

    const segments: Array<{ wordNum: number; startMs: number; endMs: number }> = [];
    let maxWordNum = 0;
    for (const seg of rawSegs) {
      if (!Array.isArray(seg) || seg.length < 4) continue;
      const wordNum = Number(seg[1]);
      const startMs = Number(seg[2]);
      const endMs = Number(seg[3]);
      if (
        Number.isFinite(wordNum) &&
        wordNum >= 1 &&
        Number.isFinite(startMs) &&
        Number.isFinite(endMs) &&
        endMs > startMs
      ) {
        segments.push({ wordNum, startMs, endMs });
        if (wordNum > maxWordNum) maxWordNum = wordNum;
      }
    }

    if (segments.length === 0 || maxWordNum === 0) {
      _quranComSegmentsCache.set(cacheKey, { value: null, expiresAt: Date.now() + QURAN_COM_MISS_TTL_MS });
      return null;
    }

    const fullAudioUrl = /^https?:\/\//i.test(rawRelUrl)
      ? rawRelUrl
      : `https://verses.quran.com/${rawRelUrl.replace(/^\/+/, "")}`;

    const parsed: QuranComAyahSegmentsData = {
      audioUrl: fullAudioUrl,
      segments,
      maxWordNum,
    };
    _quranComSegmentsCache.set(cacheKey, { value: parsed, expiresAt: Date.now() + QURAN_COM_HIT_TTL_MS });
    return parsed;
  } catch {
    return null;
  }
}

interface FullQuranEntry {
  surahNumber: number;
  surahNameAr: string;
  ayahNumber: number;
  globalAyahNumber: number;
  text: string;
  norm: string;
  normNoSpace: string;
  tokens: string[];
  rawTokens: string[];
}

interface FullQuranIndexStore {
  ayahs: FullQuranEntry[];
  byKey: Map<string, number>;
  surahMaxAyah: Map<number, number>;
  wordIndex: Map<string, number[]>;
  gram4Index: Map<string, number[]>;
}

const QURAN_INDEX_DISK_PATH = path.resolve(process.cwd(), "data-export", ".quran-full-index.json");
let _fullQuranStorePromise: Promise<FullQuranIndexStore> | null = null;
let _fullQuranStore: FullQuranIndexStore | null = null;

function buildStoreFromEntries(rawEntries: Array<{
  s: number;
  sn: string;
  a: number;
  g: number;
  t: string;
}>): FullQuranIndexStore {
  const ayahs: FullQuranEntry[] = [];
  const byKey = new Map<string, number>();
  const surahMaxAyah = new Map<number, number>();
  const wordIndex = new Map<string, number[]>();
  const gram4Index = new Map<string, number[]>();

  for (let i = 0; i < rawEntries.length; i++) {
    const raw = rawEntries[i];
    const cleanText = String(raw.t || "").replace(/\uFEFF/g, "").trim();
    const norm = normalizeArabicForQuranMatch(cleanText);
    const normNoSpace = normalizeQuranOrthographicNoSpace(norm);
    const rawTokens = norm.split(" ").filter(Boolean);
    const tokens = rawTokens.filter((w) => w.length >= 2);
    const entry: FullQuranEntry = {
      surahNumber: raw.s,
      surahNameAr: raw.sn,
      ayahNumber: raw.a,
      globalAyahNumber: raw.g,
      text: cleanText,
      norm,
      normNoSpace,
      tokens,
      rawTokens,
    };
    ayahs.push(entry);
    byKey.set(`${raw.s}:${raw.a}`, i);
    const prevMax = surahMaxAyah.get(raw.s) || 0;
    if (raw.a > prevMax) surahMaxAyah.set(raw.s, raw.a);

    const seenWords = new Set<string>();
    for (const tk of tokens) {
      if (tk.length >= 3 && !seenWords.has(tk)) {
        seenWords.add(tk);
        let list = wordIndex.get(tk);
        if (!list) {
          list = [];
          wordIndex.set(tk, list);
        }
        list.push(i);
      }
    }

    if (normNoSpace.length >= 4) {
      const seenGrams = new Set<string>();
      for (let k = 0; k <= normNoSpace.length - 4; k += 2) {
        const g4 = normNoSpace.slice(k, k + 4);
        if (!seenGrams.has(g4)) {
          seenGrams.add(g4);
          let gList = gram4Index.get(g4);
          if (!gList) {
            gList = [];
            gram4Index.set(g4, gList);
          }
          gList.push(i);
        }
      }
    }
  }

  return { ayahs, byKey, surahMaxAyah, wordIndex, gram4Index };
}

async function getFullQuranIndex(): Promise<FullQuranIndexStore> {
  if (_fullQuranStore) return _fullQuranStore;
  if (_fullQuranStorePromise) return _fullQuranStorePromise;

  _fullQuranStorePromise = (async () => {
    // 1. Try disk cache first (instant < 15ms startup)
    try {
      if (fs.existsSync(QURAN_INDEX_DISK_PATH)) {
        const rawJson = fs.readFileSync(QURAN_INDEX_DISK_PATH, "utf-8");
        const parsed = JSON.parse(rawJson);
        if (Array.isArray(parsed) && parsed.length >= 6200) {
          _fullQuranStore = buildStoreFromEntries(parsed);
          return _fullQuranStore;
        }
      }
    } catch {
      // Rebuild from API if disk file corrupt
    }

    // 2. Fetch full 6,236-ayah Quran from api.alquran.cloud and persist locally
    try {
      const apiRes = await fetch("https://api.alquran.cloud/v1/quran/quran-simple-clean", {
        signal: AbortSignal.timeout(12000),
      });
      if (apiRes.ok) {
        const apiData: any = await apiRes.json();
        const surahs = Array.isArray(apiData?.data?.surahs) ? apiData.data.surahs : [];
        const compactEntries: Array<{ s: number; sn: string; a: number; g: number; t: string }> = [];
        for (const s of surahs) {
          const sNum = Number(s.number);
          const sName = String(s.name || `سورة ${sNum}`).trim();
          for (const ay of s.ayahs || []) {
            compactEntries.push({
              s: sNum,
              sn: sName,
              a: Number(ay.numberInSurah),
              g: Number(ay.number),
              t: String(ay.text || "").replace(/\uFEFF/g, "").trim(),
            });
          }
        }
        if (compactEntries.length >= 6200) {
          try {
            fs.mkdirSync(path.dirname(QURAN_INDEX_DISK_PATH), { recursive: true });
            fs.writeFileSync(QURAN_INDEX_DISK_PATH, JSON.stringify(compactEntries));
          } catch {}
          _fullQuranStore = buildStoreFromEntries(compactEntries);
          return _fullQuranStore;
        }
      }
    } catch (err: any) {
      console.warn("[DAR AL TAWHID Full Quran Loader Fallback]:", err?.message || err);
    }

    // 3. Emergency fallback to embedded canonical subset
    const fallbackEntries = CANONICAL_QURAN_INDEX.map((it) => ({
      s: it.surahNumber,
      sn: it.surahNameAr,
      a: it.ayahNumber,
      g: it.globalAyahNumber,
      t: it.uthmaniText,
    }));
    _fullQuranStore = buildStoreFromEntries(fallbackEntries);
    return _fullQuranStore;
  })();

  return _fullQuranStorePromise;
}

// Pre-warm Full 6,236-Ayah index silently on module load
setTimeout(() => {
  getFullQuranIndex().catch(() => {});
}, 250);

const readerRateBuckets = new Map<string, number[]>();
function checkReaderRateLimit(req: express.Request, bucket: string, maxRequests: number, windowMs = 5 * 60 * 1000): boolean {
  const ip = String(req.ip || req.socket.remoteAddress || "127.0.0.1").replace(/^::ffff:/, "");
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const recent = (readerRateBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= maxRequests) return false;
  recent.push(now);
  readerRateBuckets.set(key, recent);
  return true;
}

// ─── 1. POST /api/reader/ocr-page — Nastaliq & Multilingual OCR via Backend OCR Service (`server/ocrService.ts`) ───
intelligentReaderRouter.post(
  "/ocr-page",
  express.json({ limit: "18mb" }),
  async (req, res) => {
    if (!checkReaderRateLimit(req, "ocr", 25, 5 * 60 * 1000)) {
      return res.status(429).json({ ok: false, error: "Too many OCR requests. Please slow down." });
    }
    try {
      const {
        imageBase64,
        mimeType = "image/jpeg",
        pageNumber = 1,
        imageWidth = 1190,
        imageHeight = 1684,
        rawPdfTextHint = "",
        preferLocalOcr = false,
      } = req.body || {};

      if (!imageBase64 || typeof imageBase64 !== "string") {
        return res.status(400).json({ error: "Missing imageBase64 payload" });
      }
      if (imageBase64.length > 16 * 1024 * 1024) {
        return res.status(413).json({ ok: false, error: "Image payload exceeds size limit" });
      }

      const ocrResult = await processPdfImageOcr({
        imageBase64,
        mimeType,
        pageNumber: Number(pageNumber) || 1,
        imageWidth: Number(imageWidth) || 1190,
        imageHeight: Number(imageHeight) || 1684,
        rawPdfTextHint: String(rawPdfTextHint || ""),
        preferLocalOcr: Boolean(preferLocalOcr),
      });

      return res.json(ocrResult);
    } catch (err: any) {
      console.error("[DAR AL TAWHID OCR Error]:", err?.message || err);
      return res.status(500).json({
        ok: false,
        error: err?.message || "OCR processing failed",
      });
    }
  }
);

function charBigramDiceNoSpace(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const gramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const g = a.slice(i, i + 2);
    gramsA.set(g, (gramsA.get(g) || 0) + 1);
  }
  let overlap = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.slice(i, i + 2);
    const c = gramsA.get(g) || 0;
    if (c > 0) {
      overlap++;
      gramsA.set(g, c - 1);
    }
  }
  return (2 * overlap) / (a.length - 1 + b.length - 1);
}

function scoreNoSpaceMatch(inputNS: string, candNS: string): {
  score: number;
  containment: number;
  dice: number;
} {
  if (!inputNS || !candNS) return { score: 0, containment: 0, dice: 0 };
  if (inputNS === candNS) return { score: 1.0, containment: 1.0, dice: 1.0 };

  if (candNS.includes(inputNS) && inputNS.length >= 12) {
    const lenRatio = inputNS.length / Math.max(1, candNS.length);
    return {
      score: Math.min(0.99, 0.86 + 0.13 * lenRatio),
      containment: 1.0,
      dice: charBigramDiceNoSpace(inputNS, candNS),
    };
  }
  if (inputNS.includes(candNS) && candNS.length >= 12) {
    const lenRatio = candNS.length / Math.max(1, inputNS.length);
    return {
      score: Math.min(0.99, 0.84 + 0.15 * lenRatio),
      containment: 1.0,
      dice: charBigramDiceNoSpace(inputNS, candNS),
    };
  }

  const dice = charBigramDiceNoSpace(inputNS, candNS);
  const shorterLen = Math.min(inputNS.length, candNS.length);
  const longerLen = Math.max(inputNS.length, candNS.length);
  // Check ordered bigram containment of shorter string inside longer string
  const gramsLong = new Map<string, number>();
  const longer = inputNS.length >= candNS.length ? inputNS : candNS;
  const shorter = inputNS.length < candNS.length ? inputNS : candNS;
  for (let i = 0; i < longer.length - 1; i++) {
    const g = longer.slice(i, i + 2);
    gramsLong.set(g, (gramsLong.get(g) || 0) + 1);
  }
  let shortHits = 0;
  for (let i = 0; i < shorter.length - 1; i++) {
    const g = shorter.slice(i, i + 2);
    const c = gramsLong.get(g) || 0;
    if (c > 0) {
      shortHits++;
      gramsLong.set(g, c - 1);
    }
  }
  const containment = shorterLen >= 4 ? shortHits / Math.max(1, shorterLen - 1) : 0;
  const lengthBalance = shorterLen / Math.max(1, longerLen);
  const score =
    lengthBalance >= 0.6
      ? dice * 0.72 + containment * 0.28
      : containment >= 0.86 && shorterLen >= 16
      ? containment * 0.78 + dice * 0.22
      : dice * 0.65 + containment * 0.35;

  return { score, containment, dice };
}

function alignWrittenTokensToEntries(
  entries: FullQuranEntry[],
  normInputNS: string
): Array<{
  entry: FullQuranEntry;
  startWord0: number;
  endWord0: number;
  totalWords: number;
  isPartial: boolean;
}> {
  if (!entries || entries.length === 0) return [];
  const tokenFormsList = entries.map((e) => {
    const raw = e.rawTokens && e.rawTokens.length > 0 ? e.rawTokens : e.norm.split(" ").filter(Boolean);
    return raw.map((tk) => normalizeQuranOrthographicNoSpace(tk));
  });

  // Skip alignment if input text is empty or contains undecoded QCF PUA glyphs
  if (!normInputNS || normInputNS.length < 8 || /[\uFB50-\uFDCFڎڈژ]/.test(normInputNS)) {
    return entries.map((e, i) => {
      const total = tokenFormsList[i].length;
      return {
        entry: e,
        startWord0: 0,
        endWord0: Math.max(0, total - 1),
        totalWords: total,
        isPartial: false,
      };
    });
  }

  // Case 1: Single Ayah — detect strict partial prefix, suffix, or mid-ayah excerpt
  if (entries.length === 1) {
    const forms = tokenFormsList[0];
    const N = forms.length;
    if (N <= 1 || normInputNS.length >= entries[0].normNoSpace.length * 0.9) {
      return [
        {
          entry: entries[0],
          startWord0: 0,
          endWord0: Math.max(0, N - 1),
          totalWords: N,
          isPartial: false,
        },
      ];
    }

    // Cumulative char lengths for O(1) slice length checks
    const cumLens = new Array<number>(N + 1).fill(0);
    for (let i = 0; i < N; i++) {
      cumLens[i + 1] = cumLens[i] + forms[i].length;
    }

    let bestS = 0;
    let bestE = N - 1;
    let bestSc = -1;
    const minLen = Math.max(5, Math.floor(normInputNS.length * 0.65));
    const maxLen = Math.ceil(normInputNS.length * 1.45);

    for (let s = 0; s < N; s++) {
      for (let e = s; e < N; e++) {
        const spanCharLen = cumLens[e + 1] - cumLens[s];
        if (spanCharLen < minLen) continue;
        if (spanCharLen > maxLen) break;

        const spanNS = forms.slice(s, e + 1).join("");
        const m = scoreNoSpaceMatch(normInputNS, spanNS);
        const lenMatch =
          1 - Math.min(0.4, Math.abs(normInputNS.length - spanNS.length) / Math.max(12, normInputNS.length));
        const sc = m.score * 0.85 + lenMatch * 0.15;
        if (sc > bestSc) {
          bestSc = sc;
          bestS = s;
          bestE = e;
        }
      }
    }

    const isPartial =
      bestSc >= 0.78 &&
      (bestS > 0 || bestE < N - 1) &&
      bestE - bestS + 1 < N;

    return [
      {
        entry: entries[0],
        startWord0: isPartial ? bestS : 0,
        endWord0: isPartial ? bestE : Math.max(0, N - 1),
        totalWords: N,
        isPartial,
      },
    ];
  }

  // Case 2: Multi-Ayah Span — check if first ayah starts mid-ayah and/or last ayah ends mid-ayah
  const firstForms = tokenFormsList[0];
  const N0 = firstForms.length;
  let firstStart = 0;
  let firstScore = -1;
  let firstTailLen = entries[0].normNoSpace.length;

  for (let s = 0; s < N0; s++) {
    const tailNS = firstForms.slice(s).join("");
    if (tailNS.length < 4) break;
    if (tailNS.length > normInputNS.length + 6) continue;
    const prefixTarget = normInputNS.slice(0, Math.min(normInputNS.length, tailNS.length));
    const m = scoreNoSpaceMatch(prefixTarget, tailNS);
    const sc = m.score;
    if (sc > firstScore + 0.005) {
      firstScore = sc;
      firstStart = s;
      firstTailLen = tailNS.length;
    }
  }
  const firstIsPartial = firstScore >= 0.78 && firstStart > 0;
  const effectiveFirstStart = firstIsPartial ? firstStart : 0;
  const consumedFirstLen = firstIsPartial ? firstTailLen : entries[0].normNoSpace.length;

  const midLen = entries
    .slice(1, entries.length - 1)
    .reduce((acc, e) => acc + e.normNoSpace.length, 0);

  const lastIdx = entries.length - 1;
  const lastForms = tokenFormsList[lastIdx];
  const NL = lastForms.length;
  const estRemainStart = Math.max(0, consumedFirstLen + midLen);
  const remainNS = normInputNS.slice(Math.max(0, estRemainStart - 2));

  let lastEnd = NL - 1;
  let lastScore = -1;

  if (remainNS.length >= 4 && remainNS.length < entries[lastIdx].normNoSpace.length * 0.92) {
    for (let e = 0; e < NL; e++) {
      const headNS = lastForms.slice(0, e + 1).join("");
      if (headNS.length < 4) continue;
      if (headNS.length > remainNS.length + 8) break;
      const m = scoreNoSpaceMatch(remainNS, headNS);
      const lenMatch =
        1 - Math.min(0.4, Math.abs(remainNS.length - headNS.length) / Math.max(10, remainNS.length));
      const sc = m.score * 0.85 + lenMatch * 0.15;
      if (sc > lastScore) {
        lastScore = sc;
        lastEnd = e;
      }
    }
  }
  const lastIsPartial = lastScore >= 0.78 && lastEnd < NL - 1;
  const effectiveLastEnd = lastIsPartial ? lastEnd : Math.max(0, NL - 1);

  return entries.map((e, i) => {
    const N = tokenFormsList[i].length;
    if (i === 0) {
      return {
        entry: e,
        startWord0: effectiveFirstStart,
        endWord0: Math.max(0, N - 1),
        totalWords: N,
        isPartial: firstIsPartial,
      };
    }
    if (i === lastIdx) {
      return {
        entry: e,
        startWord0: 0,
        endWord0: effectiveLastEnd,
        totalWords: N,
        isPartial: lastIsPartial,
      };
    }
    return {
      entry: e,
      startWord0: 0,
      endWord0: Math.max(0, N - 1),
      totalWords: N,
      isPartial: false,
    };
  });
}

async function buildAyahPayload(
  entry: FullQuranEntry,
  reciter: string,
  everyAyahFolder: string,
  partialSpan?: { startWord0: number; endWord0: number; totalWords: number; isPartial: boolean }
) {
  let directUrl = buildEveryAyahUrl(entry.surahNumber, entry.ayahNumber, everyAyahFolder);
  const backupUrl = entry.globalAyahNumber
    ? buildIslamicNetworkAudioUrl(entry.globalAyahNumber, reciter)
    : directUrl;

  let isPartialClip = false;
  let clipStartMs = 0;
  let clipEndMs = 0;
  let partialWordCount = partialSpan?.isPartial
    ? Math.max(1, partialSpan.endWord0 - partialSpan.startWord0 + 1)
    : entry.rawTokens?.length || entry.tokens.length;
  let wordTimings: Array<{ wordIndex: number; startMs: number; endMs: number; confidence: string }> | undefined;

  const totalAyahWords = partialSpan?.totalWords || entry.rawTokens?.length || entry.tokens.length || 1;
  const startWord0 = partialSpan?.isPartial ? partialSpan.startWord0 : 0;
  const endWord0 = partialSpan?.isPartial ? partialSpan.endWord0 : Math.max(0, totalAyahWords - 1);

  if (totalAyahWords > 0) {
    const qSegData = await getQuranComAyahSegments(entry.surahNumber, entry.ayahNumber, reciter);
    if (qSegData && qSegData.segments.length > 0 && qSegData.maxWordNum > 0) {
      const N = totalAyahWords;
      const M = qSegData.maxWordNum;
      const mappedStart1 =
        M === N
          ? startWord0 + 1
          : Math.max(1, Math.min(M, Math.floor((startWord0 / N) * M) + 1));
      const mappedEnd1 =
        M === N
          ? endWord0 + 1
          : Math.max(
              mappedStart1,
              Math.min(M, Math.ceil(((endWord0 + 1) / N) * M))
            );

      const segByWord = new Map<number, { startMs: number; endMs: number }>();
      for (const s of qSegData.segments) {
        const prev = segByWord.get(s.wordNum);
        if (!prev) {
          segByWord.set(s.wordNum, { startMs: s.startMs, endMs: s.endMs });
        } else {
          segByWord.set(s.wordNum, {
            startMs: Math.min(prev.startMs, s.startMs),
            endMs: Math.max(prev.endMs, s.endMs),
          });
        }
      }

      const sliceSegs: Array<{ startMs: number; endMs: number }> = [];
      for (let w1 = mappedStart1; w1 <= mappedEnd1; w1++) {
        const found = segByWord.get(w1);
        if (found) sliceSegs.push(found);
      }

      if (sliceSegs.length > 0) {
        directUrl = qSegData.audioUrl;
        if (partialSpan?.isPartial) {
          isPartialClip = true;
          clipStartMs =
            startWord0 === 0
              ? 0
              : Math.max(0, sliceSegs[0].startMs - 55);
          clipEndMs =
            endWord0 >= N - 1
              ? 0
              : sliceSegs[sliceSegs.length - 1].endMs + 115;
        }

        const targetTokenSlice = (entry.rawTokens || []).slice(
          startWord0,
          endWord0 + 1
        );
        if (targetTokenSlice.length > 0) {
          wordTimings = targetTokenSlice.map((wText, i) => {
            const segIdx = Math.min(
              sliceSegs.length - 1,
              Math.floor((i / targetTokenSlice.length) * sliceSegs.length)
            );
            return {
              word: wText,
              wordIndex: i,
              startMs: sliceSegs[segIdx].startMs,
              endMs: sliceSegs[segIdx].endMs,
              confidence: "quran-com-segments",
            };
          });
        }
      }
    }
  }

  return {
    surahNumber: entry.surahNumber,
    surahName: entry.surahNameAr,
    ayahNumber: entry.ayahNumber,
    globalAyahNumber: entry.globalAyahNumber,
    uthmaniText: entry.text,
    normalizedWordCount: partialWordCount,
    partialWordCount,
    isPartialClip,
    clipStartMs,
    clipEndMs,
    wordTimings,
    reciterId: reciter,
    audioUrl: `/api/reader/quran-audio?url=${encodeURIComponent(directUrl)}`,
    directAudioUrl: directUrl,
    backupAudioUrl: backupUrl,
  };
}

async function buildVerifiedResponseFromEntries(
  entries: FullQuranEntry[],
  reciter: string,
  everyAyahFolder: string,
  confidence: number,
  normInputNS = ""
) {
  const first = entries[0];
  const last = entries[entries.length - 1];
  const spans = alignWrittenTokensToEntries(entries, normInputNS);
  const ayahList = await Promise.all(
    entries.map((e, idx) => buildAyahPayload(e, reciter, everyAyahFolder, spans[idx]))
  );
  const primary = ayahList[0];
  return {
    verified: true,
    confidence: Number(confidence.toFixed(3)),
    surahNumber: first.surahNumber,
    surahName: first.surahNameAr,
    ayahNumber: first.ayahNumber,
    endAyahNumber: last.ayahNumber,
    globalAyahNumber: first.globalAyahNumber,
    uthmaniText: entries.map((e) => e.text).join(" ۝ "),
    reciterId: reciter,
    audioUrl: primary.audioUrl,
    directAudioUrl: primary.directAudioUrl,
    backupAudioUrl: primary.backupAudioUrl,
    ayahList,
  };
}

function maybeFlipRtlDigits(num: number, maxAllowed: number): number[] {
  if (!num || num <= 0) return [];
  const candidates = [num];
  if (num >= 10 && num <= 999) {
    const rev = Number(String(num).split("").reverse().join(""));
    if (rev > 0 && rev !== num && rev <= maxAllowed) {
      candidates.push(rev);
    }
  }
  return candidates.filter((n) => n >= 1 && n <= maxAllowed);
}

async function verifySingleQuranVerse(params: {
  text?: string;
  surahHint?: number;
  ayahHint?: number;
  endAyahHint?: number;
  hasQuranBrackets?: boolean;
  isQcfMushaf?: boolean;
  reciter?: string;
}) {
  const reciter = String(params.reciter || "ar.saoodshuraym");
  const everyAyahFolder =
    RECITER_FOLDER_MAP[reciter] || "Saood_ash-Shuraym_128kbps";

  const store = await getFullQuranIndex();
  const rawText = String(params.text || "").trim();
  const rawNoTash = rawText.replace(/[\u064B-\u065F\u0670]/g, "");
  const hasBrackets =
    Boolean(params.hasQuranBrackets) ||
    rawText.includes("﴿") ||
    rawText.includes("﴾");
  const isQcfMushaf = Boolean(params.isQcfMushaf);

  // Guard against commentary/Tafsir transitions or non-Quranic text (even if brackets were present around mixed text)
  const hasInlineTafsirMarker =
    /(?:^|\s)(?:أي|يعني|ومعناه|تفسيره|والمراد\s+بقوله|المعنى|الشرح)\s*[:：]/.test(rawNoTash);
  if (hasInlineTafsirMarker) {
    return {
      verified: false,
      status: "unverified",
      confidence: 0,
      reason: "Segment contains attached Tafsir/commentary markers; must be separated before Quran verification.",
    };
  }

  // Guard unbracketed quotes so author duas, Hadiths, TOC & bibliography items are NEVER misclassified as Quran
  if (!hasBrackets && !isQcfMushaf) {
    const isExcludedNonQuran =
      /[«»]/.test(rawText) ||
      /^\s*[٠-٩۰-۹\d]{1,3}\s*[-–—۔.]/.test(rawNoTash) ||
      /(?:وآخر\s+دعوانا|وصلى\s+الله\s+وسلم\s+على\s+نبينا|الصلاة\s+والسلام\s+على|أشرف\s+الأنبياء\s+والمرسلين|مدارج\s+السالكين|الناشر\s*:|عدد\s+الأجزاء)/.test(
        rawNoTash
      ) ||
      /^(?:حدثنا|أخبرنا|عن\s|رواه|أخرجه|متفق\s+عليه|قال\s+رسول\s+الله|قال\s+النبي|اللهم)/.test(
        rawNoTash
      );
    if (isExcludedNonQuran) {
      return {
        verified: false,
        status: "unverified",
        confidence: 0,
        reason: "Excluded non-Quranic quote (Hadith, Dua, TOC, or Bibliography).",
      };
    }
  }

  const normInput = normalizeArabicForQuranMatch(rawText);
  const normInputNS = normalizeQuranOrthographicNoSpace(normInput);
  const sHint = Number(params.surahHint || 0);
  const aHintRaw = Number(params.ayahHint || 0);
  const eHintRaw = Number(params.endAyahHint || 0);

  // 1. If Footnote Citation or Inline [Surah: Ayah] provided:
  if (sHint >= 1 && sHint <= 114 && aHintRaw >= 1) {
    const maxAy = store.surahMaxAyah.get(sHint) || 300;
    const startCandidates = maybeFlipRtlDigits(aHintRaw, maxAy);

    // For truly undecoded King Fahd Mushaf QCF glyphs (no readable Arabic letters in normInputNS),
    // resolve directly via verified (surah, ayah) citation. If readable Arabic letters exist,
    // verify them against the actual Quranic text below instead of blindly trusting the hint!
    if (isQcfMushaf && (!normInputNS || normInputNS.length < 6)) {
      const qcfStart = startCandidates[0] || aHintRaw;
      const qcfEnd =
        eHintRaw > qcfStart && eHintRaw <= maxAy && eHintRaw - qcfStart <= 10
          ? eHintRaw
          : qcfStart;
      const qcfSlice: FullQuranEntry[] = [];
      for (let a = qcfStart; a <= qcfEnd; a++) {
        const idx = store.byKey.get(`${sHint}:${a}`);
        if (idx !== undefined) qcfSlice.push(store.ayahs[idx]);
      }
      if (qcfSlice.length > 0) {
        return await buildVerifiedResponseFromEntries(
          qcfSlice,
          reciter,
          everyAyahFolder,
          0.99,
          ""
        );
      }
    }

    let bestHintSlice: FullQuranEntry[] | null = null;
    let bestHintScore = -1;
    let bestHintContainment = 0;

    for (const st of startCandidates) {
      const ends = [st];
      if (eHintRaw > 0 && eHintRaw !== aHintRaw) {
        const endCandidates = maybeFlipRtlDigits(eHintRaw, maxAy);
        for (const en of endCandidates) {
          if (en >= st && en - st <= 10 && !ends.includes(en)) {
            ends.push(en);
          }
        }
      }

      for (const en of ends) {
        const slice: FullQuranEntry[] = [];
        for (let a = st; a <= en; a++) {
          const idx = store.byKey.get(`${sHint}:${a}`);
          if (idx !== undefined) slice.push(store.ayahs[idx]);
        }
        if (slice.length === 0) continue;

        if (!normInputNS || normInputNS.length < 6) {
          continue;
        }

        const joinedNS = slice.map((e) => e.normNoSpace).join("");
        const m = scoreNoSpaceMatch(normInputNS, joinedNS);
        const lenDiffBonus =
          1 - Math.min(0.4, Math.abs(normInputNS.length - joinedNS.length) / Math.max(20, normInputNS.length, joinedNS.length));
        const sc = m.score * 0.88 + lenDiffBonus * 0.12;
        if (sc > bestHintScore) {
          bestHintScore = sc;
          bestHintContainment = m.containment;
          bestHintSlice = slice;
        }
      }
    }

    const bestHintJoinedLen = bestHintSlice
      ? bestHintSlice.reduce((acc, e) => acc + e.normNoSpace.length, 0)
      : 0;
    const hintCoversFullInput =
      bestHintJoinedLen > 0 && normInputNS.length <= bestHintJoinedLen * 1.08;
    if (
      bestHintSlice &&
      hintCoversFullInput &&
      (bestHintScore >= 0.94 || (bestHintContainment >= 0.94 && normInputNS.length >= 6))
    ) {
      return await buildVerifiedResponseFromEntries(
        bestHintSlice,
        reciter,
        everyAyahFolder,
        Math.min(1.0, Math.max(0.95, bestHintScore, bestHintContainment)),
        normInputNS
      );
    }
  }

  const minAllowedInput = hasBrackets ? 6 : 12;
  if (!normInputNS || normInputNS.length < minAllowedInput) {
    return {
      verified: false,
      status: "unverified",
      confidence: 0,
      reason: "Text too short for strict Quran verification",
    };
  }

  // 2. Full 6,236-Ayah Local Inverted-Token + Character-4gram Search
  const candidateScores = new Map<number, number>();
  const inputTokens = normInput.split(" ").filter((w) => w.length >= 3);

  for (const tk of inputTokens) {
    const list = store.wordIndex.get(tk);
    if (!list) continue;
    const weight = list.length <= 5 ? 6 : list.length <= 30 ? 3.5 : list.length <= 150 ? 1.5 : 0.4;
    for (const ayIdx of list) {
      candidateScores.set(ayIdx, (candidateScores.get(ayIdx) || 0) + weight);
    }
  }

  // 4-gram fallback for PDFs with split Arabic words
  if (normInputNS.length >= 8) {
    const step = normInputNS.length > 90 ? 4 : 2;
    for (let k = 0; k <= normInputNS.length - 4; k += step) {
      const g4 = normInputNS.slice(k, k + 4);
      const list = store.gram4Index.get(g4);
      if (!list || list.length > 450) continue;
      const gWeight = list.length <= 12 ? 1.8 : list.length <= 180 ? 0.6 : 0.25;
      for (const ayIdx of list) {
        candidateScores.set(ayIdx, (candidateScores.get(ayIdx) || 0) + gWeight);
      }
    }
  }

  const rankedStartIndices = [...candidateScores.entries()]
    .map(([idx, rawSc]) => {
      const bonus = sHint > 0 && store.ayahs[idx]?.surahNumber === sHint ? 4.0 : 0;
      return { idx, sc: rawSc + bonus };
    })
    .sort((a, b) => b.sc - a.sc)
    .slice(0, 80)
    .map((x) => x.idx);

  const exactScanMinLen = hasBrackets ? 6 : 12;
  if (rankedStartIndices.length === 0 && normInputNS.length >= exactScanMinLen) {
    for (let i = 0; i < store.ayahs.length; i++) {
      const aNS = store.ayahs[i].normNoSpace;
      if (aNS.includes(normInputNS) || normInputNS.includes(aNS)) {
        rankedStartIndices.push(i);
        if (rankedStartIndices.length >= 15) break;
      }
    }
  }

  let bestSlice: FullQuranEntry[] | null = null;
  let bestCombinedScore = 0;
  let bestContainment = 0;
  let bestInputFullyContainedInVerse = false;

  for (const startIdx of rankedStartIndices) {
    const startEntry = store.ayahs[startIdx];
    if (!startEntry) continue;

    let accumNS = "";
    const span: FullQuranEntry[] = [];
    for (let k = 0; k < 6; k++) {
      const curr = store.ayahs[startIdx + k];
      if (!curr || curr.surahNumber !== startEntry.surahNumber) break;
      span.push(curr);
      accumNS += curr.normNoSpace;

      const m = scoreNoSpaceMatch(normInputNS, accumNS);

      // Check whether the candidate text is 100% contained inside the verse(s) without extra commentary words
      const inputFullyInsideVerse =
        accumNS.includes(normInputNS) ||
        (normInputNS.length <= accumNS.length * 1.06 && m.containment >= 0.94);

      let isMinimalMultiAyahContainment = false;
      if (k > 0 && accumNS.includes(normInputNS)) {
        const firstTail = span[0].normNoSpace.slice(-Math.min(6, span[0].normNoSpace.length));
        const lastHead = curr.normNoSpace.slice(0, Math.min(6, curr.normNoSpace.length));
        const withoutLast = accumNS.slice(0, accumNS.length - curr.normNoSpace.length);
        const withoutFirst = accumNS.slice(span[0].normNoSpace.length);
        if (
          !withoutLast.includes(normInputNS) &&
          !withoutFirst.includes(normInputNS) &&
          normInputNS.includes(firstTail) &&
          normInputNS.includes(lastHead)
        ) {
          isMinimalMultiAyahContainment = true;
        }
      }

      // Heavy penalty if normInputNS is longer than the verse (indicating extra Tafsir/commentary words attached!)
      const extraInputPenalty =
        normInputNS.length > accumNS.length * 1.06
          ? Math.min(0.6, (normInputNS.length - accumNS.length) / Math.max(15, normInputNS.length))
          : 0;
      const overshootPenalty = isMinimalMultiAyahContainment
        ? 0
        : k > 0 && accumNS.length > normInputNS.length * 1.25
        ? Math.min(0.25, (accumNS.length - normInputNS.length * 1.25) / Math.max(40, accumNS.length))
        : 0;
      const multiAyahBonus = isMinimalMultiAyahContainment ? 0.06 : 0;
      const finalScore = isMinimalMultiAyahContainment
        ? Math.max(m.score, 0.975)
        : m.score - overshootPenalty - extraInputPenalty + multiAyahBonus;

      if (finalScore > bestCombinedScore) {
        bestCombinedScore = finalScore;
        bestContainment = m.containment;
        bestInputFullyContainedInVerse = inputFullyInsideVerse;
        bestSlice = [...span];
      }

      if (k >= 1 && accumNS.length >= normInputNS.length * 1.35 && !accumNS.includes(normInputNS)) break;
      if (isMinimalMultiAyahContainment) break;
    }
  }

  // Strict Deterministic Verification Gate (>= 0.94):
  // - Never accept fuzzy similarity < 0.94 or segments with extra commentary words!
  const threshold = 0.94;
  const minChars = hasBrackets ? 6 : 15;

  if (
    bestSlice &&
    normInputNS.length >= minChars &&
    bestInputFullyContainedInVerse &&
    (bestCombinedScore >= threshold || (bestContainment >= 0.94 && normInputNS.length >= minChars))
  ) {
    const conf = Math.min(0.999, Math.max(bestCombinedScore, bestContainment * 0.98));
    return await buildVerifiedResponseFromEntries(bestSlice, reciter, everyAyahFolder, conf, normInputNS);
  }

  return {
    verified: false,
    status: "unverified",
    confidence: Number(bestCombinedScore.toFixed(3)),
    reason: "Ayah not verified with >= 94% exact deterministic certainty; refusing to substitute or guess recording.",
  };
}

// ─── 2. POST /api/reader/verify-quran — Authentic Quranic Verse Verification (Full 6,236-Ayah Engine) ───
intelligentReaderRouter.post("/verify-quran", express.json({ limit: "512kb" }), async (req, res) => {
  if (!checkReaderRateLimit(req, "verify_quran", 120, 5 * 60 * 1000)) {
    return res.status(429).json({ verified: false, error: "Too many verification requests." });
  }
  try {
    const {
      text,
      surahHint,
      ayahHint,
      endAyahHint,
      hasQuranBrackets,
      isQcfMushaf,
      reciter = "ar.saoodshuraym",
    } = req.body || {};

    const result = await verifySingleQuranVerse({
      text,
      surahHint,
      ayahHint,
      endAyahHint,
      hasQuranBrackets,
      isQcfMushaf,
      reciter,
    });
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ verified: false, error: err?.message || "Verification error" });
  }
});

// ─── 2b. POST /api/reader/verify-quran-batch — Single-Round-Trip Batch Verification for Entire Page ───
intelligentReaderRouter.post("/verify-quran-batch", express.json({ limit: "2mb" }), async (req, res) => {
  if (!checkReaderRateLimit(req, "verify_quran_batch", 40, 5 * 60 * 1000)) {
    return res.status(429).json({ ok: false, error: "Too many batch verification requests." });
  }
  try {
    const { items = [], reciter = "ar.saoodshuraym" } = req.body || {};
    if (!Array.isArray(items)) {
      return res.status(400).json({ ok: false, error: "Expected items array" });
    }
    const capped = items.slice(0, 60);
    const results = await Promise.all(
      capped.map(async (item: any, idx: number) => {
        const verified = await verifySingleQuranVerse({
          text: item?.text,
          surahHint: item?.surahHint,
          ayahHint: item?.ayahHint,
          endAyahHint: item?.endAyahHint,
          hasQuranBrackets: item?.hasQuranBrackets,
          isQcfMushaf: Boolean(item?.isQcfMushaf),
          reciter: item?.reciter || reciter,
        });
        return {
          id: item?.id ?? idx,
          ...verified,
        };
      })
    );
    return res.json({ ok: true, results });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || "Batch verification error" });
  }
});

// ─── 3. GET /api/reader/quran-audio — Cached & CORS-Safe Sudais Quran Recitation Proxy ───
const quranAudioLruCache = new Map<string, { contentType: string; buf: Buffer }>();
const MAX_QURAN_AUDIO_LRU = 120;

function sendQuranAudioWithRange(
  req: express.Request,
  res: express.Response,
  buf: Buffer,
  contentType: string,
  cacheStatus: "HIT" | "MISS"
) {
  const total = buf.length;
  res.setHeader("Content-Type", contentType);
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Cache-Control", "public, max-age=604800, immutable");
  res.setHeader("X-Audio-Cache", cacheStatus);

  const rangeHeader = String(req.headers.range || "").trim();
  if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader)) {
    const [rawStart, rawEnd] = rangeHeader.replace(/^bytes=/i, "").split("-");
    const start = rawStart ? parseInt(rawStart, 10) : 0;
    const end = rawEnd ? Math.min(parseInt(rawEnd, 10), total - 1) : total - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total || start < 0) {
      res.setHeader("Content-Range", `bytes */${total}`);
      return res.status(416).end();
    }
    const slice = buf.subarray(start, end + 1);
    res.setHeader("Content-Range", `bytes ${start}-${end}/${total}`);
    res.setHeader("Content-Length", String(slice.length));
    return res.status(206).send(slice);
  }

  res.setHeader("Content-Length", String(total));
  return res.status(200).send(buf);
}

intelligentReaderRouter.get("/quran-audio", async (req, res) => {
  try {
    const rawUrl = String(req.query.url || "").trim();
    if (!rawUrl || !/^https:\/\/(everyayah\.com|cdn\.islamic\.network|verses\.quran\.com|audio\.qurancdn\.com)\//i.test(rawUrl)) {
      return res.status(400).send("Invalid Quran audio CDN URL");
    }

    const cached = quranAudioLruCache.get(rawUrl);
    if (cached) {
      // Refresh LRU position
      quranAudioLruCache.delete(rawUrl);
      quranAudioLruCache.set(rawUrl, cached);
      return sendQuranAudioWithRange(req, res, cached.buf, cached.contentType, "HIT");
    }

    const MAX_QURAN_AUDIO_BYTES = 10 * 1024 * 1024;
    const upstream = await fetch(rawUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      return res.status(400).send("Redirects are not permitted for Quran audio proxy");
    }
    if (!upstream.ok) {
      return res.status(upstream.status).send("Upstream audio unavailable");
    }
    const declaredLen = Number(upstream.headers.get("content-length") || "0");
    if (declaredLen > MAX_QURAN_AUDIO_BYTES) {
      return res.status(413).send("Quran audio exceeds maximum allowed size");
    }
    const contentType = upstream.headers.get("content-type") || "audio/mpeg";
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.length > MAX_QURAN_AUDIO_BYTES) {
      return res.status(413).send("Quran audio exceeds maximum allowed size");
    }
    if (buf.length > 256) {
      if (quranAudioLruCache.size >= MAX_QURAN_AUDIO_LRU) {
        const oldestKey = quranAudioLruCache.keys().next().value;
        if (oldestKey) quranAudioLruCache.delete(oldestKey);
      }
      quranAudioLruCache.set(rawUrl, { contentType, buf });
    }
    return sendQuranAudioWithRange(req, res, buf, contentType, "MISS");
  } catch (err: any) {
    return res.status(502).send(err?.message || "Failed to proxy Quran audio");
  }
});

// ─── Helper: Build WAV Header for Raw 24kHz 16-bit Mono PCM & Compute Acoustic Word Envelope Timings ───
function pcmBase64ToWavAndTimings(
  pcmBase64: string,
  words: string[],
  sampleRate = 24000
): {
  wavBase64: string;
  durationMs: number;
  wordTimings: Array<{ word: string; wordIndex: number; startMs: number; endMs: number; confidence: string }>;
} {
  const rawBuf = Buffer.from(pcmBase64, "base64");
  const hasRiffHeader =
    rawBuf.length > 44 &&
    rawBuf.subarray(0, 4).toString("ascii") === "RIFF" &&
    rawBuf.subarray(8, 12).toString("ascii") === "WAVE";

  const pcmBuf = hasRiffHeader ? rawBuf.subarray(44) : rawBuf;
  const effectiveSampleRate = hasRiffHeader ? rawBuf.readUInt32LE(24) || sampleRate : sampleRate;
  const numSamples = Math.floor(pcmBuf.length / 2);
  const durationMs = Math.round((numSamples / effectiveSampleRate) * 1000);

  let wavBuf: Buffer;
  if (hasRiffHeader) {
    wavBuf = rawBuf;
  } else {
    const wavHeader = Buffer.alloc(44);
    const byteRate = effectiveSampleRate * 2;
    wavHeader.write("RIFF", 0);
    wavHeader.writeUInt32LE(36 + pcmBuf.length, 4);
    wavHeader.write("WAVE", 8);
    wavHeader.write("fmt ", 12);
    wavHeader.writeUInt32LE(16, 16);
    wavHeader.writeUInt16LE(1, 20);
    wavHeader.writeUInt16LE(1, 22);
    wavHeader.writeUInt32LE(effectiveSampleRate, 24);
    wavHeader.writeUInt32LE(byteRate, 28);
    wavHeader.writeUInt16LE(2, 32);
    wavHeader.writeUInt16LE(16, 34);
    wavHeader.write("data", 36);
    wavHeader.writeUInt32LE(pcmBuf.length, 40);
    wavBuf = Buffer.concat([wavHeader, pcmBuf]);
  }

  const frameSamples = Math.floor(effectiveSampleRate * 0.02);
  const totalFrames = Math.max(1, Math.floor(numSamples / frameSamples));
  const frameEnergies: number[] = [];
  let maxEnergy = 1;

  for (let f = 0; f < totalFrames; f++) {
    let sumSq = 0;
    const startSample = f * frameSamples;
    for (let i = 0; i < frameSamples; i++) {
      const byteIdx = (startSample + i) * 2;
      if (byteIdx + 1 < pcmBuf.length) {
        const sample = pcmBuf.readInt16LE(byteIdx);
        sumSq += sample * sample;
      }
    }
    const rms = Math.sqrt(sumSq / frameSamples);
    frameEnergies.push(rms);
    if (rms > maxEnergy) maxEnergy = rms;
  }

  const silenceThreshold = maxEnergy * 0.04;
  let firstActiveFrame = 0;
  while (firstActiveFrame < totalFrames - 1 && frameEnergies[firstActiveFrame] < silenceThreshold) {
    firstActiveFrame++;
  }
  let lastActiveFrame = totalFrames - 1;
  while (lastActiveFrame > firstActiveFrame && frameEnergies[lastActiveFrame] < silenceThreshold) {
    lastActiveFrame--;
  }

  const speechStartMs = firstActiveFrame * 20;
  const speechEndMs = Math.max(speechStartMs + 100, (lastActiveFrame + 1) * 20);
  const activeDurationMs = Math.max(100, speechEndMs - speechStartMs);

  const weights = words.map((w) => {
    const clean = w.replace(/[^\u0600-\u06FF\u0750-\u077F\w]/g, "");
    const longVowels = (clean.match(/[اويىےآ]/g) || []).length;
    const hasPausePunct = /[،؛,.؟!۔:]/.test(w);
    return Math.max(1.2, clean.length * 0.85 + longVowels * 0.55 + (hasPausePunct ? 2.4 : 0));
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;

  const wordTimings: Array<{ word: string; wordIndex: number; startMs: number; endMs: number; confidence: string }> = [];
  let cursorMs = speechStartMs;
  let accWeight = 0;

  for (let i = 0; i < words.length; i++) {
    accWeight += weights[i];
    const targetEndMs =
      i === words.length - 1
        ? speechEndMs
        : speechStartMs + Math.round((accWeight / totalWeight) * activeDurationMs);

    let snappedEndMs = targetEndMs;
    if (i < words.length - 1) {
      const centerFrame = Math.min(totalFrames - 1, Math.max(0, Math.round(targetEndMs / 20)));
      let minRms = Infinity;
      let bestFrame = centerFrame;
      for (let df = -3; df <= 3; df++) {
        const cf = centerFrame + df;
        if (cf > firstActiveFrame && cf < lastActiveFrame) {
          if (frameEnergies[cf] < minRms) {
            minRms = frameEnergies[cf];
            bestFrame = cf;
          }
        }
      }
      snappedEndMs = Math.max(cursorMs + 40, bestFrame * 20);
    }

    wordTimings.push({
      word: words[i],
      wordIndex: i,
      startMs: cursorMs,
      endMs: Math.max(cursorMs + 40, snappedEndMs),
      confidence: "acoustic-energy-aligned",
    });
    cursorMs = Math.max(cursorMs + 40, snappedEndMs);
  }

  return {
    wavBase64: wavBuf.toString("base64"),
    durationMs,
    wordTimings,
  };
}

export interface TtsProsodyOptions {
  preset?: "scholarly" | "measured" | "narrative" | string;
  enabled?: boolean;
  arabicTashkeel?: boolean;
  urduProofread?: boolean;
  hadithRateDelta?: number;
  pitchDeltaHz?: number;
}

function canonicalizeShaddaOrderServer(text: string): string {
  return String(text || "")
    .replace(/\s+([\u064B-\u065F\u0670]+)/g, "$1")
    .replace(/([\u064B-\u0650\u0652\u0670]+)\u0651/g, "\u0651$1")
    .replace(/([\u064B-\u0652\u0670])\1+/g, "$1")
    .replace(/ا([\u064B-\u0652]*)\u0654/g, "أ$1")
    .replace(/ا([\u064B-\u0652]*)\u0655/g, "إ$1");
}

/**
 * Arabic Tashkeel Normalization & Scholarly Vocalization Proofreading for TTS:
 * - Preserves author wording while fixing decomposed/misordered diacritics and expanding honorifics
 *   with complete Classical Arabic vocalization (tashkeel) so `ar-SA-HamedNeural` articulates clearly.
 */
export function proofreadArabicTashkeelForTts(text: string, segmentType = "arabic_quote"): string {
  if (!text) return "";
  let s = canonicalizeShaddaOrderServer(canonicalizeTextForLanguageServer(text, true));

  // Normalize common unvocalized or typoed Islamic honorifics, Hadith chains & scholarly expressions
  s = s
    .replace(/الل([هہ])([\u064B-\u0650\u0652\u0670]*)\u0651\u0670?([\u064B-\u0650\u0652]*)/g, "اللَّ$1$2$3")
    .replace(/لِ?ل([هہ])([\u064B-\u0650\u0652\u0670]*)\u0651\u0670?([\u064B-\u0650\u0652]*)/g, "لِلَّ$1ِ")
    .replace(/ﷺ/g, " صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ ")
    .replace(/ﷻ/g, " جَلَّ جَلَالُهُ ")
    .replace(/(?:^|\s)صلى\s+الله\s+عليه\s+وآله\s+وصحبه\s+وسلم(?=\s|$|[۔.،؛؟!:])/g, " صَلَّى اللَّهُ عَلَيْهِ وَآلِهِ وَصَحْبِهِ وَسَلَّمَ")
    .replace(/(?:^|\s)صلى\s+الله\s+عليه\s+وآله\s+وسلم(?=\s|$|[۔.،؛؟!:])/g, " صَلَّى اللَّهُ عَلَيْهِ وَآلِهِ وَسَلَّمَ")
    .replace(/(?:^|\s)صلى\s+الله\s+عليه\s+وسلم(?=\s|$|[۔.،؛؟!:])/g, " صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ")
    .replace(/(?:^|\s)عليه\s+الصل[اوٰ]+[ةه]\s+والسلام(?=\s|$|[۔.،؛؟!:])/g, " عَلَيْهِ الصَّلَاةُ وَالسَّلَامُ")
    .replace(/(?:^|\s)عليهم\s+الصل[اوٰ]+[ةه]\s+والسلام(?=\s|$|[۔.،؛؟!:])/g, " عَلَيْهِمُ الصَّلَاةُ وَالسَّلَامُ")
    .replace(/(?:^|\s)عليهما\s+الصل[اوٰ]+[ةه]\s+والسلام(?=\s|$|[۔.،؛؟!:])/g, " عَلَيْهِمَا الصَّلَاةُ وَالسَّلَامُ")
    .replace(/(?:^|\s)عز\s+وجل(?=\s|$|[۔.،؛؟!:])/g, " عَزَّ وَجَلَّ")
    .replace(/(?:^|\s)جل\s+جلاله(?=\s|$|[۔.،؛؟!:])/g, " جَلَّ جَلَالُهُ")
    .replace(/(?:^|\s)تبارك\s+وتعالى(?=\s|$|[۔.،؛؟!:])/g, " تَبَارَكَ وَتَعَالَى")
    .replace(/(?:^|\s)رضي\s+الله\s+عنهما(?=\s|$|[۔.،؛؟!:])/g, " رَضِيَ اللَّهُ عَنْهُمَا")
    .replace(/(?:^|\s)رضي\s+الله\s+عنهم(?=\s|$|[۔.،؛؟!:])/g, " رَضِيَ اللَّهُ عَنْهُمْ")
    .replace(/(?:^|\s)رضي\s+الله\s+عنها(?=\s|$|[۔.،؛؟!:])/g, " رَضِيَ اللَّهُ عَنْهَا")
    .replace(/(?:^|\s)رضي\s+الله\s+عنهن(?=\s|$|[۔.،؛؟!:])/g, " رَضِيَ اللَّهُ عَنْهُنَّ")
    .replace(/(?:^|\s)رضي\s+الله\s+عنه(?=\s|$|[۔.،؛؟!:])/g, " رَضِيَ اللَّهُ عَنْهُ")
    .replace(/(?:^|\s)رحمه\s+الله(?=\s|$|[۔.،؛؟!:])/g, " رَحِمَهُ اللَّهُ")
    .replace(/(?:^|\s)رحمها\s+الله(?=\s|$|[۔.،؛؟!:])/g, " رَحِمَهَا اللَّهُ")
    .replace(/(?:^|\s)رحمهم\s+الله(?=\s|$|[۔.،؛؟!:])/g, " رَحِمَهُمُ اللَّهُ")
    .replace(/(?:^|\s)رحمهما\s+الله(?=\s|$|[۔.،؛؟!:])/g, " رَحِمَهُمَا اللَّهُ")
    .replace(/(?:^|\s)حفظه\s+الله(?=\s|$|[۔.،؛؟!:])/g, " حَفِظَهُ اللَّهُ")
    .replace(/(?:^|\s)عليه\s+السلام(?=\s|$|[۔.،؛؟!:])/g, " عَلَيْهِ السَّلَامُ")
    .replace(/(?:^|\s)عليها\s+السلام(?=\s|$|[۔.،؛؟!:])/g, " عَلَيْهَا السَّلَامُ")
    .replace(/(?:^|\s)عليهما\s+السلام(?=\s|$|[۔.،؛؟!:])/g, " عَلَيْهِمَا السَّلَامُ")
    .replace(/(?:^|\s)عليهم\s+السلام(?=\s|$|[۔.،؛؟!:])/g, " عَلَيْهِمُ السَّلَامُ")
    .replace(/(?:^|\s)سبحانه\s+وتعالى(?=\s|$|[۔.،؛؟!:])/g, " سُبْحَانَهُ وَتَعَالَى")
    .replace(/(?:^|\s)أما\s+بعد(?=\s|$|[۔.،؛؟!:])/g, " أَمَّا بَعْدُ")
    .replace(/وآخر\s+دعوانا\s+أن\s+الحمد\s+لله\s+رب\s+العالمين/g, "وَآخِرُ دَعْوَانَا أَنِ الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ")
    .replace(/وصلى\s+الله\s+(?:وسلم\s+)?على\s+نبينا\s+محمد/g, "وَصَلَّى اللَّهُ وَسَلَّمَ عَلَى نَبِيِّنَا مُحَمَّدٍ")
    .replace(/إن\s+شاء\s+الله/g, "إِنْ شَاءَ اللَّهُ")
    .replace(/بسم\s+الله\s+الرحمن\s+الرحيم/g, "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ")
    .replace(/الحمد\s+لله\s+رب\s+العالمين/g, "الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ")
    .replace(/إنما\s+الأعمال\s+بالنيات/g, "إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ")
    .replace(/(?:^|\s)متفق\s+عليه(?=\s|$|[۔.،؛؟!:])/g, " مُتَّفَقٌ عَلَيْهِ")
    .replace(/(?:^|\s)رواه\s+البخاري(?=\s|$|[۔.،؛؟!:])/g, " رَوَاهُ الْبُخَارِيُّ")
    .replace(/(?:^|\s)رواه\s+مسلم(?=\s|$|[۔.،؛؟!:])/g, " رَوَاهُ مُسْلِمٌ")
    .replace(/(?:^|\s)رواه\s+الترمذي(?=\s|$|[۔.،؛؟!:])/g, " رَوَاهُ التِّرْمِذِيُّ")
    .replace(/(?:^|\s)رواه\s+أبو\s+داود(?=\s|$|[۔.،؛؟!:])/g, " رَوَاهُ أَبُو دَاوُدَ")
    .replace(/(?:^|\s)رواه\s+النسائي(?=\s|$|[۔.،؛؟!:])/g, " رَوَاهُ النَّسَائِيُّ")
    .replace(/(?:^|\s)رواه\s+ابن\s+ماجه(?=\s|$|[۔.،؛؟!:])/g, " رَوَاهُ ابْنُ مَاجَهْ")
    .replace(/(?:^|\s)رواه\s+أحمد(?=\s|$|[۔.،؛؟!:])/g, " رَوَاهُ أَحْمَدُ")
    .replace(/(?:^|\s)أخرجه\s+البخاري(?=\s|$|[۔.،؛؟!:])/g, " أَخْرَجَهُ الْبُخَارِيُّ")
    .replace(/(?:^|\s)أخرجه\s+مسلم(?=\s|$|[۔.،؛؟!:])/g, " أَخْرَجَهُ مُسْلِمٌ")
    .replace(/(?:^|\s)قال\s+رسول\s+الله(?=\s|$|[۔.،؛؟!:])/g, " قَالَ رَسُولُ اللَّهِ")
    .replace(/(?:^|\s)قال\s+النبي(?=\s|$|[۔.،؛؟!:])/g, " قَالَ النَّبِيُّ")
    .replace(/(?:^|\s)عن\s+أبي\s+هريرة(?=\s|$|[۔.،؛؟!:])/g, " عَنْ أَبِي هُرَيْرَةَ")
    .replace(/(?:^|\s)عن\s+عمر\s+بن\s+الخطاب(?=\s|$|[۔.،؛؟!:])/g, " عَنْ عُمَرَ بْنِ الْخَطَّابِ")
    .replace(/(?:^|\s)عن\s+عبد\s+الله\s+بن\s+عمر(?=\s|$|[۔.،؛؟!:])/g, " عَنْ عَبْدِ اللَّهِ بْنِ عُمَرَ")
    .replace(/(?:^|\s)عن\s+ابن\s+عباس(?=\s|$|[۔.،؛؟!:])/g, " عَنِ ابْنِ عَبَّاسٍ")
    .replace(/(?:^|\s)عن\s+عائشة(?=\s|$|[۔.،؛؟!:])/g, " عَنْ عَائِشَةَ")
    .replace(/(?:^|\s)عن\s+أنس(?=\s|$|[۔.،؛؟!:])/g, " عَنْ أَنَسٍ")
    .replace(/لا[\u064B-\u065F\u0670]*\s+[إا][\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*\s+[إا][\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*ا[\u064B-\u065F\u0670]*\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*/g, "لَا إِلَٰهَ إِلَّا اللَّهُ")
    .replace(/سبحان\s+الله/g, "سُبْحَانَ اللَّهِ")
    .replace(/أعوذ\s+بالله/g, "أَعُوذُ بِاللَّهِ")
    .replace(/بإذن\s+الله/g, "بِإِذْنِ اللَّهِ")
    .replace(/في\s+سبيل\s+الله/g, "فِي سَبِيلِ اللَّهِ")
    .replace(/(^|\s)لله(?=\s|$|[۔.،؛؟!:])/g, "$1لِلَّهِ")
    .replace(/(^|\s)بالله(?=\s|$|[۔.،؛؟!:])/g, "$1بِاللَّهِ")
    .replace(/(^|\s)والله(?=\s|$|[۔.،؛؟!:])/g, "$1وَاللَّهِ")
    .replace(/(^|\s)تالله(?=\s|$|[۔.،؛؟!:])/g, "$1تَاللَّهِ")
    .replace(/(^|\s)اللهم(?=\s|$|[۔.،؛؟!:])/g, "$1اللَّهُمَّ")
    .replace(/(^|\s)الله(?=\s|$|[۔.،؛؟!:])/g, "$1اللَّه")
    .replace(/(?:^|\s)صريح\s+الإيمان(?=\s|$|[۔.،؛؟!:])/g, " صَرِيحُ الْإِيمَانِ")
    .replace(/(?:^|\s)الوسوسة(?=\s|$|[۔.،؛؟!:])/g, " الْوَسْوَسَة");

  if (segmentType === "heading") {
    s = s.replace(/^([٠-٩\d]+)\s*[-–—.]\s*/g, "$1، ");
  }

  // Add subtle prosodic comma pause after prophetic attribution / colon in Hadith, Quran & Dua segments
  if (segmentType === "hadith" || segmentType === "dua" || segmentType === "quran") {
    s = s.replace(/\s*[:：]\s*/g, "، ");
  }

  const normalized = s.replace(/\s+/g, " ").replace(/\s+([،؛.؟!])/g, "$1").trim();
  // Apply contextual Arabic grammatical & syntactic diacritizer so unvocalized or partially vocalized words get accurate contextual harakat
  const diacritized = diacritizeArabicContextually(normalized, segmentType);
  return (diacritized?.diacritizedText || normalized)
    .replace(/\s+/g, " ")
    .replace(/\s+([،؛.؟!])/g, "$1")
    .trim();
}

/**
 * Urdu Linguistic Proofreading for TTS:
 * - Fixes canonical Pakistani Urdu glyphs (ک/ی/ہ + preserves diacritics like کِبر / لُغت / ذکرِ الٰہی),
 *   applies contextual Urdu homograph disambiguation & Nastaliq glued-word repairs,
 *   expands honorifics cleanly in Pakistani Urdu articulation, and adds rhythmic comma phrasing.
 */
export function proofreadUrduLinguisticForTts(text: string): string {
  if (!text) return "";
  let s = canonicalizeShaddaOrderServer(canonicalizeTextForLanguageServer(text, false));

  s = s
    .replace(/^([٠-٩۰-۹\d]+)\s*[۔.]\s*/g, "$1، ")
    .replace(/ا(اللہ|الله)/g, "اللہ")
    .replace(/(^|\s)ا?الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*(?=\s|$|[۔.،؛؟!:])/g, "$1اللہ")
    .replace(/(^|\s)ل[\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*(?=\s|$|[۔.،؛؟!:])/g, "$1لِلہ")
    .replace(/(^|\s)ب[\u064B-\u065F\u0670]*الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*(?=\s|$|[۔.،؛؟!:])/g, "$1بِاللہ")
    .replace(/(^|\s)و[\u064B-\u065F\u0670]*الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*(?=\s|$|[۔.،؛؟!:])/g, "$1واللہ")
    .replace(/لا\s*[اأإآ][\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*\s*[اأإآ][\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*ا\s*الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*/g, "لا الٰہ الا اللہ")
    .replace(/ﷺ/g, " صلی اللہ علیہ وسلم ")
    .replace(/ﷻ/g, " جل جلالہ ")
    .replace(/صل[یى]\s+الل[ہه]\s+عل[یي][ہه]\s+و\s*آل[ہه]\s+و\s*سلم/g, "صلی اللہ علیہ وآلہ وسلم")
    .replace(/صل[یى]\s+الل[ہه]\s+عل[یي][ہه]\s+و\s*سلم/g, "صلی اللہ علیہ وسلم")
    .replace(/عل[یي][ہه]\s+الصل[وٰا]+[ۃةهہ]\s+و\s*السلام/g, "علیہ الصلاۃ والسلام")
    .replace(/عل[یي][ہه]م\s+الصل[وٰا]+[ۃةهہ]\s+و\s*السلام/g, "علیہم الصلاۃ والسلام")
    .replace(/عل[یي][ہه]ما\s+الصل[وٰا]+[ۃةهہ]\s+و\s*السلام/g, "علیہما الصلاۃ والسلام")
    .replace(/رض[یي]\s+الل[ہه]\s+عن[ہه]ما/g, "رضی اللہ عنہما")
    .replace(/رض[یي]\s+الل[ہه]\s+عن[ہه]م/g, "رضی اللہ عنہم")
    .replace(/رض[یي]\s+الل[ہه]\s+عن[ہه]ا/g, "رضی اللہ عنہا")
    .replace(/رض[یي]\s+الل[ہه]\s+عن[ہه]ن/g, "رضی اللہ عنہن")
    .replace(/رض[یي]\s+الل[ہه]\s+عن[ہه](?=\s|$|[۔.،؛؟!:])/g, "رضی اللہ عنہ")
    .replace(/رحم[ہه]م\s+الل[ہه]/g, "رحمہم اللہ")
    .replace(/رحم[ہه]ما\s+الل[ہه]/g, "رحمہما اللہ")
    .replace(/رحم[ہه]ا\s+الل[ہه]/g, "رحمہا اللہ")
    .replace(/رحم[ہه]\s+الل[ہه]/g, "رحمہ اللہ")
    .replace(/عل[یي][ہه]\s+السلام/g, "علیہ السلام")
    .replace(/عل[یي][ہه]ا\s+السلام/g, "علیہا السلام")
    .replace(/عل[یي][ہه]ما\s+السلام/g, "علیہما السلام")
    .replace(/عل[یي][ہه]م\s+السلام/g, "علیہم السلام")
    .replace(/(^|\s)تعالی(?=\s|$|[۔.،؛؟!:])/g, "$1تعالیٰ")
    .replace(/(^|\s)لہذا(?=\s|$|[۔.،؛؟!:])/g, "$1لہٰذا")
    .replace(/(^|\s)مثلا(?=\s|$|[۔.،؛؟!:])/g, "$1مثلاً")
    .replace(/(^|\s)عموما(?=\s|$|[۔.،؛؟!:])/g, "$1عموماً")
    .replace(/(^|\s)خصوصا(?=\s|$|[۔.،؛؟!:])/g, "$1خصوصاً")
    .replace(/(^|\s)فورا(?=\s|$|[۔.،؛؟!:])/g, "$1فوراً")
    .replace(/(^|\s)تقریبا(?=\s|$|[۔.،؛؟!:])/g, "$1تقریباً")
    .replace(/(^|\s)یقینا(?=\s|$|[۔.،؛؟!:])/g, "$1یقیناً")
    .replace(/(^|\s)قطعا(?=\s|$|[۔.،؛؟!:])/g, "$1قطعاً")
    .replace(/(^|\s)اصلا(?=\s|$|[۔.،؛؟!:])/g, "$1اصلاً")
    .replace(/(^|\s)عقلا(?=\s|$|[۔.،؛؟!:])/g, "$1عقلاً")
    .replace(/(^|\s)نقلا(?=\s|$|[۔.،؛؟!:])/g, "$1نقلاً")
    .replace(/(^|\s)شرعا(?=\s|$|[۔.،؛؟!:])/g, "$1شرعاً")
    .replace(/(^|\s)(?:الزکوٰۃ|الزکوۃ|الزكوة|الزكوٰة)(?=\s|$|[۔.،؛؟!:])/g, "$1الزکاۃ")
    .replace(/(^|\s)(?:زکوٰۃ|زکوۃ|زكوة|زكوٰة)(?=\s|$|[۔.،؛؟!:])/g, "$1زکات")
    .replace(/(^|\s)(?:الصلوٰۃ|الصلوۃ|الصلوة|الصلوٰة)(?=\s|$|[۔.،؛؟!:])/g, "$1الصلاۃ")
    .replace(/(^|\s)(?:صلوٰۃ|صلوۃ|صلوة|صلوٰة)(?=\s|$|[۔.،؛؟!:])/g, "$1صلات")
    .replace(/(^|\s)(?:الحیوٰۃ|الحیوۃ|الحيوة|الحيوٰة)(?=\s|$|[۔.،؛؟!:])/g, "$1الحیاۃ")
    .replace(/(^|\s)(?:حیوٰۃ|حیوۃ|حيوة|حيوٰة)(?=\s|$|[۔.،؛؟!:])/g, "$1حیات")
    .replace(/(^|\s)(?:مشکوٰۃ|مشكوة|مشكوٰة)(?=\s|$|[۔.،؛؟!:])/g, "$1مشکات")
    .replace(/(^|\s)(?:توراۃ|تورٰۃ|تورية)(?=\s|$|[۔.،؛؟!:])/g, "$1تورات")
    .replace(/(^|\s)ان\s+شاء\s+اللہ(?=\s|$|[۔.،؛؟!:])/g, "$1ان شاء اللہ")
    .replace(/(^|\s)ما\s+شاء\s+اللہ(?=\s|$|[۔.،؛؟!:])/g, "$1ما شاء اللہ")
    .replace(/(^|\s)پیش\s+اب(?=\s|$|[۔.،؛؟!:])/g, "$1پیشاب")
    .replace(/(^|\s)کے\s*لئے(?=\s|$|[۔.،؛؟!:])/g, "$1کے لیے")
    .replace(/(^|\s)اس\s*لئے(?=\s|$|[۔.،؛؟!:])/g, "$1اس لیے")
    .replace(/\s*[:：]\s*/g, "، ");

  const urRes = processUrduLinguisticsAndPhonetics(s);
  return (urRes?.ttsInputText || s).replace(/\s+/g, " ").replace(/\s+([۔،؛.؟!])/g, "$1").trim();
}

function parsePercentDelta(val?: string): number {
  const m = String(val || "0%").match(/([+-]?\d+)/);
  return m ? Number(m[1]) : 0;
}

function parseHzDelta(val?: string): number {
  const m = String(val || "0Hz").match(/([+-]?\d+)/);
  return m ? Number(m[1]) : 0;
}

export function resolveSegmentProsodyConfig(
  baseCfg: { voice: string; rate?: string; pitch?: string },
  segmentType: string,
  prosody?: TtsProsodyOptions
): {
  voice: string;
  rate: string;
  pitch: string;
  volume: string;
  preset: string;
  ratePercent: number;
  pitchHz: number;
} {
  let rateNum = parsePercentDelta(baseCfg.rate);
  let pitchNum = parseHzDelta(baseCfg.pitch);
  const enabled = prosody?.enabled !== false;
  const preset =
    prosody?.preset === "measured" || prosody?.preset === "narrative"
      ? prosody.preset
      : "scholarly";

  const customHadithRate = Number(prosody?.hadithRateDelta);
  const customPitchHz = Number(prosody?.pitchDeltaHz);
  const hasCustomHadithRate = Number.isFinite(customHadithRate);
  const hasCustomPitch = Number.isFinite(customPitchHz);

  if (enabled) {
    if (segmentType === "hadith") {
      rateNum += hasCustomHadithRate ? Math.max(-10, Math.min(4, customHadithRate)) : -3;
      pitchNum += hasCustomPitch ? Math.max(-4, Math.min(2, customPitchHz)) : -1;
    } else if (segmentType === "quran") {
      rateNum += hasCustomHadithRate ? Math.max(-10, Math.min(4, customHadithRate)) - 3 : -6;
      pitchNum += hasCustomPitch ? Math.max(-4, Math.min(2, customPitchHz)) : -1;
    } else if (segmentType === "dua") {
      rateNum += hasCustomHadithRate ? Math.max(-10, Math.min(4, customHadithRate)) - 2 : -5;
      pitchNum += hasCustomPitch ? Math.max(-4, Math.min(2, customPitchHz)) : -1;
    } else if (segmentType === "arabic_quote") {
      rateNum -= 1;
      if (hasCustomPitch) pitchNum += Math.round(Math.max(-4, Math.min(2, customPitchHz)) / 2);
    } else if (segmentType === "heading") {
      rateNum += 1;
      pitchNum += 1;
    } else if (hasCustomPitch) {
      pitchNum += Math.round(Math.max(-4, Math.min(2, customPitchHz)) / 2);
    }

    if (preset === "measured") {
      rateNum -= 5;
      pitchNum -= 1;
    } else if (preset === "narrative") {
      rateNum += 5;
      pitchNum += 0;
    }
  } else {
    rateNum = 0;
    pitchNum = 0;
  }

  const clampedRate = Math.max(-25, Math.min(15, rateNum));
  const clampedPitch = Math.max(-7, Math.min(4, pitchNum));

  return {
    voice: baseCfg.voice,
    rate: `${clampedRate >= 0 ? "+" : ""}${clampedRate}%`,
    pitch: `${clampedPitch >= 0 ? "+" : ""}${clampedPitch}Hz`,
    volume: "+0%",
    preset: enabled ? preset : "flat",
    ratePercent: clampedRate,
    pitchHz: clampedPitch,
  };
}

/**
 * Primary High-Fidelity Male Neural TTS Engine: Microsoft Edge Neural TTS (`msedge-tts`)
 *
 * - Provides studio-quality 24kHz 96kbps male Pakistani Urdu (`ur-PK-AsadNeural`, `ur-IN-SalmanNeural`)
 *   and Saudi/Egyptian Classical Arabic (`ar-SA-HamedNeural`, `ar-EG-ShakirNeural`) voices without API keys.
 * - Canonicalizes codepoints & diacritics for the target language (`ar-SA` vs `ur-PK`), applies scholarly
 *   segment-aware prosody (`hadith`, `dua`, `arabic_quote`, `heading`, `urdu_body`), and captures
 *   hardware `WordBoundary` metadata events 1-to-1 with client `targetWords`.
 */
interface TargetVisualWordToken {
  wordId?: string;
  wordIndex: number;
  word: string;
  spokenForm?: string;
  spokenWordCount: number;
}

// Parse actual MPEG-1/2/2.5 Layer III frame headers to measure real MP3 duration in ms
function parseMp3DurationMs(buf: Buffer, fallbackBytesPerSec = 12000): number {
  if (!buf || buf.length < 32) return 0;
  const bitrateV1L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
  const bitrateV2L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
  const sampleRates: Record<number, number[]> = {
    3: [44100, 48000, 32000, 0], // MPEG 1
    2: [22050, 24000, 16000, 0], // MPEG 2
    0: [11025, 12000, 8000, 0],  // MPEG 2.5
  };

  let offset = 0;
  // Skip ID3v2 tag if present
  if (buf.length > 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    const tagSize =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    offset = 10 + tagSize;
  }

  let totalMs = 0;
  let frames = 0;
  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff || (buf[offset + 1] & 0xe0) !== 0xe0) {
      offset++;
      continue;
    }
    const verBits = (buf[offset + 1] >> 3) & 0x03;
    const layerBits = (buf[offset + 1] >> 1) & 0x03;
    const bitrateIdx = (buf[offset + 2] >> 4) & 0x0f;
    const srIdx = (buf[offset + 2] >> 2) & 0x03;
    const padding = (buf[offset + 2] >> 1) & 0x01;

    if (verBits === 1 || layerBits !== 1 || bitrateIdx === 0 || bitrateIdx === 15 || srIdx === 3) {
      offset++;
      continue;
    }

    const srTable = sampleRates[verBits];
    const sampleRate = srTable ? srTable[srIdx] : 0;
    const bitrateKbps = verBits === 3 ? bitrateV1L3[bitrateIdx] : bitrateV2L3[bitrateIdx];
    if (!sampleRate || !bitrateKbps) {
      offset++;
      continue;
    }

    const samplesPerFrame = verBits === 3 ? 1152 : 576;
    const frameLen = Math.floor(((samplesPerFrame / 8) * bitrateKbps * 1000) / sampleRate) + padding;
    if (frameLen < 16 || offset + frameLen > buf.length) {
      break;
    }

    totalMs += (samplesPerFrame / sampleRate) * 1000;
    frames++;
    offset += frameLen;
  }

  if (frames >= 3 && totalMs > 100) {
    return Math.round(totalMs);
  }
  return Math.round((buf.length / Math.max(1000, fallbackBytesPerSec)) * 1000);
}

async function synthesizeEdgeNeuralTts(
  cleanText: string,
  resolvedLang: "ar" | "ur" | "en",
  voiceId: string,
  targetWordTokens: TargetVisualWordToken[],
  options: { segmentType?: string; prosody?: TtsProsodyOptions } = {}
): Promise<{
  audioBase64: string;
  mimeType: string;
  durationMs: number;
  wordTimings: Array<{
    wordId?: string;
    word: string;
    wordIndex: number;
    startMs: number;
    endMs: number;
    confidence: string;
  }>;
  neuralVoice: string;
  appliedProsody: { preset: string; rate: string; pitch: string };
}> {
  const edgeVoiceMap: Record<string, { voice: string; rate?: string; pitch?: string }> = {
    pakistani_scholar_charon: { voice: "ur-PK-AsadNeural", rate: "-4%", pitch: "-1Hz" },
    pakistani_narrator_fenrir: { voice: "ur-IN-SalmanNeural", rate: "-2%", pitch: "+0Hz" },
    pakistani_classic_orus: { voice: "ur-PK-AsadNeural", rate: "-8%", pitch: "-3Hz" },
    "urdu-scholar": { voice: "ur-PK-AsadNeural", rate: "-4%", pitch: "-1Hz" },
    "urdu-clear": { voice: "ur-IN-SalmanNeural", rate: "-2%", pitch: "+0Hz" },
    "islamic-calm": { voice: "ur-PK-AsadNeural", rate: "-5%", pitch: "-2Hz" },
    arabic_hadith_charon: { voice: "ar-SA-HamedNeural", rate: "-5%", pitch: "-1Hz" },
    arabic_turath_fenrir: { voice: "ar-EG-ShakirNeural", rate: "-4%", pitch: "-1Hz" },
    arabic_fasih_orus: { voice: "ar-SA-HamedNeural", rate: "-8%", pitch: "-3Hz" },
    "arabic-reciter": { voice: "ar-SA-HamedNeural", rate: "-5%", pitch: "-1Hz" },
    english_scholar_neural: { voice: "en-US-AndrewNeural", rate: "-2%", pitch: "+0Hz" },
    english_narrator_guy: { voice: "en-US-GuyNeural", rate: "-2%", pitch: "+0Hz" },
    english_engine: { voice: "en-US-AndrewNeural", rate: "-2%", pitch: "+0Hz" },
  };

  const isArabicSegment = resolvedLang === "ar";
  const isEnglishSegment = resolvedLang === "en";

  const baseCfg = isEnglishSegment
    ? edgeVoiceMap[voiceId]?.voice?.startsWith("en-")
      ? edgeVoiceMap[voiceId]
      : { voice: "en-US-AndrewNeural", rate: "-2%", pitch: "+0Hz" }
    : isArabicSegment
    ? edgeVoiceMap[voiceId]?.voice?.startsWith("ar-")
      ? edgeVoiceMap[voiceId]
      : { voice: "ar-SA-HamedNeural", rate: "-5%", pitch: "-1Hz" }
    : edgeVoiceMap[voiceId]?.voice?.startsWith("ur-")
    ? edgeVoiceMap[voiceId]
    : { voice: "ur-PK-AsadNeural", rate: "-4%", pitch: "-1Hz" };

  const segmentType =
    options.segmentType ||
    (isEnglishSegment ? "english_body" : isArabicSegment ? "arabic_quote" : "urdu_body");
  const selectedCfg = resolveSegmentProsodyConfig(baseCfg, segmentType, options.prosody);

  // Canonicalize script codepoints & diacritics for the target voice engine
  const scriptCanonicalText = isEnglishSegment
    ? String(cleanText || "").normalize("NFC").trim()
    : canonicalizeShaddaOrderServer(
        canonicalizeTextForLanguageServer(cleanText, isArabicSegment)
      );

  // Escape XML special characters so SSML inside MsEdgeTTS never fails on quotes or symbols
  const ssmlSafeText = scriptCanonicalText
    .replace(/&/g, " ")
    .replace(/</g, " ")
    .replace(/>/g, " ")
    .replace(/"/g, " ")
    .replace(/'/g, " ")
    .replace(/[«»﴿﴾“”]/g, " ")
    .replace(
      /ﷺ/g,
      isEnglishSegment
        ? "peace be upon him"
        : isArabicSegment
        ? "صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ"
        : "صلی اللہ علیہ وسلم"
    )
    .replace(
      /ﷻ/g,
      isEnglishSegment
        ? "exalted is His Majesty"
        : isArabicSegment
        ? "جَلَّ جَلَالُهُ"
        : "جل جلالہ"
    )
    .replace(/\s+/g, " ")
    .trim();

  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 8000,
    synthesisTimeoutMs: 15000,
  });

  try {
    await tts.setMetadata(
      selectedCfg.voice,
      OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
      {
        wordBoundaryEnabled: true,
      }
    );

    const { audioStream, metadataStream } = tts.toStream(ssmlSafeText, {
      rate: selectedCfg.rate,
      pitch: selectedCfg.pitch,
      volume: selectedCfg.volume,
    });

    const audioChunks: Buffer[] = [];
    const rawBoundaries: Array<{ text: string; startMs: number; endMs: number }> = [];

    if (metadataStream) {
      metadataStream.on("data", (d: Buffer) => {
        try {
          const json = JSON.parse(Buffer.from(d).toString("utf-8"));
          const items = Array.isArray(json?.Metadata) ? json.Metadata : [];
          for (const item of items) {
            if (item?.Type === "WordBoundary" && item?.Data) {
              const offsetMs = Math.round(Number(item.Data.Offset || 0) / 10000);
              const durMs = Math.max(40, Math.round(Number(item.Data.Duration || 0) / 10000));
              const wText = String(item.Data?.text?.Text || "").trim();
              rawBoundaries.push({
                text: wText,
                startMs: offsetMs,
                endMs: offsetMs + durMs,
              });
            }
          }
        } catch {
          // Ignore malformed metadata packet
        }
      });
    }

    for await (const chunk of audioStream) {
      audioChunks.push(Buffer.from(chunk));
    }

    const combinedMp3 = Buffer.concat(audioChunks);
    if (combinedMp3.length < 128) {
      throw new Error("Edge Neural TTS returned empty audio stream");
    }

    // Parse actual MPEG frame headers for accurate MP3 duration (fallback to 96kbps = 12,000 B/s)
    const streamDurationMs = parseMp3DurationMs(combinedMp3, 12000);
    const lastBoundaryEndMs =
      rawBoundaries.length > 0 ? rawBoundaries[rawBoundaries.length - 1].endMs + 120 : 0;
    const durationMs = Math.max(500, streamDurationMs || lastBoundaryEndMs);

    // Map hardware WordBoundary timestamps 1-to-1 onto `targetWordTokens` (client sentence.words)
    const wordTimings: Array<{
      wordId?: string;
      word: string;
      wordIndex: number;
      startMs: number;
      endMs: number;
      confidence: string;
    }> = [];

    if (rawBoundaries.length > 0 && targetWordTokens.length > 0) {
      const spokenCounts = targetWordTokens.map((t) =>
        Math.max(
          1,
          Number(t.spokenWordCount) ||
            (t.word.includes("ﷺ") ? 4 : t.word.includes("ﷻ") ? 2 : 1)
        )
      );
      const totalExpectedSpoken = spokenCounts.reduce((a, b) => a + b, 0);

      if (Math.abs(rawBoundaries.length - totalExpectedSpoken) <= 2) {
        let bCursor = 0;
        for (let i = 0; i < targetWordTokens.length; i++) {
          const tok = targetWordTokens[i];
          const spanCount = spokenCounts[i];
          const startBIdx = Math.min(rawBoundaries.length - 1, bCursor);
          const endBIdx = Math.min(
            rawBoundaries.length - 1,
            bCursor + spanCount - 1
          );
          const sMs = rawBoundaries[startBIdx].startMs;
          const nextStartBIdx = Math.min(rawBoundaries.length - 1, endBIdx + 1);
          const eMs =
            i < targetWordTokens.length - 1 && nextStartBIdx > endBIdx
              ? Math.max(
                  rawBoundaries[endBIdx].endMs,
                  rawBoundaries[nextStartBIdx].startMs - 10
                )
              : Math.max(rawBoundaries[endBIdx].endMs, durationMs - 60);

          wordTimings.push({
            wordId: tok.wordId,
            word: tok.word,
            wordIndex: i,
            startMs: sMs,
            endMs: Math.max(sMs + 45, eMs),
            confidence: "neural-word-boundary",
          });
          bCursor += spanCount;
        }
      } else {
        // Character-weighted monotonic interpolation anchored to real neural boundary start/end span
        const firstStart = rawBoundaries[0].startMs;
        const lastEnd = Math.max(
          firstStart + 250,
          rawBoundaries[rawBoundaries.length - 1].endMs,
          durationMs - 60
        );
        const activeSpan = Math.max(200, lastEnd - firstStart);
        const charWeights = targetWordTokens.map((t, idx) =>
          Math.max(1.5, (t.spokenForm || t.word).length * 0.8 + spokenCounts[idx] * 1.4)
        );
        const totalCharWeight = charWeights.reduce((a, b) => a + b, 0) || 1;
        let accWeight = 0;
        for (let i = 0; i < targetWordTokens.length; i++) {
          const tok = targetWordTokens[i];
          const startRatio = accWeight / totalCharWeight;
          accWeight += charWeights[i];
          const endRatio = accWeight / totalCharWeight;

          const interpStart = Math.round(firstStart + startRatio * activeSpan);
          const interpEnd = Math.round(firstStart + endRatio * activeSpan);
          const sMs = i === 0 ? firstStart : Math.max(wordTimings[i - 1].endMs, interpStart);
          const eMs =
            i === targetWordTokens.length - 1
              ? lastEnd
              : Math.max(sMs + 50, interpEnd);

          wordTimings.push({
            wordId: tok.wordId,
            word: tok.word,
            wordIndex: i,
            startMs: sMs,
            endMs: eMs,
            confidence: "neural-word-boundary-aligned",
          });
        }
      }
    } else {
      const weights = targetWordTokens.map((t) =>
        Math.max(1.2, (t.spokenForm || t.word).length * 0.85)
      );
      const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
      let cursor = 60;
      const activeSpan = Math.max(200, durationMs - 120);
      for (let i = 0; i < targetWordTokens.length; i++) {
        const tok = targetWordTokens[i];
        const span = Math.round((weights[i] / totalWeight) * activeSpan);
        wordTimings.push({
          wordId: tok.wordId,
          word: tok.word,
          wordIndex: i,
          startMs: cursor,
          endMs: cursor + span,
          confidence: "phonetic-syllable-aligned",
        });
        cursor += span;
      }
    }

    return {
      audioBase64: combinedMp3.toString("base64"),
      mimeType: "audio/mpeg",
      durationMs,
      wordTimings,
      neuralVoice: selectedCfg.voice,
      appliedProsody: {
        preset: selectedCfg.preset,
        rate: selectedCfg.rate,
        pitch: selectedCfg.pitch,
      },
    };
  } finally {
    try {
      tts.close();
    } catch {}
  }
}

// ─── 3b. POST /api/reader/diacritize — Independent Arabic & Urdu Linguistic Processing API ───
intelligentReaderRouter.post("/diacritize", express.json({ limit: "1mb" }), async (req, res) => {
  if (!checkReaderRateLimit(req, "diacritize", 120, 5 * 60 * 1000)) {
    return res.status(429).json({ ok: false, error: "Too many diacritization requests." });
  }
  try {
    const { text = "", language = "auto", segmentType = "arabic_quote" } = req.body || {};
    const rawText = String(text || "").trim();
    if (!rawText) {
      return res.status(400).json({ ok: false, error: "النص فارغ." });
    }
    if (rawText.length > 25000) {
      return res.status(413).json({ ok: false, error: "النص يتجاوز الحد الأقصى المسموح." });
    }
    const isUrdu =
      language === "ur" ||
      language === "ur-PK" ||
      (language === "auto" && detectIsUrduScriptServer(rawText));

    if (isUrdu) {
      const urRes = processUrduLinguisticsAndPhonetics(rawText);
      return res.json({
        ok: true,
        language: "ur",
        originalText: rawText,
        processedText: urRes.urduPronunciationText,
        ttsReadyText: urRes.ttsInputText,
        layer: urRes.urduPronunciationLayer,
      });
    } else {
      const arRes = processArabicLinguisticsAndVocalization(rawText, segmentType);
      return res.json({
        ok: true,
        language: "ar",
        originalText: rawText,
        diacritizedText: arRes.arabicDiacritizedText,
        ttsReadyText: arRes.ttsInputText,
        layer: arRes.diacritizationLayer,
      });
    }
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || "Diacritization failed" });
  }
});

// ─── 4. POST /api/reader/tts — Multi-Provider Urdu (Pakistan), Arabic & English Male TTS Engine ───
intelligentReaderRouter.post("/tts", express.json({ limit: "2mb" }), async (req, res) => {
  if (!checkReaderRateLimit(req, "tts", 60, 5 * 60 * 1000)) {
    return res.status(429).json({
      ok: false,
      errorCode: "RATE_LIMITED",
      error: "تم تجاوز الحد المسموح من طلبات القراءة الصوتية. يرجى الانتظار قليلاً.",
    });
  }
  try {
    const {
      text,
      language = "auto",
      segmentType = "urdu_body",
      voiceId = "pakistani_scholar_charon",
      provider = "edge-neural",
      words: clientWords = null,
      prosody = {},
    } = req.body || {};
    void provider;

    const rawCleanText = rejoinFragmentedUrduArabicLettersServer(String(text || ""))
      .replace(/\[\d+\]|\(\d+\)|\[[٠-٩۰-۹]+\]|\([٠-٩۰-۹]+\)/g, " ")
      .replace(/[~^|¦§¨©ª¬®°±²³´µ¶·¸¹º¼½¾¿×÷]+/g, " ")
      .replace(/\s+/g, " ")
      .replace(/\s+([۔.،؛؟!:])/g, "$1")
      .trim();

    if (!rawCleanText) {
      return res.status(400).json({
        ok: false,
        errorCode: "INVALID_TEXT",
        error: "النص المطلوب نطقه فارغ أو غير صالح.",
      });
    }
    if (rawCleanText.length > 8000) {
      return res.status(413).json({
        ok: false,
        errorCode: "TEXT_TOO_LONG",
        error: "النص المطلوب نطقه طويل جداً.",
      });
    }

    // HARD SERVER GUARD (NON-BYPASSABLE): Quranic verses MUST NEVER be read by synthetic TTS — exclusively Sheikh Saud Al-Shuraim!
    if (segmentType === "quran" || /[﴿﴾]/.test(String(text || ""))) {
      return res.status(422).json({
        ok: false,
        errorCode: "QURAN_REQUIRES_RECITER",
        error: "الآيات القرآنية الموثقة تُتلى حصرياً بصوت الشيخ سعود الشريم ولا يجوز تشغيلها عبر محرك النطق الآلي.",
      });
    }

    // Automatically detect true script language from the text itself (`en`, `ur`, or `ar`)
    const latinCount = (rawCleanText.match(/[a-zA-Z]/g) || []).length;
    const rtlCount = (rawCleanText.match(/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g) || []).length;
    const isEnglishDetected =
      language === "en" ||
      language === "en-US" ||
      segmentType === "english_body" ||
      (latinCount > 0 && latinCount > rtlCount);
    const isUrduDetected = !isEnglishDetected && detectIsUrduScriptServer(rawCleanText);
    const resolvedLang: "ar" | "ur" | "en" = isEnglishDetected
      ? "en"
      : isUrduDetected
      ? "ur"
      : "ar";
    const isArabicSegment = resolvedLang === "ar";

    const prosodyOpts: TtsProsodyOptions = {
      preset: typeof prosody?.preset === "string" ? prosody.preset : "scholarly",
      enabled: prosody?.enabled !== false,
      arabicTashkeel: prosody?.arabicTashkeel !== false,
      urduProofread: prosody?.urduProofread !== false,
      hadithRateDelta: Number.isFinite(Number(prosody?.hadithRateDelta))
        ? Number(prosody.hadithRateDelta)
        : undefined,
      pitchDeltaHz: Number.isFinite(Number(prosody?.pitchDeltaHz))
        ? Number(prosody.pitchDeltaHz)
        : undefined,
    };

    const cleanText =
      resolvedLang === "en"
        ? rawCleanText.normalize("NFC").trim()
        : isArabicSegment
        ? prosodyOpts.arabicTashkeel
          ? proofreadArabicTashkeelForTts(rawCleanText, segmentType)
          : canonicalizeShaddaOrderServer(canonicalizeTextForLanguageServer(rawCleanText, true))
        : prosodyOpts.urduProofread
        ? proofreadUrduLinguisticForTts(rawCleanText)
        : canonicalizeShaddaOrderServer(canonicalizeTextForLanguageServer(rawCleanText, false));

    const targetWordTokens: TargetVisualWordToken[] =
      Array.isArray(clientWords) && clientWords.length > 0
        ? clientWords
            .map((w, idx) => {
              const wordStr = String(w?.word || w?.text || w || "").trim();
              if (!wordStr) return null;
              const spokenForm = String(w?.spokenForm || wordStr).trim();
              const spokenWordCount = Math.max(
                1,
                Number(w?.spokenWordCount) ||
                  (wordStr.includes("ﷺ") ? 4 : wordStr.includes("ﷻ") ? 2 : spokenForm.split(/\s+/).filter(Boolean).length || 1)
              );
              return {
                wordId: typeof w?.wordId === "string" ? w.wordId : undefined,
                wordIndex: typeof w?.wordIndex === "number" ? w.wordIndex : idx,
                word: wordStr,
                spokenForm,
                spokenWordCount,
              };
            })
            .filter(Boolean) as TargetVisualWordToken[]
        : cleanText
            .split(/\s+/)
            .filter(Boolean)
            .map((wStr, idx) => ({
              wordIndex: idx,
              word: wStr,
              spokenForm: wStr,
              spokenWordCount: wStr.includes("ﷺ") ? 4 : wStr.includes("ﷻ") ? 2 : 1,
            }));

    const resolvedVoiceId =
      resolvedLang === "en"
        ? voiceId.startsWith("english_")
          ? voiceId
          : "english_scholar_neural"
        : isArabicSegment
        ? voiceId.startsWith("arabic_")
          ? voiceId
          : "arabic_hadith_charon"
        : !voiceId.startsWith("arabic_") && !voiceId.startsWith("english_")
        ? voiceId
        : "pakistani_scholar_charon";

    const fallbackProsodyCfg = resolveSegmentProsodyConfig(
      {
        voice: resolvedVoiceId,
        rate: resolvedLang === "en" ? "-2%" : isArabicSegment ? "-5%" : "-4%",
        pitch: resolvedLang === "en" ? "+0Hz" : "-1Hz",
      },
      segmentType,
      prosodyOpts
    );

    const localeTag =
      resolvedLang === "en" ? "en-US" : isArabicSegment ? "ar-SA" : "ur-PK";

    // 1. Primary Provider: Microsoft Edge Neural Male TTS (ur-PK-AsadNeural / ar-SA-HamedNeural / en-US-AndrewNeural) with Hardware WordBoundaries
    try {
      const edgeAudio = await synthesizeEdgeNeuralTts(
        cleanText,
        resolvedLang,
        resolvedVoiceId,
        targetWordTokens,
        { segmentType, prosody: prosodyOpts }
      );
      return res.json({
        ok: true,
        provider: "edge-neural-tts",
        voiceId: resolvedVoiceId,
        neuralVoice: edgeAudio.neuralVoice,
        language: localeTag,
        mimeType: edgeAudio.mimeType,
        audioBase64: edgeAudio.audioBase64,
        durationMs: edgeAudio.durationMs,
        wordTimings: edgeAudio.wordTimings,
        appliedProsody: edgeAudio.appliedProsody,
      });
    } catch (edgeErr: any) {
      console.warn("[DAR AL TAWHID Edge Neural TTS Fallback]:", edgeErr?.message || edgeErr);
    }

    // 2. Secondary 100% Free Neural Fallback: Free Public TTS Endpoint
    try {
      const tl = resolvedLang === "en" ? "en" : isArabicSegment ? "ar" : "ur";
      const chunks: string[] = [];
      const wordsArr = cleanText.split(/\s+/).filter(Boolean);
      let current = "";
      for (const w of wordsArr) {
        if ((current + " " + w).trim().length > 180) {
          if (current) chunks.push(current.trim());
          current = w;
        } else {
          current = (current + " " + w).trim();
        }
      }
      if (current) chunks.push(current.trim());

      const mp3Buffers: Buffer[] = [];
      for (const chunkText of chunks) {
        const gUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${tl}&client=tw-ob&q=${encodeURIComponent(chunkText)}`;
        const gRes = await fetch(gUrl, {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          },
          signal: AbortSignal.timeout(8000),
        });
        if (gRes.ok) {
          const ab = await gRes.arrayBuffer();
          if (ab.byteLength > 100) {
            mp3Buffers.push(Buffer.from(ab));
          }
        }
      }

      if (mp3Buffers.length > 0) {
        const combined = Buffer.concat(mp3Buffers);
        const estDurationMs = Math.max(600, parseMp3DurationMs(combined, 4000));
        const weights = targetWordTokens.map((t) =>
          Math.max(1.2, (t.spokenForm || t.word).length * 0.85)
        );
        const totalW = weights.reduce((a, b) => a + b, 0) || 1;
        let cursor = 50;
        const activeSpan = Math.max(200, estDurationMs - 100);
        const wordTimings = targetWordTokens.map((t, i) => {
          const span = Math.round((weights[i] / totalW) * activeSpan);
          const item = {
            wordId: t.wordId,
            word: t.word,
            wordIndex: i,
            startMs: cursor,
            endMs: cursor + span,
            confidence: "phonetic-syllable-aligned",
          };
          cursor += span;
          return item;
        });

        return res.json({
          ok: true,
          provider: "free-neural-tts",
          voiceId: resolvedVoiceId,
          language: localeTag,
          mimeType: "audio/mpeg",
          audioBase64: combined.toString("base64"),
          durationMs: estDurationMs,
          wordTimings,
          appliedProsody: {
            preset: fallbackProsodyCfg.preset,
            rate: fallbackProsodyCfg.rate,
            pitch: fallbackProsodyCfg.pitch,
          },
        });
      }
    } catch (freeFallbackErr: any) {
      console.warn("[DAR AL TAWHID Free TTS Fallback]:", freeFallbackErr?.message || freeFallbackErr);
    }

    return res.status(503).json({
      ok: false,
      errorCode: "TTS_FAILED",
      error: "تعذر الاتصال بمحرك النطق العصبي. يرجى التحقق من اتصال الشبكة وإعادة المحاولة.",
    });
  } catch (err: any) {
    console.error("[DAR AL TAWHID TTS Error]:", err?.message || err);
    return res.status(500).json({
      ok: false,
      errorCode: "TTS_FAILED",
      error: err?.message || "TTS generation failed",
    });
  }
});
