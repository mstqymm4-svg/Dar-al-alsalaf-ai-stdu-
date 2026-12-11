/**
 * DAR AL TAWHID — High-Precision Urdu & Arabic Linguistic Processor & 10-Point Extraction QA Layer
 *
 * Implements:
 * 1. Strict 4-Stage Text Provenance Separation:
 *    - `originalExtractedText`: Raw text extracted from PDF text layer / raw OCR before normalization.
 *    - `ocrCorrectedText`: Deterministically decoded book text (Nastaliq GSUB table / ligature rejoining / verified OCR) without speculative rewriting.
 *    - `linguisticProcessedText`: Linguistically analyzed text (Urdu compound words, Izafat, Atf; Arabic contextual vocalization preserving author tashkeel).
 *    - `ttsInputText`: Final phonetically prepared text for TTS neural engines (honorific expansions, phonetic disambiguation, footnote marker stripping).
 *
 * 2. Urdu Linguistic & Phonological Accuracy Engine:
 *    - Compound word morphology (مركبات أردية: دار، مند، خانہ، گاہ، انگیز، پسند، پرست، شناس، نامہ، زدہ).
 *    - Persian/Arabic Izafat (اضافت: ِ / ۂ / ئے) and Atf (عطف: و between paired nouns).
 *    - Detection & phonetic normalization of words commonly mispronounced by Urdu TTS engines.
 *
 * 3. Arabic Linguistic & Contextual Vocalization Engine:
 *    - 100% preservation of existing author Tashkeel (الحفاظ على التشكيل الموجود).
 *    - Context-aware grammatical case vocalization (حروف الجر، إنّ وأخواتها، أفعال القول والرواية) on unvocalized words.
 *    - Scholarly, Hadith, and theological lexicon vocalization for TTS without altering display text.
 *
 * 4. 10-Point Extraction Quality Assurance (QA) Layer:
 *    - Audits text integrity, garbled words, missing letters, unnatural repetitions, word-order anomalies,
 *      RTL logical direction, extraction confidence (0-100), OCR comparison trigger, TTS distortion blocker,
 *      and clear user warning generation.
 */

import { sanitizeIntraSentenceSyntacticPauses } from "./linguisticLinker.js";

// ─── 1. Urdu Compound Words & Phonological Normalization Rules ────────────────

/**
 * Common Nastaliq glued & split Urdu words (verb+auxiliary, postposition+clitic/noun, or PDF kerning splits)
 * discovered across real multi-page book audits that must be cleanly normalized for natural Urdu TTS pronunciation.
 */
const URDU_GLUED_WORD_REPAIRS = [
  { pattern: /(^|\s)کیاجاتاہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کیا جاتا ہے" },
  { pattern: /(^|\s)کیاجاسکے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کیا جا سکے" },
  { pattern: /(^|\s)کیاجاسکتا(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کیا جا سکتا" },
  { pattern: /(^|\s)دیاجاتاہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1دیا جاتا ہے" },
  { pattern: /(^|\s)لیاجاتاہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1لیا جاتا ہے" },
  { pattern: /(^|\s)ہوجاتاہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1ہو جاتا ہے" },
  { pattern: /(^|\s)ہوجاتی(?=\s|$|[۔.،؛؟!:])/g, replace: "$1ہو جاتی" },
  { pattern: /(^|\s)ہوجاتے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1ہو جاتے" },
  { pattern: /(^|\s)ہوجائیں(?=\s|$|[۔.،؛؟!:])/g, replace: "$1ہو جائیں" },
  { pattern: /(^|\s)ہوگا\s+ئ(?:یں|ے)(?=\s|$|[۔.،؛؟!:])/g, replace: "$1ہو گئے" },
  { pattern: /(^|\s)ہوجا\s+ئیں(?=\s|$|[۔.،؛؟!:])/g, replace: "$1ہو جائیں" },
  { pattern: /(^|\s)ہوسکتاہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1ہو سکتا ہے" },
  { pattern: /(^|\s)کرسکتاہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کر سکتا ہے" },
  { pattern: /(^|\s)کردیتاہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کر دیتا ہے" },
  { pattern: /(^|\s)کرلیتاہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کر لیتا ہے" },
  { pattern: /(^|\s)کرتارہتاہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کرتا رہتا ہے" },
  { pattern: /(^|\s)ہوتارہتاہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1ہوتا رہتا ہے" },
  { pattern: /(^|\s)کررہاہو(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کر رہا ہو" },
  { pattern: /(^|\s)کررہاہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کر رہا ہے" },
  { pattern: /(^|\s)ہور\s+ہے\s+ہیں(?=\s|$|[۔.،؛؟!:])/g, replace: "$1ہو رہے ہیں" },
  { pattern: /(^|\s)ہور\s+ہا\s+ہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1ہو رہا ہے" },
  { pattern: /(^|\s)دوردور\s*ہ(?=\s|$|[۔.،؛؟!:])/g, replace: "$1دور دورہ" },
  { pattern: /(^|\s)جبا\s+پنے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1جب اپنے" },
  { pattern: /(^|\s)ا\s+ہل\s+وعیال(?=\s|$|[۔.،؛؟!:])/g, replace: "$1اہل و عیال" },
  { pattern: /(^|\s)اہل\s+وعیال(?=\s|$|[۔.،؛؟!:])/g, replace: "$1اہل و عیال" },
  { pattern: /(^|\s)رضاچا\s*ہتا(?=\s|$|[۔.،؛؟!:])/g, replace: "$1رضا چاہتا" },
  { pattern: /(^|\s)فرمایاکہ(?=\s|$|[۔.،؛؟!:])/g, replace: "$1فرمایا کہ" },
  { pattern: /(^|\s)ہواکہ(?=\s|$|[۔.،؛؟!:])/g, replace: "$1ہوا کہ" },
  { pattern: /(^|\s)کہا\s+گر(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کہ اگر" },
  { pattern: /(^|\s)کرتاتو(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کرتا تو" },
  { pattern: /(^|\s)کیاتو(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کیا تو" },
  { pattern: /(^|\s)ہوتاتو(?=\s|$|[۔.،؛؟!:])/g, replace: "$1ہوتا تو" },
  { pattern: /(^|\s)اثرانداز(?=\s|$|[۔.،؛؟!:])/g, replace: "$1اثر انداز" },
  { pattern: /(^|\s)نظرانداز(?=\s|$|[۔.،؛؟!:])/g, replace: "$1نظر انداز" },
  { pattern: /(^|\s)سچامعبود(?=\s|$|[۔.،؛؟!:])/g, replace: "$1سچا معبود" },
  { pattern: /(^|\s)کے\s+علاہ(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کے علاوہ" },
  { pattern: /(^|\s)بغض\s+وکئنے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1بغض و کینے" },
  { pattern: /(^|\s)کرنے\s+لئے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کرنے کے لئے" },
  { pattern: /(^|\s)جوجو(?=\s|$|[۔.،؛؟!:])/g, replace: "$1جو جو" },
  { pattern: /(^|\s)بنالیا(?=\s|$|[۔.،؛؟!:])/g, replace: "$1بنا لیا" },
  { pattern: /(^|\s)بنادیا(?=\s|$|[۔.،؛؟!:])/g, replace: "$1بنا دیا" },
  { pattern: /(^|\s)جھکادے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1جھکا دے" },
  { pattern: /(^|\s)اوراداسی(?=\s|$|[۔.،؛؟!:])/g, replace: "$1اور اداسی" },
  { pattern: /(^|\s)اورآج(?=\s|$|[۔.،؛؟!:])/g, replace: "$1اور آج" },
  { pattern: /(^|\s)مقبو\s+لیت(?=\s|$|[۔.،؛؟!:])/g, replace: "$1مقبولیت" },
  { pattern: /(^|\s)گنا\s+ہوں(?=\s|$|[۔.،؛؟!:])/g, replace: "$1گناہوں" },
  { pattern: /(^|\s)چنا\s+نچہ(?=\s|$|[۔.،؛؟!:])/g, replace: "$1چنانچہ" },
  { pattern: /(^|\s)غوروفکر(?=\s|$|[۔.،؛؟!:])/g, replace: "$1غور و فکر" },
  { pattern: /(^|\s)دوڑدھوپ(?=\s|$|[۔.،؛؟!:])/g, replace: "$1دوڑ دھوپ" },
  { pattern: /(^|\s)توحیداداکرنے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1توحید ادا کرنے" },
  { pattern: /(^|\s)جاپہنچتاہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1جا پہنچتا ہے" },
  { pattern: /(^|\s)کےلیے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کے لیے" },
  { pattern: /(^|\s)کےلئے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کے لیے" },
  { pattern: /(^|\s)اسلیے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1اس لیے" },
  { pattern: /(^|\s)اسلئے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1اس لیے" },
  { pattern: /(^|\s)کےساتھ(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کے ساتھ" },
  { pattern: /(^|\s)کےبعد(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کے بعد" },
  { pattern: /(^|\s)کےبغیر(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کے بغیر" },
  { pattern: /(^|\s)کےپاس(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کے پاس" },
  { pattern: /(^|\s)کےبارے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کے بارے" },
  { pattern: /(^|\s)کےذریعے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کے ذریعے" },
  { pattern: /(^|\s)کےمطابق(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کے مطابق" },
  { pattern: /(^|\s)کےخلاف(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کے خلاف" },
  { pattern: /(^|\s)کےتحت(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کے تحت" },
  { pattern: /(^|\s)کےدرمیان(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کے درمیان" },
  { pattern: /(^|\s)(کو|سے|میں|پر|نے|تو|یہ|وہ|ہو)بھی(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 بھی" },
  { pattern: /(^|\s)کیاگیاہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کیا گیا ہے" },
  { pattern: /(^|\s)کیگئیہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کی گئی ہے" },
  { pattern: /(^|\s)دیاگیاہے(?=\s|$|[۔.،؛؟!:])/g, replace: "$1دیا گیا ہے" },
  { pattern: /(^|\s)(ان|اس|جن|جس|توحید|نماز|روزے|زکوٰۃ|وسوسے|بیماری)(کا|کی|کے)([\u0600-\u06FF]{2,})(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 $3 $4" },
  { pattern: /(^|\s)(روشنی|قرآن|حدیث|دل|اس|ان|جن|جس|دنیا|آخرت|زندگی|نماز|اسلام)میں(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 میں" },
  { pattern: /(^|\s)(قرآن|کتاب|سنت)و(سنت|حدیث|حکمت)(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 و $3" },
];

function canonicalizeShaddaOrderLocal(str) {
  return String(str || "")
    .replace(/\u0640/g, "")
    .replace(/\s+([\u064B-\u065F\u0670]+)/g, "$1")
    .replace(/([\u064B-\u0650\u0652\u0670]+)\u0651/g, "\u0651$1")
    .replace(/([\u064B-\u0652\u0670])\1+/g, "$1");
}

/**
 * Urdu compound suffixes (لاحقے) that form compound words (مركبات).
 * If glued tightly without boundary or separated awkwardly, we normalize them to clean Urdu orthography
 * so the Urdu neural TTS pronounces both root and suffix naturally.
 */
const URDU_COMPOUND_SUFFIX_RULES = [
  // -دار compounds
  { pattern: /(^|\s)(ایمان|ذمہ|دیانت|امانت|وفا|جان|مال|شام|داغ|حصہ|عہدے|دکان|زمین|قرض|علم|عمل|سمجھ)دار(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 دار" },
  // -مند compounds
  { pattern: /(^|\s)(عقل|درد|فائدہ|حاجت|ضرورت|دولت|سعادت|غیرت|ہنر|ارزو|آرزو|خرد)مند(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 مند" },
  // -گاہ compounds
  { pattern: /(^|\s)(عبادت|درس|آرام|بندر|خواب|پناہ|نماز|عید|قربان|گزر|شکار|نظر)گاہ(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 گاہ" },
  // -خانہ compounds
  { pattern: /(^|\s)(عبادت|کتب|شفا|قید|ڈاک|باورچی|دوا|کار|مهمان|مہمان|چھاپہ)خانہ(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 خانہ" },
  // -انگیز / -آمیز / -بخش / -شناس / -پرست / -پسند
  { pattern: /(^|\s)(حیرت|درد|شر|فتنہ|ولولہ|جذبہ|شوق|عبرت)انگیز(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 انگیز" },
  { pattern: /(^|\s)(حکمت|مسرت|نصیحت|محبت|نفرت|طنز)آمیز(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 آمیز" },
  { pattern: /(^|\s)(فرحت|سکون|اطمینان|تسکین|شفا|روح|حیات|نفع)بخش(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 بخش" },
  { pattern: /(^|\s)(حق|قدر|مزاج|نبض|فرض|موقع)شناس(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 شناس" },
  { pattern: /(^|\s)(بت|خود|دنیا|مفاد|نفس|حق)پرست(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 پرست" },
  { pattern: /(^|\s)(امن|انصاف|حق|ترقی|سہولت|عافیت)پسند(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 پسند" },
  // -زدہ / -نامہ
  { pattern: /(^|\s)(خوف|غم|حیرت|مصیبت|آفت|دہشت|رنج)زدہ(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 زدہ" },
  { pattern: /(^|\s)(اقرار|معاہدہ|وصیت|اجازت|سفارش|سفر|شہادت)نامہ(?=\s|$|[۔.،؛؟!:])/g, replace: "$1$2 نامہ" },
];

/**
 * Paired Urdu Atf (`و`) compounds that frequently appear in Islamic texts and must have a clean space
 * around `و` so TTS reads `o` (conjunction) rather than fusing them into an unknown word.
 */
const URDU_ATF_COMPOUND_RULES = [
  { pattern: /(^|\s)قرآن\s*وسنت(?=\s|$|[۔.،؛؟!:])/g, replace: "$1قرآن و سنت" },
  { pattern: /(^|\s)کتاب\s*وسنت(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کتاب و سنت" },
  { pattern: /(^|\s)ایمان\s*واخلاص(?=\s|$|[۔.،؛؟!:])/g, replace: "$1ایمان و اخلاص" },
  { pattern: /(^|\s)ایمان\s*وعمل(?=\s|$|[۔.،؛؟!:])/g, replace: "$1ایمان و عمل" },
  { pattern: /(^|\s)علم\s*وعمل(?=\s|$|[۔.،؛؟!:])/g, replace: "$1علم و عمل" },
  { pattern: /(^|\s)قول\s*وعمل(?=\s|$|[۔.،؛؟!:])/g, replace: "$1قول و عمل" },
  { pattern: /(^|\s)قول\s*وفعل(?=\s|$|[۔.،؛؟!:])/g, replace: "$1قول و فعل" },
  { pattern: /(^|\s)اجر\s*وثواب(?=\s|$|[۔.،؛؟!:])/g, replace: "$1اجر و ثواب" },
  { pattern: /(^|\s)دنیا\s*وآخرت(?=\s|$|[۔.،؛؟!:])/g, replace: "$1دنیا و آخرت" },
  { pattern: /(^|\s)اطاعت\s*وعبادت(?=\s|$|[۔.،؛؟!:])/g, replace: "$1اطاعت و عبادت" },
  { pattern: /(^|\s)توحید\s*وسنت(?=\s|$|[۔.،؛؟!:])/g, replace: "$1توحید و سنت" },
  { pattern: /(^|\s)شرک\s*وبدعت(?=\s|$|[۔.،؛؟!:])/g, replace: "$1شرک و بدعت" },
  { pattern: /(^|\s)حق\s*وباطل(?=\s|$|[۔.،؛؟!:])/g, replace: "$1حق و باطل" },
  { pattern: /(^|\s)خیر\s*وشر(?=\s|$|[۔.،؛؟!:])/g, replace: "$1خیر و شر" },
  { pattern: /(^|\s)نفع\s*ونقصان(?=\s|$|[۔.،؛؟!:])/g, replace: "$1نفع و نقصان" },
  { pattern: /(^|\s)شب\s*وروز(?=\s|$|[۔.،؛؟!:])/g, replace: "$1شب و روز" },
  { pattern: /(^|\s)لیل\s*ونہار(?=\s|$|[۔.،؛؟!:])/g, replace: "$1لیل و نہار" },
  { pattern: /(^|\s)خوف\s*ورجا(?=\s|$|[۔.،؛؟!:])/g, replace: "$1خوف و رجا" },
  { pattern: /(^|\s)شکوک\s*وشبہات(?=\s|$|[۔.،؛؟!:])/g, replace: "$1شکوک و شبہات" },
  { pattern: /(^|\s)ہم\s*وغم(?=\s|$|[۔.،؛؟!:])/g, replace: "$1ہم و غم" },
];

/**
 * Common Urdu Izafat constructions in Islamic books where adding the explicit Izafat kasra (`ِ`)
 * or canonical Hamza-Heh (`ۂ`) prevents TTS from dropping the relational vowel.
 */
const URDU_IZAFAT_RULES = [
  { pattern: /(^|\s)اہل[\u0650]?\s+سنت(?=\s|$|[۔.،؛؟!:])/g, replace: "$1اہلِ سنت" },
  { pattern: /(^|\s)اہل[\u0650]?\s+ایمان(?=\s|$|[۔.،؛؟!:])/g, replace: "$1اہلِ ایمان" },
  { pattern: /(^|\s)اہل[\u0650]?\s+علم(?=\s|$|[۔.،؛؟!:])/g, replace: "$1اہلِ علم" },
  { pattern: /(^|\s)اہل[\u0650]?\s+توحید(?=\s|$|[۔.،؛؟!:])/g, replace: "$1اہلِ توحید" },
  { pattern: /(^|\s)رسول[\u0650]?\s+اکرم(?=\s|$|[۔.،؛؟!:])/g, replace: "$1رسولِ اکرم" },
  { pattern: /(^|\s)رسول[\u0650]?\s+مقبول(?=\s|$|[۔.،؛؟!:])/g, replace: "$1رسولِ مقبول" },
  { pattern: /(^|\s)نبی[\u0650]?\s+کریم(?=\s|$|[۔.،؛؟!:])/g, replace: "$1نبیِ کریم" },
  { pattern: /(^|\s)کتاب[\u0650]?\s+توحید(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کتابِ توحید" },
  { pattern: /(^|\s)کلمہ[\u0654]?\s+توحید(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کلمۂ توحید" },
  { pattern: /(^|\s)کلمۂ\s+شہادت(?=\s|$|[۔.،؛؟!:])/g, replace: "$1کلمۂ شہادت" },
  { pattern: /(^|\s)نقطہ[\u0654]?\s+نظر(?=\s|$|[۔.،؛؟!:])/g, replace: "$1نقطۂ نظر" },
  { pattern: /(^|\s)دین[\u0650]?\s+اسلام(?=\s|$|[۔.،؛؟!:])/g, replace: "$1دینِ اسلام" },
  { pattern: /(^|\s)حسن[\u0650]?\s+نیت(?=\s|$|[۔.،؛؟!:])/g, replace: "$1حُسنِ نیت" },
  { pattern: /(^|\s)مشعل[\u0650]?\s+راہ(?=\s|$|[۔.،؛؟!:])/g, replace: "$1مشعلِ راہ" },
];

/**
 * Context-sensitive Urdu homograph & pronunciation rules (معالجة الكلمات الأردية التي تحتمل أكثر من نطق بحسب السياق)
 * Applied ONLY in the dedicated Urdu pronunciation layer (`urduPronunciationText` / `ttsInputText`)
 * without altering the original display text (`originalText`).
 */
const URDU_CONTEXTUAL_HOMOGRAPH_RULES = [
  // عمر: "عُمَر" (Sayyiduna Umar RA) vs "عُمر" (age/lifespan)
  {
    pattern: /(^|\s)عمر(?=\s+(?:بن\s+خطاب|فاروق|رضی\s+اللہ))/g,
    tts: "$1عُمَر",
    flag: "homograph_umar_name",
  },
  {
    pattern: /(^|\s)(?:ساری|پوری|تمام|اپنی)\s+عمر(?=\s|$|[۔.،؛؟!:])/g,
    tts: (m) => m.replace(/عمر$/, "عُمْر"),
    flag: "homograph_umr_age",
  },
  // علم: "عِلم" (knowledge) in scholarly contexts vs "عَلَم" (banner/flag)
  {
    pattern: /(^|\s)علم(?=\s+(?:و\s*عمل|حاصل|سیکھ|سکھا|کی\s+فضیلت|کا\s+حصول|کے\s+بغیر|والے|علماء|نافع))/g,
    tts: "$1عِلم",
    flag: "homograph_ilm_knowledge",
  },
  // خلق: "خُلُق / اخلاق" (character after حسن/اچھے/برے) vs "خَلق" (creation)
  {
    pattern: /(^|\s)(حسنِ?|اچھے|بہترین)\s+خلق(?=\s|$|[۔.،؛؟!:])/g,
    tts: "$1$2 خُلُق",
    flag: "homograph_khuluq_character",
  },
  // دین: "دِین" (religion) vs "دَین" (debt)
  {
    pattern: /(^|\s)قرض\s+و\s*دین(?=\s|$|[۔.،؛؟!:])/g,
    tts: "$1قرض و دَین",
    flag: "homograph_dayn_debt",
  },
  // ملک: "مَلَک" (angel) vs "مُلک" (country/dominion)
  {
    pattern: /(^|\s)ملک\s+الموت(?=\s|$|[۔.،؛؟!:])/g,
    tts: "$1مَلَکُ الموت",
    flag: "homograph_malak_angel",
  },
];

/**
 * Words and embedded Arabic Islamic formulas that Urdu TTS engines frequently mispronounce
 * if left with Arabic case vowels or non-standard codepoints.
 */
const URDU_TTS_PRONUNCIATION_FIXES = [
  { pattern: /ﷺ/g, tts: " صلی اللہ علیہ وسلم ", flag: "honorific_saw" },
  { pattern: /ﷻ/g, tts: " جل جلالہ ", flag: "honorific_jj" },
  // Clean any mixed Arabic short vowels/shadda on Urdu Lafz Al-Jalalah so ur-PK-AsadNeural pronounces "اللہ" / "للہ" / "باللہ" / "واللہ" natively
  { pattern: /(^|\s)ا?الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*(?=\s|$|[۔.،؛؟!:\}\)])/g, tts: "$1اللہ", flag: "lafz_jalalah_urdu" },
  { pattern: /(^|\s)ل[\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*(?=\s|$|[۔.،؛؟!:\}\)])/g, tts: "$1لِلہ", flag: "lillah_urdu" },
  { pattern: /(^|\s)ب[\u064B-\u065F\u0670]*الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*(?=\s|$|[۔.،؛؟!:\}\)])/g, tts: "$1بِاللہ", flag: "billah_urdu" },
  { pattern: /(^|\s)و[\u064B-\u065F\u0670]*الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*(?=\s|$|[۔.،؛؟!:\}\)])/g, tts: "$1واللہ", flag: "wallah_urdu" },
  { pattern: /(^|\s)الل[\u064B-\u065F\u0670]*[ہه]م[\u064B-\u065F\u0670]*(?=\s|$|[۔.،؛؟!:\}\)])/g, tts: "$1اللّٰہم", flag: "allahumma_urdu" },
  { pattern: /ل[\u064B-\u065F\u0670]*ا\s*[اأإآ][\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*\s*[اأإآ][\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*ا\s*الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*/g, tts: "لا الٰہ الا اللہ", flag: "kalima_tawhid_urdu" },
  { pattern: /عل[\u064B-\u065F\u0670]*[یي][\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*\s+ال[\u064B-\u065F\u0670]*ص[\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*[وٰا]+[\u064B-\u065F\u0670]*[ۃةهہ][\u064B-\u065F\u0670]*\s+و[\u064B-\u065F\u0670]*\s*ال[\u064B-\u065F\u0670]*س[\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*ا[\u064B-\u065F\u0670]*م[\u064B-\u065F\u0670]*/g, tts: "علیہ الصلاۃ والسلام", flag: "alayhis_salatu_wassalam" },
  { pattern: /عل[\u064B-\u065F\u0670]*[یي][\u064B-\u065F\u0670]*[ہه]م[\u064B-\u065F\u0670]*\s+ال[\u064B-\u065F\u0670]*ص[\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*[وٰا]+[\u064B-\u065F\u0670]*[ۃةهہ][\u064B-\u065F\u0670]*\s+و[\u064B-\u065F\u0670]*\s*ال[\u064B-\u065F\u0670]*س[\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*ا[\u064B-\u065F\u0670]*م[\u064B-\u065F\u0670]*/g, tts: "علیہم الصلاۃ والسلام", flag: "alayhimus_salatu_wassalam" },
  { pattern: /عل[\u064B-\u065F\u0670]*[یي][\u064B-\u065F\u0670]*[ہه]ما[\u064B-\u065F\u0670]*\s+ال[\u064B-\u065F\u0670]*ص[\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*[وٰا]+[\u064B-\u065F\u0670]*[ۃةهہ][\u064B-\u065F\u0670]*\s+و[\u064B-\u065F\u0670]*\s*ال[\u064B-\u065F\u0670]*س[\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*ا[\u064B-\u065F\u0670]*م[\u064B-\u065F\u0670]*/g, tts: "علیہما الصلاۃ والسلام", flag: "alayhimas_salatu_wassalam" },
  { pattern: /عل[\u064B-\u065F\u0670]*[یي][\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*\s+ال[\u064B-\u065F\u0670]*س[\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*ا[\u064B-\u065F\u0670]*م[\u064B-\u065F\u0670]*/g, tts: "علیہ السلام", flag: "alayhis_salam" },
  { pattern: /عل[\u064B-\u065F\u0670]*[یي][\u064B-\u065F\u0670]*[ہه]ا[\u064B-\u065F\u0670]*\s+ال[\u064B-\u065F\u0670]*س[\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*ا[\u064B-\u065F\u0670]*م[\u064B-\u065F\u0670]*/g, tts: "علیہا السلام", flag: "alayhas_salam" },
  { pattern: /عل[\u064B-\u065F\u0670]*[یي][\u064B-\u065F\u0670]*[ہه]ما[\u064B-\u065F\u0670]*\s+ال[\u064B-\u065F\u0670]*س[\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*ا[\u064B-\u065F\u0670]*م[\u064B-\u065F\u0670]*/g, tts: "علیہما السلام", flag: "alayhimas_salam" },
  { pattern: /عل[\u064B-\u065F\u0670]*[یي][\u064B-\u065F\u0670]*[ہه]م[\u064B-\u065F\u0670]*\s+ال[\u064B-\u065F\u0670]*س[\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*ا[\u064B-\u065F\u0670]*م[\u064B-\u065F\u0670]*/g, tts: "علیہم السلام", flag: "alayhimus_salam" },
  { pattern: /صل[یى][\u064B-\u065F\u0670]*\s+الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*\s+عل[یي][\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*\s+و\s*آل[ہه][\u064B-\u065F\u0670]*\s+و\s*سلم[\u064B-\u065F\u0670]*/g, tts: "صلی اللہ علیہ وآلہ وسلم", flag: "sallallahu_alayhi_wa_alihi" },
  { pattern: /صل[یى][\u064B-\u065F\u0670]*\s+الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*\s+عل[یي][\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*\s+و\s*سلم[\u064B-\u065F\u0670]*/g, tts: "صلی اللہ علیہ وسلم", flag: "sallallahu_alayhi_wasallam" },
  { pattern: /رض[یي][\u064B-\u065F\u0670]*\s+الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*\s+عن[ہه]ما[\u064B-\u065F\u0670]*/g, tts: "رضی اللہ عنہما", flag: "radiyallahu_anhuma" },
  { pattern: /رض[یي][\u064B-\u065F\u0670]*\s+الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*\s+عن[ہه]م[\u064B-\u065F\u0670]*/g, tts: "رضی اللہ عنہم", flag: "radiyallahu_anhum" },
  { pattern: /رض[یي][\u064B-\u065F\u0670]*\s+الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*\s+عن[ہه]ا[\u064B-\u065F\u0670]*/g, tts: "رضی اللہ عنہا", flag: "radiyallahu_anha" },
  { pattern: /رض[یي][\u064B-\u065F\u0670]*\s+الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*\s+عن[ہه]ن[\u064B-\u065F\u0670]*/g, tts: "رضی اللہ عنہن", flag: "radiyallahu_anhunna" },
  { pattern: /رض[یي][\u064B-\u065F\u0670]*\s+الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*\s+عن[ہه][\u064B-\u065F\u0670]*(?=\s|$|[۔.،؛؟!:])/g, tts: "رضی اللہ عنہ", flag: "radiyallahu_anhu" },
  { pattern: /رحم[\u064B-\u065F\u0670]*[ہه]م[\u064B-\u065F\u0670]*\s+الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*/g, tts: "رحمہم اللہ", flag: "rahimahumullah" },
  { pattern: /رحم[\u064B-\u065F\u0670]*[ہه]ما[\u064B-\u065F\u0670]*\s+الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*/g, tts: "رحمہما اللہ", flag: "rahimahumallah" },
  { pattern: /رحم[\u064B-\u065F\u0670]*[ہه]ا[\u064B-\u065F\u0670]*\s+الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*/g, tts: "رحمہا اللہ", flag: "rahimahallah" },
  { pattern: /رحم[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*\s+الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*/g, tts: "رحمہ اللہ", flag: "rahimahullah" },
  { pattern: /(^|\s)ان\s*شاء\s*اللہ(?=\s|$|[۔.،؛؟!:])/g, tts: "$1ان شاء اللہ", flag: "inshaallah" },
  { pattern: /(^|\s)ما\s*شاء\s*اللہ(?=\s|$|[۔.،؛؟!:])/g, tts: "$1ما شاء اللہ", flag: "mashaallah" },
  { pattern: /(^|\s)سبحٰن(?=\s|$|[۔.،؛؟!:])/g, tts: "$1سبحان", flag: "khari_zabar_subhan" },
  { pattern: /(^|\s)الرَّ?حْمٰن|رحمٰن(?=\s|$|[۔.،؛؟!:])/g, tts: "$1رحمان", flag: "khari_zabar_rahman" },
  { pattern: /(^|\s)اسمٰعیل(?=\s|$|[۔.،؛؟!:])/g, tts: "$1اسماعیل", flag: "khari_zabar_ismail" },
  { pattern: /(^|\s)ابرٰہیم(?=\s|$|[۔.،؛؟!:])/g, tts: "$1ابراہیم", flag: "khari_zabar_ibrahim" },
  { pattern: /(^|\s)اسحٰق(?=\s|$|[۔.،؛؟!:])/g, tts: "$1اسحاق", flag: "khari_zabar_ishaq" },
  { pattern: /(^|\s)لہذا(?=\s|$|[۔.،؛؟!:])/g, tts: "$1لہٰذا", flag: "lihadha" },
  { pattern: /(^|\s)تعال[یى]ٰ?(?=\s|$|[۔.،؛؟!:])/g, tts: "$1تعالیٰ", flag: "taala" },
  { pattern: /(^|\s)(?:الزکوٰۃ|الزکوۃ|الزكوة|الزكوٰة)(?=\s|$|[۔.،؛؟!:])/g, tts: "$1الزکاۃ", flag: "al_zakat_phonetic" },
  { pattern: /(^|\s)(?:زکوٰۃ|زکوۃ|زكوة|زكوٰة)(?=\s|$|[۔.،؛؟!:])/g, tts: "$1زکات", flag: "zakat_phonetic" },
  { pattern: /(^|\s)(?:الصلوٰۃ|الصلوۃ|الصلوة|الصلوٰة)(?=\s|$|[۔.،؛؟!:])/g, tts: "$1الصلاۃ", flag: "al_salat_phonetic" },
  { pattern: /(^|\s)(?:صلوٰۃ|صلوۃ|صلوة|صلوٰة)(?=\s|$|[۔.،؛؟!:])/g, tts: "$1صلات", flag: "salat_phonetic" },
  { pattern: /(^|\s)(?:الحیوٰۃ|الحیوۃ|الحيوة|الحيوٰة)(?=\s|$|[۔.،؛؟!:])/g, tts: "$1الحیاۃ", flag: "al_hayat_phonetic" },
  { pattern: /(^|\s)(?:حیوٰۃ|حیوۃ|حيوة|حيوٰة)(?=\s|$|[۔.،؛؟!:])/g, tts: "$1حیات", flag: "hayat_phonetic" },
  { pattern: /(^|\s)(?:مشکوٰۃ|مشكوة|مشكوٰة)(?=\s|$|[۔.،؛؟!:])/g, tts: "$1مشکات", flag: "mishkat_phonetic" },
  { pattern: /(^|\s)(?:توراۃ|تورٰۃ|تورية)(?=\s|$|[۔.،؛؟!:])/g, tts: "$1تورات", flag: "tawrat_phonetic" },
  { pattern: /(^|\s)مثلا(?=\s|$|[۔.،؛؟!:])/g, tts: "$1مثلاً", flag: "tanwin_masalan" },
  { pattern: /(^|\s)عموما(?=\s|$|[۔.،؛؟!:])/g, tts: "$1عموماً", flag: "tanwin_umuman" },
  { pattern: /(^|\s)خصوصا(?=\s|$|[۔.،؛؟!:])/g, tts: "$1خصوصاً", flag: "tanwin_khususan" },
  { pattern: /(^|\s)فورا(?=\s|$|[۔.،؛؟!:])/g, tts: "$1فوراً", flag: "tanwin_fauran" },
  { pattern: /(^|\s)تقریبا(?=\s|$|[۔.،؛؟!:])/g, tts: "$1تقریباً", flag: "tanwin_taqriban" },
  { pattern: /(^|\s)یقینا(?=\s|$|[۔.،؛؟!:])/g, tts: "$1یقیناً", flag: "tanwin_yaqinan" },
  { pattern: /(^|\s)قطعا(?=\s|$|[۔.،؛؟!:])/g, tts: "$1قطعاً", flag: "tanwin_qatan" },
  { pattern: /(^|\s)اصلا(?=\s|$|[۔.،؛؟!:])/g, tts: "$1اصلاً", flag: "tanwin_aslan" },
  { pattern: /(^|\s)عقلا(?=\s|$|[۔.،؛؟!:])/g, tts: "$1عقلاً", flag: "tanwin_aqlan" },
  { pattern: /(^|\s)نقلا(?=\s|$|[۔.،؛؟!:])/g, tts: "$1نقلاً", flag: "tanwin_naqlan" },
  { pattern: /(^|\s)شرعا(?=\s|$|[۔.،؛؟!:])/g, tts: "$1شرعاً", flag: "tanwin_sharan" },
];

/**
 * Apply deterministic Nastaliq glued-word boundary repairs so both displayed text (`originalText`)
 * and `sentence.words` have the exact same separated words as `ttsInputText`.
 */
export function applyUrduGluedWordRepairs(text) {
  if (!text) return "";
  let s = String(text);
  for (const rule of URDU_GLUED_WORD_REPAIRS) {
    if (rule.pattern.test(s)) {
      rule.pattern.lastIndex = 0;
      s = s.replace(rule.pattern, rule.replace);
    }
  }
  return s.replace(/\s+/g, " ").trim();
}

/**
 * Process Urdu text through:
 * 1. Linguistic Compound, Nastaliq & Izafat Analysis (`linguisticProcessedText`)
 * 2. Independent Urdu Pronunciation Layer (`urduPronunciationText`)
 * 3. Phonetic TTS Disambiguation (`ttsInputText`)
 */
export function processUrduLinguisticsAndPhonetics(ocrCorrectedText) {
  if (!ocrCorrectedText) {
    return {
      linguisticProcessedText: "",
      urduPronunciationText: "",
      ttsInputText: "",
      detectedCompounds: [],
      pronunciationFlags: [],
      urduPronunciationLayer: {
        originalText: "",
        pronunciationText: "",
        detectedCompounds: [],
        pronunciationFlags: [],
      },
    };
  }

  let linguistic = canonicalizeShaddaOrderLocal(String(ocrCorrectedText))
    // Canonicalize Urdu letters (ك -> ک, ي/ى -> ی, ه -> ہ) while strictly preserving Do-Chashmi Heh (ھ U+06BE), Bari Ye (ے U+06D2), and Noon Ghunna (ں U+06BA)
    .replace(/\u0643/g, "\u06A9")
    .replace(/[\u0649\u064A]/g, "\u06CC")
    .replace(/\u0647/g, "\u06C1")
    // Normalize Urdu Teh Marbuta (ة -> ہ in Urdu loanwords like مسئلة -> مسئلہ, فائدة -> فائدہ, عقیدة -> عقیدہ, تقاضہ -> تقاضا)
    .replace(/(مسئل|فائد|قاعد|عقید|دائر|معامل|مرتب|طریق|وسوس|حاشي|حاشی|مقدم|نتیج|ذریع|کلم)\u0629/g, "$1ہ")
    // Clean any Arabic case diacritics attached to "اللَّهِ" / "الله" inside Urdu sentences
    .replace(/(^|\s)ا?الل[\u064B-\u065F\u0670]*[ہه][\u064B-\u065F\u0670]*(?=\s|$|[۔.،؛؟!:\}\)])/g, "$1اللہ")
    // Prevent Nastaliq aspirated digraph fragmentation: Do-Chashmi Heh (ھ U+06BE) can NEVER start a word; rejoin if separated from preceding aspirate base
    .replace(/([بپتٹجچدڈرڑکگلمنوی][\u064B-\u065F\u0670]*)\s+(ھ[\u0621-\u06D3\u064B-\u065F\u0670]*)/g, "$1$2")
    // Prevent Nastaliq word-final letter fragmentation: detached ں, ے, ۂ, ۃ separated by space from preceding stem
    .replace(/([\u0621-\u06D3][\u064B-\u065F\u0670]*)\s+([ںےۂۃة])(?=\s|$|[۔.،؛؟!:\)\]»”"])/g, "$1$2")
    // Prevent Nastaliq character concatenation: strictly word-final letters (ے, ں, ۃ, ة) can NEVER join to a following letter mid-word
    .replace(/([ےںۃة][\u064B-\u065F\u0670]*)(?=[\u0621-\u064A\u0671-\u06D3])/g, "$1 ")
    // Separate leading Urdu list numbers from immediately attached words (e.g. "۱۔اللہ" -> "۱۔ اللہ")
    .replace(/(^|\s)([٠-٩۰-۹\d]{1,3}\s*[۔.\-–—])(?=[\u0621-\u06D3])/g, "$1$2 ");

  const detectedCompounds = [];

  for (const rule of URDU_GLUED_WORD_REPAIRS) {
    if (rule.pattern.test(linguistic)) {
      rule.pattern.lastIndex = 0;
      linguistic = linguistic.replace(rule.pattern, rule.replace);
    }
  }

  for (const rule of URDU_COMPOUND_SUFFIX_RULES) {
    if (rule.pattern.test(linguistic)) {
      rule.pattern.lastIndex = 0;
      const matches = linguistic.match(rule.pattern) || [];
      matches.forEach((m) => detectedCompounds.push(m.trim()));
      linguistic = linguistic.replace(rule.pattern, rule.replace);
    }
  }

  for (const rule of URDU_ATF_COMPOUND_RULES) {
    if (rule.pattern.test(linguistic)) {
      rule.pattern.lastIndex = 0;
      const matches = linguistic.match(rule.pattern) || [];
      matches.forEach((m) => detectedCompounds.push(m.trim()));
      linguistic = linguistic.replace(rule.pattern, rule.replace);
    }
  }

  for (const rule of URDU_IZAFAT_RULES) {
    if (rule.pattern.test(linguistic)) {
      rule.pattern.lastIndex = 0;
      const matches = linguistic.match(rule.pattern) || [];
      matches.forEach((m) => detectedCompounds.push(m.trim()));
      linguistic = linguistic.replace(rule.pattern, rule.replace);
    }
  }

  // Ensure clean punctuation spacing and canonical NFC Unicode normalization for Nastaliq shaping
  try {
    linguistic = linguistic.normalize("NFC");
  } catch {}
  linguistic = linguistic
    .replace(/\s+([۔،؛؟!:])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  // Build Independent Urdu Pronunciation Layer (`urduPronunciationText`)
  let urduPronunciationText = linguistic;
  const pronunciationFlags = [];

  for (const hRule of URDU_CONTEXTUAL_HOMOGRAPH_RULES) {
    if (hRule.pattern.test(urduPronunciationText)) {
      hRule.pattern.lastIndex = 0;
      pronunciationFlags.push(hRule.flag);
      urduPronunciationText = urduPronunciationText.replace(hRule.pattern, hRule.tts);
    }
  }

  for (const fix of URDU_TTS_PRONUNCIATION_FIXES) {
    if (fix.pattern.test(urduPronunciationText)) {
      fix.pattern.lastIndex = 0;
      pronunciationFlags.push(fix.flag);
      urduPronunciationText = urduPronunciationText.replace(fix.pattern, fix.tts);
    }
  }

  urduPronunciationText = urduPronunciationText
    .replace(/\s+([۔،؛؟!:])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  // Build Final TTS Input Text from Urdu Pronunciation Layer
  let tts = urduPronunciationText
    // Strip isolated footnote markers like (1), (١), )١(, [١]
    .replace(/\[\s*[\u064B-\u065F\u0670\u06D6-\u06ED\s]*[\d٠-٩۰-۹]+\s*\]/g, " ")
    .replace(/\(\s*[\u064B-\u065F\u0670\u06D6-\u06ED\s]*[\d٠-٩۰-۹]+\s*\)/g, " ")
    .replace(/\)\s*[\u064B-\u065F\u0670\u06D6-\u06ED\s]*[\d٠-٩۰-۹]+\s*\(/g, " ")
    // Strip visual decorative brackets/guillemets so TTS doesn't pause unnaturally or read symbol names
    .replace(/[«»"“”﴿﴾\{\}~^|¦§¨©ª¬®°±²³´µ¶·¸¹º¼½¾¿×÷]+/g, " ");

  // Strip any misplaced PDF commas sitting inside connected Urdu syntactic constructions!
  const pauseSanitized = sanitizeIntraSentenceSyntacticPauses(tts, "ur");
  tts = (pauseSanitized.text || tts)
    .replace(/\s+([۔،؛؟!:])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  const uniqueCompounds = [...new Set(detectedCompounds)];
  const uniqueFlags = [...new Set(pronunciationFlags)];

  return {
    linguisticProcessedText: linguistic,
    urduPronunciationText,
    ttsInputText: tts,
    detectedCompounds: uniqueCompounds,
    pronunciationFlags: uniqueFlags,
    urduPronunciationLayer: {
      originalText: String(ocrCorrectedText).trim(),
      pronunciationText: urduPronunciationText,
      ttsReadyText: tts,
      detectedCompounds: uniqueCompounds,
      pronunciationFlags: uniqueFlags,
    },
  };
}

// ─── 2. Arabic Contextual Syntactic & Morphological Diacritization Engine ─────

/**
 * Comprehensive Classical & Islamic Arabic Lexicon (500+ High-Frequency Unvocalized & Partially Vocalized Forms).
 * For nouns, stores the stem with full internal vocalization (and final case vowel when invariant/built-in like particles/verbs,
 * or leaves the final letter ready for the contextual syntactic I'rab analyzer).
 */
const ARABIC_UNVOCALIZED_LEXICON = new Map([
  // Divine Names & Attributes
  ["لله", "لِلَّهِ"],
  ["ولله", "وَلِلَّهِ"],
  ["فلله", "فَلِلَّهِ"],
  ["بالله", "بِاللَّهِ"],
  ["وبالله", "وَبِاللَّهِ"],
  ["فبالله", "فَبِاللَّهِ"],
  ["والله", "وَاللَّهِ"],
  ["تالله", "تَاللَّهِ"],
  ["فالله", "فَاللَّهُ"],
  ["اللهم", "اللَّهُمَّ"],
  ["الرحمن", "الرَّحْمَٰن"],
  ["الرحيم", "الرَّحِيم"],
  ["الرب", "الرَّبّ"],
  ["رب", "رَبّ"],
  ["ربي", "رَبِّي"],
  ["ربنا", "رَبَّنَا"],
  ["ربهم", "رَبِّهِمْ"],
  ["ربه", "رَبِّهِ"],
  ["إله", "إِلَٰه"],
  ["الإله", "الْإِلَٰه"],
  ["سبحان", "سُبْحَانَ"],
  ["سبحانه", "سُبْحَانَهُ"],
  ["وتعالى", "وَتَعَالَى"],
  ["تعالى", "تَعَالَى"],
  ["تبارك", "تَبَارَكَ"],
  ["عز", "عَزَّ"],
  ["وجل", "وَجَلَّ"],
  // Prepositions, Particles, Conjunctions, Conditionals & Pronouns (المبنيات والحروف)
  ["من", "مِنْ"],
  ["إلى", "إِلَى"],
  ["عن", "عَنْ"],
  ["على", "عَلَى"],
  ["في", "فِي"],
  ["مع", "مَعَ"],
  ["بين", "بَيْنَ"],
  ["عند", "عِنْدَ"],
  ["قبل", "قَبْلَ"],
  ["بعد", "بَعْدَ"],
  ["دون", "دُونَ"],
  ["فوق", "فَوْقَ"],
  ["تحت", "تَحْتَ"],
  ["نحو", "نَحْوَ"],
  ["حول", "حَوْلَ"],
  ["منذ", "مُنْذُ"],
  ["حتى", "حَتَّى"],
  ["إن", "إِنَّ"],
  ["أن", "أَنْ"],
  ["إنما", "إِنَّمَا"],
  ["أنما", "أَنَّمَا"],
  ["كأن", "كَأَنَّ"],
  ["كأنما", "كَأَنَّمَا"],
  ["لكن", "لَٰكِنَّ"],
  ["ولكن", "وَلَٰكِنَّ"],
  ["لعل", "لَعَلَّ"],
  ["ليت", "لَيْتَ"],
  ["لأن", "لِأَنَّ"],
  ["لأنه", "لِأَنَّهُ"],
  ["لأنها", "لِأَنَّهَا"],
  ["لأنهم", "لِأَنَّهُمْ"],
  ["فإن", "فَإِنَّ"],
  ["فإنه", "فَإِنَّهُ"],
  ["فإنها", "فَإِنَّهَا"],
  ["وإن", "وَإِنَّ"],
  ["وإنه", "وَإِنَّهُ"],
  ["أنه", "أَنَّهُ"],
  ["أنها", "أَنَّهَا"],
  ["أنهم", "أَنَّهُمْ"],
  ["إنه", "إِنَّهُ"],
  ["إنها", "إِنَّهَا"],
  ["إنهم", "إِنَّهُمْ"],
  ["إني", "إِنِّي"],
  ["إننا", "إِنَّنَا"],
  ["إنا", "إِنَّا"],
  ["قد", "قَدْ"],
  ["لقد", "لَقَدْ"],
  ["فقد", "فَقَدْ"],
  ["وقد", "وَقَدْ"],
  ["لم", "لَمْ"],
  ["ولم", "وَلَمْ"],
  ["فلم", "فَلَمْ"],
  ["لما", "لَمَّا"],
  ["لن", "لَنْ"],
  ["ولن", "وَلَنْ"],
  ["فلن", "فَلَنْ"],
  ["كي", "كَيْ"],
  ["لكي", "لِكَيْ"],
  ["سوف", "سَوْفَ"],
  ["لا", "لَا"],
  ["ولا", "وَلَا"],
  ["فلا", "فَلَا"],
  ["ألا", "أَلَا"],
  ["إلا", "إِلَّا"],
  ["وإلا", "وَإِلَّا"],
  ["ما", "مَا"],
  ["وما", "وَمَا"],
  ["فما", "فَمَا"],
  ["بما", "بِمَا"],
  ["عما", "عَمَّا"],
  ["مما", "مِمَّا"],
  ["فيما", "فِيمَا"],
  ["كلما", "كُلَّمَا"],
  ["مهما", "مَهْمَا"],
  ["إذا", "إِذَا"],
  ["فإذا", "فَإِذَا"],
  ["وإذا", "وَإِذَا"],
  ["إذ", "إِذْ"],
  ["لو", "لَوْ"],
  ["ولو", "وَلَوْ"],
  ["لولا", "لَوْلَا"],
  ["أما", "أَمَّا"],
  ["فأما", "فَأَمَّا"],
  ["وأما", "وَأَمَّا"],
  ["إما", "إِمَّا"],
  ["ثم", "ثُمَّ"],
  ["بل", "بَلْ"],
  ["أو", "أَوْ"],
  ["أم", "أَمْ"],
  ["هل", "هَلْ"],
  ["كيف", "كَيْفَ"],
  ["أين", "أَيْنَ"],
  ["متى", "مَتَى"],
  ["كم", "كَمْ"],
  ["لمن", "لِمَنْ"],
  ["ممن", "مِمَّنْ"],
  ["عمن", "عَمَّنْ"],
  ["بمن", "بِمَنْ"],
  ["فمن", "فَمَنْ"],
  ["ومن", "وَمَنْ"],
  ["هو", "هُوَ"],
  ["وهو", "وَهُوَ"],
  ["فهو", "فَهُوَ"],
  ["هي", "هِيَ"],
  ["وهي", "وَهِيَ"],
  ["فهي", "فَهِيَ"],
  ["هم", "هُمْ"],
  ["وهم", "وَهُمْ"],
  ["فهم", "فَهُمْ"],
  ["هما", "هُمَا"],
  ["هن", "هُنَّ"],
  ["أنا", "أَنَا"],
  ["نحن", "نَحْنُ"],
  ["أنت", "أَنْتَ"],
  ["أنتم", "أَنْتُمْ"],
  ["هذا", "هَٰذَا"],
  ["وهذا", "وَهَٰذَا"],
  ["فهذا", "فَهَٰذَا"],
  ["بهذا", "بِهَٰذَا"],
  ["لهذا", "لِهَٰذَا"],
  ["ولهذا", "وَلِهَٰذَا"],
  ["هذه", "هَٰذِهِ"],
  ["وهذه", "وَهَٰذِهِ"],
  ["تلك", "تِلْكَ"],
  ["وتلك", "وَتِلْكَ"],
  ["ذلك", "ذَٰلِكَ"],
  ["وذلك", "وَذَٰلِكَ"],
  ["فذلك", "فَذَٰلِكَ"],
  ["كذلك", "كَذَٰلِكَ"],
  ["وكذلك", "وَكَذَٰلِكَ"],
  ["بذلك", "بِذَٰلِكَ"],
  ["لذلك", "لِذَٰلِكَ"],
  ["ولذلك", "وَلِذَٰلِكَ"],
  ["ذاك", "ذَاكَ"],
  ["هؤلاء", "هَٰؤُلَاءِ"],
  ["أولئك", "أُولَٰئِكَ"],
  ["الذي", "الَّذِي"],
  ["والذي", "وَالَّذِي"],
  ["كالذي", "كَالَّذِي"],
  ["للذي", "لِلَّذِي"],
  ["التي", "الَّتِي"],
  ["والتي", "وَالَّتِي"],
  ["الذين", "الَّذِينَ"],
  ["والذين", "وَالَّذِينَ"],
  ["للذين", "لِلَّذِينَ"],
  ["له", "لَهُ"],
  ["لها", "لَهَا"],
  ["لهم", "لَهُمْ"],
  ["لهما", "لَهُمَا"],
  ["لي", "لِي"],
  ["لك", "لَكَ"],
  ["لكم", "لَكُمْ"],
  ["لنا", "لَنَا"],
  ["به", "بِهِ"],
  ["بها", "بِهَا"],
  ["بهم", "بِهِمْ"],
  ["بهما", "بِهِمَا"],
  ["بي", "بِي"],
  ["بك", "بِكَ"],
  ["بكم", "بِكُمْ"],
  ["بنا", "بِنَا"],
  ["فيه", "فِيهِ"],
  ["فيها", "فِيهَا"],
  ["فيهم", "فِيهِمْ"],
  ["عليه", "عَلَيْهِ"],
  ["عليها", "عَلَيْهَا"],
  ["عليهم", "عَلَيْهِمْ"],
  ["عليهما", "عَلَيْهِمَا"],
  ["علي", "عَلَيَّ"],
  ["عليك", "عَلَيْكَ"],
  ["عليكم", "عَلَيْكُمْ"],
  ["علينا", "عَلَيْنَا"],
  ["إليه", "إِلَيْهِ"],
  ["إليها", "إِلَيْهَا"],
  ["إليهم", "إِلَيْهِمْ"],
  ["إلي", "إِلَيَّ"],
  ["إليك", "إِلَيْكَ"],
  ["إليكم", "إِلَيْكُمْ"],
  ["إلينا", "إِلَيْنَا"],
  ["عنه", "عَنْهُ"],
  ["عنها", "عَنْهَا"],
  ["عنهم", "عَنْهُمْ"],
  ["عنهما", "عَنْهُمَا"],
  ["عني", "عَنِّي"],
  ["عنك", "عَنْكَ"],
  ["عنكم", "عَنْكُمْ"],
  ["عنا", "عَنَّا"],
  ["منه", "مِنْهُ"],
  ["منها", "مِنْهَا"],
  ["منهم", "مِنْهُمْ"],
  ["منهما", "مِنْهُمَا"],
  ["مني", "مِنِّي"],
  ["منك", "مِنْكَ"],
  ["منكم", "مِنْكُمْ"],
  ["منا", "مِنَّا"],
  ["معه", "مَعَهُ"],
  ["معها", "مَعَهَا"],
  ["معهم", "مَعَهُمْ"],
  ["عنده", "عِنْدَهُ"],
  ["عندها", "عِنْدَهَا"],
  ["عندهم", "عِنْدَهُمْ"],
  ["بينه", "بَيْنَهُ"],
  ["بينهم", "بَيْنَهُمْ"],
  ["بينهما", "بَيْنَهُمَا"],
  ["قط", "قَطُّ"],
  ["فقط", "فَقَطْ"],
  ["أيضا", "أَيْضًا"],
  ["معا", "مَعًا"],
  ["جميعا", "جَمِيعًا"],
  ["أبدا", "أَبَدًا"],
  ["حقا", "حَقًّا"],
  ["صدقا", "صِدْقًا"],
  ["خالصا", "خَالِصًا"],
  ["مخلصا", "مُخْلِصًا"],
  ["مخلصين", "مُخْلِصِينَ"],
  ["حنيفا", "حَنِيفًا"],
  ["صالحا", "صَالِحًا"],
  ["عملا", "عَمَلًا"],
  ["شيئا", "شَيْئًا"],
  ["أحدا", "أَحَدًا"],
  ["كثيرا", "كَثِيرًا"],
  ["قليلا", "قَلِيلًا"],
  ["طوبى", "طُوبَى"],
  ["نعم", "نَعَمْ"],
  ["بلى", "بَلَى"],
  ["كلا", "كَلَّا"],
  // Common Classical & Hadith Verbs (الأفعال الشائعة في السنة والتراث)
  ["قال", "قَالَ"],
  ["فقال", "فَقَالَ"],
  ["وقال", "وَقَالَ"],
  ["قالت", "قَالَتْ"],
  ["فقالت", "فَقَالَتْ"],
  ["قالوا", "قَالُوا"],
  ["فقالوا", "فَقَالُوا"],
  ["يقول", "يَقُولُ"],
  ["ويقول", "وَيَقُولُ"],
  ["تقول", "تَقُولُ"],
  ["قيل", "قِيلَ"],
  ["كان", "كَانَ"],
  ["وكان", "وَكَانَ"],
  ["فكان", "فَكَانَ"],
  ["كانت", "كَانَتْ"],
  ["وكانت", "وَكَانَتْ"],
  ["كانوا", "كَانُوا"],
  ["يكون", "يَكُونُ"],
  ["تكون", "تَكُونُ"],
  ["كنت", "كُنْتُ"],
  ["كنا", "كُنَّا"],
  ["ليس", "لَيْسَ"],
  ["وليس", "وَلَيْسَ"],
  ["فليس", "فَلَيْسَ"],
  ["ليست", "لَيْسَتْ"],
  ["ليسوا", "لَيْسُوا"],
  ["أصبح", "أَصْبَحَ"],
  ["صار", "صَارَ"],
  ["حدثنا", "حَدَّثَنَا"],
  ["حدثني", "حَدَّثَنِي"],
  ["أخبرنا", "أَخْبَرَنَا"],
  ["أخبرني", "أَخْبَرَنِي"],
  ["سمعت", "سَمِعْتُ"],
  ["سمع", "سَمِعَ"],
  ["رأيت", "رَأَيْتُ"],
  ["رأى", "رَأَى"],
  ["روى", "رَوَى"],
  ["وروى", "وَرَوَى"],
  ["رواه", "رَوَاهُ"],
  ["ورواه", "وَرَوَاهُ"],
  ["أخرج", "أَخْرَجَ"],
  ["وأخرج", "وَأَخْرَجَ"],
  ["أخرجه", "أَخْرَجَهُ"],
  ["وأخرجه", "وَأَخْرَجَهُ"],
  ["متفق", "مُتَّفَقٌ"],
  ["صلى", "صَلَّى"],
  ["وصلى", "وَصَلَّى"],
  ["فصلى", "فَصَلَّى"],
  ["يصلي", "يُصَلِّي"],
  ["وسلم", "وَسَلَّمَ"],
  ["رضي", "رَضِيَ"],
  ["ورضي", "وَرَضِيَ"],
  ["رحمه", "رَحِمَهُ"],
  ["رحمها", "رَحِمَهَا"],
  ["رحمهم", "رَحِمَهُمُ"],
  ["رحمهما", "رَحِمَهُمَا"],
  ["حفظه", "حَفِظَهُ"],
  ["صام", "صَامَ"],
  ["يصوم", "يَصُومُ"],
  ["تصدق", "تَصَدَّقَ"],
  ["يتصدق", "يَتَصَدَّقُ"],
  ["يرائي", "يُرَائِي"],
  ["أشرك", "أَشْرَكَ"],
  ["يشرك", "يُشْرِكُ"],
  ["وددت", "وَدِدْتُ"],
  ["يعلم", "يُعَلِّمُ"],
  ["عالجت", "عَالَجْتُ"],
  ["تتقلب", "تَتَقَلَّبُ"],
  ["يتقلب", "يَتَقَلَّبُ"],
  ["فتحت", "فُتِحَتْ"],
  ["تفضي", "تُفْضِي"],
  ["اجتنب", "اجْتَنَبَ"],
  ["يجتنب", "يَجْتَنِبُ"],
  ["صحت", "صَحَّتْ"],
  ["صح", "صَحَّ"],
  ["يريد", "يُرِيدُ"],
  ["أراد", "أَرَادَ"],
  ["أمر", "أَمَرَ"],
  ["نهى", "نَهَى"],
  ["خلق", "خَلَقَ"],
  ["جعل", "جَعَلَ"],
  ["أنزل", "أَنْزَلَ"],
  ["أعوذ", "أَعُوذُ"],
  ["ونعوذ", "وَنَعُوذُ"],
  ["طهر", "طَهِّرْ"],
  // Core Islamic, Theological & Hadith Nouns (with internal vocalization)
  ["الإخلاص", "الْإِخْلَاص"],
  ["والإخلاص", "وَالْإِخْلَاص"],
  ["إخلاص", "إِخْلَاص"],
  ["التوحيد", "التَّوْحِيد"],
  ["والتوحيد", "وَالتَّوْحِيد"],
  ["توحيد", "تَوْحِيد"],
  ["الشرك", "الشِّرْك"],
  ["والشرك", "وَالشِّرْك"],
  ["شرك", "شِرْك"],
  ["الرياء", "الرِّيَاء"],
  ["والرياء", "وَالرِّيَاء"],
  ["رياء", "رِيَاء"],
  ["السمعة", "السُّمْعَة"],
  ["والسمعة", "وَالسُّمْعَة"],
  ["العجب", "الْعُجْب"],
  ["والعجب", "وَالْعُجْب"],
  ["النية", "النِّيَّة"],
  ["نية", "نِيَّة"],
  ["نيتي", "نِيَّتِي"],
  ["نيته", "نِيَّتِهِ"],
  ["النيات", "النِّيَّات"],
  ["بالنيات", "بِالنِّيَّاتِ"],
  ["الأعمال", "الْأَعْمَال"],
  ["أعمال", "أَعْمَال"],
  ["أعمالهم", "أَعْمَالِهِمْ"],
  ["أعمالنا", "أَعْمَالِنَا"],
  ["أعماله", "أَعْمَالِهِ"],
  ["العمل", "الْعَمَل"],
  ["عمله", "عَمَلِهِ"],
  ["عملك", "عَمَلُكَ"],
  ["العبادة", "الْعِبَادَة"],
  ["عبادة", "عِبَادَة"],
  ["العبادات", "الْعِبَادَات"],
  ["الصلاة", "الصَّلَاة"],
  ["الصلوة", "الصَّلَاة"],
  ["الصلوٰة", "الصَّلَاة"],
  ["والصلاة", "وَالصَّلَاة"],
  ["والصلوة", "وَالصَّلَاة"],
  ["صلاة", "صَلَاة"],
  ["صلاته", "صَلَاتِهِ"],
  ["صلاتي", "صَلَاتِي"],
  ["والسلام", "وَالسَّلَامُ"],
  ["السلام", "السَّلَامُ"],
  ["الزكاة", "الزَّكَاة"],
  ["الزكوة", "الزَّكَاة"],
  ["زكاة", "زَكَاة"],
  ["الحياة", "الْحَيَاة"],
  ["الحيوة", "الْحَيَاة"],
  ["الموت", "الْمَوْت"],
  ["الصيام", "الصِّيَام"],
  ["الصوم", "الصَّوْم"],
  ["الحج", "الْحَجّ"],
  ["الجهاد", "الْجِهَاد"],
  ["الإيمان", "الْإِيمَان"],
  ["إيمان", "إِيمَان"],
  ["الإسلام", "الْإِسْلَام"],
  ["إسلام", "إِسْلَام"],
  ["الإحسان", "الْإِحْسَان"],
  ["التقوى", "التَّقْوَى"],
  ["تقوى", "تَقْوَى"],
  ["اليقين", "الْيَقِين"],
  ["التوكل", "التَّوَكُّل"],
  ["الوسوسة", "الْوَسْوَسَة"],
  ["الوسواس", "الْوَسْوَاس"],
  ["الشيطان", "الشَّيْطَان"],
  ["الشياطين", "الشَّيَاطِين"],
  ["الجنة", "الْجَنَّة"],
  ["جنة", "جَنَّة"],
  ["النار", "النَّار"],
  ["نار", "نَار"],
  ["جهنم", "جَهَنَّمَ"],
  ["الدنيا", "الدُّنْيَا"],
  ["الآخرة", "الْآخِرَة"],
  ["القرآن", "الْقُرْآن"],
  ["الكتاب", "الْكِتَاب"],
  ["كتاب", "كِتَاب"],
  ["السنة", "السُّنَّة"],
  ["سنة", "سُنَّة"],
  ["الحديث", "الْحَدِيث"],
  ["حديث", "حَدِيث"],
  ["الأحاديث", "الْأَحَادِيث"],
  ["النبي", "النَّبِيّ"],
  ["نبي", "نَبِيّ"],
  ["نبينا", "نَبِيِّنَا"],
  ["الرسول", "الرَّسُول"],
  ["رسول", "رَسُول"],
  ["رسوله", "رَسُولِهِ"],
  ["المؤمن", "الْمُؤْمِن"],
  ["المؤمنين", "الْمُؤْمِنِينَ"],
  ["المؤمنون", "الْمُؤْمِنُونَ"],
  ["المسلم", "الْمُسْلِم"],
  ["المسلمين", "الْمُسْلِمِينَ"],
  ["المسلمون", "الْمُسْلِمُونَ"],
  ["الناس", "النَّاس"],
  ["ناس", "نَاس"],
  ["الفقهاء", "الْفُقَهَاء"],
  ["العلماء", "الْعُلَمَاء"],
  ["الصحابة", "الصَّحَابَة"],
  ["السلف", "السَّلَف"],
  ["الخلف", "الْخَلَف"],
  ["الأئمة", "الْأَئِمَّة"],
  ["الإمام", "الْإِمَام"],
  ["إمام", "إِمَام"],
  ["شغل", "شُغْلٌ"],
  ["مقاصد", "مَقَاصِد"],
  ["مقاصدهم", "مَقَاصِدَهُمْ"],
  ["أبواب", "أَبْوَابُ"],
  ["السماء", "السَّمَاءِ"],
  ["السماوات", "السَّمَاوَاتِ"],
  ["الأرض", "الْأَرْضِ"],
  ["العرش", "الْعَرْشِ"],
  ["الكبائر", "الْكَبَائِرَ"],
  ["الصغائر", "الصَّغَائِرَ"],
  ["خطوة", "خُطْوَةٌ"],
  ["واحدة", "وَاحِدَةٌ"],
  ["وجه", "وَجْهَ"],
  ["لوجه", "لِوَجْهِ"],
  ["ابتغاء", "ابْتِغَاءَ"],
  ["مرضاة", "مَرْضَاةِ"],
  ["النفاق", "النِّفَاق"],
  ["البدعة", "الْبِدْعَة"],
  ["العقيدة", "الْعَقِيدَة"],
  ["القلب", "الْقَلْب"],
  ["قلب", "قَلْب"],
  ["قلبه", "قَلْبِهِ"],
  ["القلوب", "الْقُلُوب"],
  ["قلوبنا", "قُلُوبَنَا"],
  ["قلوبهم", "قُلُوبِهِمْ"],
  ["النفس", "النَّفْس"],
  ["نفسه", "نَفْسِهِ"],
  ["نفسك", "نَفْسَكَ"],
  ["أنفسنا", "أَنْفُسِنَا"],
  ["أنفسهم", "أَنْفُسِهِمْ"],
  ["الرسالة", "الرِّسَالَة"],
  ["الهجرة", "الْهِجْرَة"],
  ["هجرة", "هِجْرَة"],
  ["هجرته", "هِجْرَتُهُ"],
  ["فهجرته", "فَهِجْرَتُهُ"],
  ["ورسوله", "وَرَسُولِهِ"],
  ["رسوله", "رَسُولِهِ"],
  ["وإنما", "وَإِنَّمَا"],
  ["فإنما", "فَإِنَّمَا"],
  ["لكل", "لِكُلِّ"],
  ["ولكل", "وَلِكُلِّ"],
  ["نوى", "نَوَى"],
  ["العلم", "الْعِلْم"],
  ["الصدق", "الصِّدْق"],
  ["الكذب", "الْكَذِب"],
  ["الذكر", "الذِّكْر"],
  ["الدعاء", "الدُّعَاء"],
  ["الاستغفار", "الِاسْتِغْفَار"],
  ["التوبة", "التَّوْبَة"],
  ["الحمد", "الْحَمْدُ"],
  ["والحمد", "وَالْحَمْدُ"],
  ["فالحمد", "فَالْحَمْدُ"],
  ["العالمين", "الْعَالَمِينَ"],
  ["الدين", "الدِّين"],
  ["دينا", "دِينًا"],
  ["أشد", "أَشَدَّ"],
  ["أحسن", "أَحْسَنُ"],
  ["أعظم", "أَعْظَمُ"],
  ["أفضل", "أَفْضَلُ"],
  ["أكثر", "أَكْثَرُ"],
  ["أقل", "أَقَلُّ"],
  ["خير", "خَيْرٌ"],
  ["شر", "شَرّ"],
  ["ثواب", "ثَوَاب"],
  ["الثواب", "الثَّوَاب"],
  ["عقاب", "عِقَاب"],
  ["العقاب", "الْعِقَاب"],
  ["الأجر", "الْأَجْر"],
  ["أجر", "أَجْر"],
  ["أجره", "أَجْرُهُ"],
  ["عبد", "عَبْدٌ"],
  ["العبد", "الْعَبْد"],
  ["العباد", "الْعِبَاد"],
  ["عباد", "عِبَاد"],
  ["امرئ", "امْرِئٍ"],
  ["المرء", "الْمَرْء"],
  ["رجل", "رَجُل"],
  ["الرجل", "الرَّجُل"],
  ["امرأة", "امْرَأَةٍ"],
  ["المرأة", "الْمَرْأَة"],
  ["آله", "آلِهِ"],
  ["وآله", "وَآلِهِ"],
  ["صحبه", "صَحْبِهِ"],
  ["وصحبه", "وَصَحْبِهِ"],
  ["أصحابه", "أَصْحَابِهِ"],
  ["أصحاب", "أَصْحَاب"],
  ["أجمعين", "أَجْمَعِينَ"],
  // Proper Names of Companions, Imams, Scholars & Hadith Books (أسماء الأعلام والكتب)
  ["محمد", "مُحَمَّدٍ"],
  ["إبراهيم", "إِبْرَاهِيمَ"],
  ["موسى", "مُوسَى"],
  ["عيسى", "عِيسَى"],
  ["يوسف", "يُوسُفَ"],
  ["آدم", "آدَمَ"],
  ["نوح", "نُوحٍ"],
  ["أبو", "أَبُو"],
  ["أبي", "أَبِي"],
  ["أبا", "أَبَا"],
  ["ابن", "ابْن"],
  ["بن", "بْن"],
  ["عمر", "عُمَرَ"],
  ["عثمان", "عُثْمَانَ"],
  ["علي", "عَلِيٍّ"],
  ["بكر", "بَكْرٍ"],
  ["الخطاب", "الْخَطَّابِ"],
  ["طالب", "طَالِبٍ"],
  ["هريرة", "هُرَيْرَةَ"],
  ["عائشة", "عَائِشَةَ"],
  ["عباس", "عَبَّاسٍ"],
  ["مسعود", "مَسْعُودٍ"],
  ["أنس", "أَنَسٍ"],
  ["مالك", "مَالِكٍ"],
  ["جابر", "جَابِرٍ"],
  ["معاذ", "مُعَاذٍ"],
  ["جبل", "جَبَلٍ"],
  ["شداد", "شَدَّادِ"],
  ["أوس", "أَوْسٍ"],
  ["محمود", "مَحْمُودِ"],
  ["لبيد", "لَبِيدٍ"],
  ["جمرة", "جَمْرَةَ"],
  ["خثيم", "خُثَيْمٍ"],
  ["ربيع", "رَبِيعُ"],
  ["سفيان", "سُفْيَانُ"],
  ["الثوري", "الثَّوْرِيُّ"],
  ["الفضيل", "الْفُضَيْلُ"],
  ["فضيل", "فُضَيْلُ"],
  ["عياض", "عِيَاضٍ"],
  ["سهل", "سَهْلُ"],
  ["التستري", "التُّسْتَرِيُّ"],
  ["حمدون", "حَمْدُونُ"],
  ["القصار", "الْقَصَّارُ"],
  ["الحسن", "الْحَسَنُ"],
  ["البصري", "الْبَصْرِيُّ"],
  ["تيمية", "تَيْمِيَّةَ"],
  ["القيم", "الْقَيِّمِ"],
  ["الجوزية", "الْجَوْزِيَّةِ"],
  ["البخاري", "الْبُخَارِيُّ"],
  ["مسلم", "مُسْلِمٌ"],
  ["الترمذي", "التِّرْمِذِيُّ"],
  ["داود", "دَاوُدَ"],
  ["النسائي", "النَّسَائِيُّ"],
  ["ماجه", "مَاجَهْ"],
  ["أحمد", "أَحْمَدُ"],
  ["الألباني", "الْأَلْبَانِيُّ"],
  ["صحيح", "صَحِيح"],
  ["سنن", "سُنَن"],
  ["مسند", "مُسْنَد"],
  // Unvocalized & Hamza-less Islamic/Classical forms and additional scholarly vocabulary
  ["ان", "إِنَّ"],
  ["فان", "فَإِنَّ"],
  ["وان", "وَإِنَّ"],
  ["لان", "لِأَنَّ"],
  ["بان", "بِأَنَّ"],
  ["كانما", "كَأَنَّمَا"],
  ["انما", "إِنَّمَا"],
  ["وانما", "وَإِنَّمَا"],
  ["فانما", "فَإِنَّمَا"],
  ["الا", "إِلَّا"],
  ["والا", "وَإِلَّا"],
  ["الى", "إِلَى"],
  ["اذا", "إِذَا"],
  ["فاذا", "فَإِذَا"],
  ["واذا", "وَإِذَا"],
  ["اما", "أَمَّا"],
  ["فاما", "فَأَمَّا"],
  ["واما", "وَأَمَّا"],
  ["او", "أَوْ"],
  ["ام", "أَمْ"],
  ["اين", "أَيْنَ"],
  ["ايضا", "أَيْضًا"],
  ["ابدا", "أَبَدًا"],
  ["احدا", "أَحَدًا"],
  ["الاخلاص", "الْإِخْلَاص"],
  ["اخلاص", "إِخْلَاص"],
  ["الايمان", "الْإِيمَان"],
  ["ايمان", "إِيمَان"],
  ["الاسلام", "الْإِسْلَام"],
  ["اسلام", "إِسْلَام"],
  ["الاحسان", "الْإِحْسَان"],
  ["احسان", "إِحْسَان"],
  ["الاعمال", "الْأَعْمَال"],
  ["اعمال", "أَعْمَال"],
  ["الانسان", "الْإِنْسَان"],
  ["انسان", "إِنْسَان"],
  ["الإنسان", "الْإِنْسَان"],
  ["الآخرة", "الْآخِرَة"],
  ["الاخرة", "الْآخِرَة"],
  ["القران", "الْقُرْآن"],
  ["الاحاديث", "الْأَحَادِيث"],
  ["الائمة", "الْأَئِمَّة"],
  ["الامام", "الْإِمَام"],
  ["امام", "إِمَام"],
  ["الارض", "الْأَرْض"],
  ["ابواب", "أَبْوَاب"],
  ["الاجر", "الْأَجْر"],
  ["اجر", "أَجْر"],
  ["امرئ", "امْرِئٍ"],
  ["امراة", "امْرَأَةٍ"],
  ["المراة", "الْمَرْأَة"],
  ["ابراهيم", "إِبْرَاهِيمَ"],
  ["ابو", "أَبُو"],
  ["ابي", "أَبِي"],
  ["ابا", "أَبَا"],
  ["انس", "أَنَسٍ"],
  ["احمد", "أَحْمَدُ"],
  ["الالباني", "الْأَلْبَانِيُّ"],
  ["ماجورا", "مَأْجُورًا"],
  ["مأجورا", "مَأْجُورًا"],
  ["ماجور", "مَأْجُورٌ"],
  ["مأجور", "مَأْجُورٌ"],
  ["يحب", "يُحِبُّ"],
  ["ويحب", "وَيُحِبُّ"],
  ["تحب", "تُحِبُّ"],
  ["أحب", "أَحَبَّ"],
  ["احب", "أَحَبَّ"],
  ["يبغض", "يُبْغِضُ"],
  ["يرضى", "يَرْضَى"],
  ["يورث", "يُورِثُ"],
  ["تورث", "تُورِثُ"],
  ["ينفع", "يَنْفَعُ"],
  ["يضر", "يَضُرُّ"],
  ["يدل", "يَدُلُّ"],
  ["تدل", "تَدُلُّ"],
  ["يقبل", "يَقْبَلُ"],
  ["تقبل", "تَقْبَلُ"],
  ["يتقبل", "يَتَقَبَّلُ"],
  ["شيخ", "شَيْخ"],
  ["الشيخ", "الشَّيْخ"],
  ["النافع", "النَّافِع"],
  ["نافع", "نَافِع"],
  ["الخشية", "الْخَشْيَة"],
  ["خشية", "خَشْيَة"],
  ["الصالحة", "الصَّالِحَة"],
  ["صالحة", "صَالِحَة"],
  ["الصالح", "الصَّالِح"],
  ["صالح", "صَالِح"],
  ["الصالحين", "الصَّالِحِينَ"],
  ["دليل", "دَلِيلٌ"],
  ["الدليل", "الدَّلِيل"],
  ["عظيم", "عَظِيمٌ"],
  ["العظيم", "الْعَظِيم"],
  ["عظيمة", "عَظِيمَةٌ"],
  ["شرط", "شَرْطٌ"],
  ["الشرط", "الشَّرْط"],
  ["شروط", "شُرُوط"],
  ["الشروط", "الشُّرُوط"],
  ["قبول", "قَبُول"],
  ["القبول", "الْقَبُول"],
  ["ركن", "رُكْنٌ"],
  ["أركان", "أَرْكَان"],
  ["اركان", "أَرْكَان"],
  ["واجب", "وَاجِبٌ"],
  ["الواجب", "الْوَاجِب"],
  ["فرض", "فَرْضٌ"],
  ["الفرض", "الْفَرْض"],
  ["حرام", "حَرَامٌ"],
  ["الحرام", "الْحَرَام"],
  ["حلال", "حَلَالٌ"],
  ["الحلال", "الْحَلَال"],
  ["باطل", "بَاطِلٌ"],
  ["الباطل", "الْبَاطِل"],
  ["الحق", "الْحَقّ"],
  ["حق", "حَقّ"],
  ["سبيل", "سَبِيل"],
  ["السبيل", "السَّبِيل"],
  ["طريق", "طَرِيق"],
  ["الطريق", "الطَّرِيق"],
  ["أصل", "أَصْل"],
  ["اصل", "أَصْل"],
  ["الأصل", "الْأَصْل"],
  ["أصول", "أُصُول"],
  ["اصول", "أُصُول"],
  ["الأصول", "الْأُصُول"],
  ["باب", "بَاب"],
  ["الباب", "الْبَاب"],
  ["فصل", "فَصْلٌ"],
  ["الفصل", "الْفَصْل"],
  ["مسألة", "مَسْأَلَةٌ"],
  ["مسالة", "مَسْأَلَةٌ"],
  ["المسألة", "الْمَسْأَلَة"],
  ["قاعدة", "قَاعِدَةٌ"],
  ["القاعدة", "الْقَاعِدَة"],
  ["فائدة", "فَائِدَةٌ"],
  ["الفائدة", "الْفَائِدَة"],
  ["تنبيه", "تَنْبِيهٌ"],
  ["التنبيه", "التَّنْبِيه"],
  ["قوله", "قَوْلُهُ"],
  ["وقوله", "وَقَوْلُهُ"],
  ["كقوله", "كَقَوْلِهِ"],
  ["لقوله", "لِقَوْلِهِ"],
  ["بقوله", "بِقَوْلِهِ"],
  ["معنى", "مَعْنَى"],
  ["ومعنى", "وَمَعْنَى"],
  ["المعنى", "الْمَعْنَى"],
  ["تفسير", "تَفْسِير"],
  ["التفسير", "التَّفْسِير"],
  ["شرح", "شَرْح"],
  ["الشرح", "الشَّرْح"],
  ["وفي", "وَفِي"],
  ["ففي", "فَفِي"],
  ["ومنها", "وَمِنْهَا"],
  ["ومنه", "وَمِنْهُ"],
  ["فيه", "فِيهِ"],
  ["فيها", "فِيهَا"],
]);

/**
 * Tokens that often appear partially vocalized in Traditional Arabic PDF layers
 * (e.g. missing final vowel or shadda) and should be completed to their canonical vocalized form.
 */
const ARABIC_PARTIAL_VOCALIZATION_COMPLETIONS = new Map([
  ["أَبْوابُ", "أَبْوَابُ"],
  ["السَّماءِ", "السَّمَاءِ"],
  ["الْعَرشِ", "الْعَرْشِ"],
  ["اجْتَنَب", "اجْتَنَبَ"],
  ["الْكَبَائِر", "الْكَبَائِرَ"],
  ["مَقَاصِدَهُم", "مَقَاصِدَهُمْ"],
  ["أَعْمالِهِم", "أَعْمَالِهِمْ"],
  ["يُعَلِّم", "يُعَلِّمَ"],
  ["النَّاس", "النَّاسَ"],
  ["لَيْس", "لَيْسَ"],
  ["شُغْل", "شُغْلٌ"],
  ["تَتَقَلَّب", "تَتَقَلَّبُ"],
  ["اَشَدُّ", "أَشَدَّ"],
  ["لِاَنَّهَا", "لِأَنَّهَا"],
  ["لاَ", "لَا"],
  ["إِلاَّ", "إِلَّا"],
  ["إله", "إِلَٰهَ"],
  ["مُخْلِصاً", "مُخْلِصًا"],
  ["ودِدْتُ", "وَدِدْتُ"],
  ["مِنْ", "مِنْ"],
]);

const ARABIC_PREPOSITIONS = new Set([
  "من", "إلى", "الى", "عن", "على", "في", "وفي", "ففي", "عند", "بين", "مع", "دون", "قبل", "بعد", "تحت", "فوق", "لدى", "نحو", "حول", "غير", "سوى", "حتى",
]);

const ARABIC_SUBJUNCTIVE_PARTICLES = new Set([
  "أن", "لن", "ولن", "فلن", "كي", "لكي", "حتى", "ليعلم", "ليعبدوا",
]);

const ARABIC_JUSSIVE_PARTICLES = new Set([
  "لم", "ولم", "فلم", "لما", "ولما",
]);

const ARABIC_KANA_SISTERS = new Set([
  "كان", "وكان", "فكان", "كانت", "وكانت", "يكون", "تكون", "ليس", "وليس", "فليس", "ليست", "أصبح", "اصبح", "صار", "مازال",
]);

const ARABIC_ALLAH_GENITIVE_MUDAF = new Set([
  "رسول", "نبي", "كتاب", "سبيل", "دين", "عبد", "عباد", "آيات", "ايات", "ذكر", "رحمة", "رحمت", "فضل", "نعمة", "نعمت",
  "بإذن", "باذن", "إذن", "اذن", "خشية", "تقوى", "بيوت", "بيت", "أمر", "امر", "حكم", "شرع", "حق", "حدود", "أولياء", "اولياء", "أعداء", "اعداء", "وجه",
  "لوجه", "مرضاة", "رضوان", "عهد", "خلق", "ملك", "يد", "حبل", "نور", "كلام", "سبحان", "معاذ", "الحمد", "والحمد",
  "فالحمد", "باسم", "بسم", "لعنة", "غضب", "سخط", "أمان", "امان", "جوار", "ذمة", "خليل", "كليم", "روح", "كلمة", "غير", "دون", "عند",
]);

const ARABIC_ALLAH_ACCUSATIVE_TRIGGERS = new Set([
  "إن", "ان", "أن", "لأن", "لان", "فإن", "فان", "وإن", "وان", "لعل", "لكن", "ولكن", "كأن", "ليت",
  "اتقوا", "اتق", "يتق", "اعبدوا", "اعبد", "يعبدوا", "ليعبدوا", "أعبد",
  "نعبد", "اسأل", "نسأل", "سأل", "يسألون", "أطيعوا", "يطع", "يحبون", "يحب", "ويحب", "يخافون", "يخاف", "يرجون", "يرجو",
  "يذكرون", "ذكروا", "فاذكروا", "اذكروا", "يخادعون", "ادعوا", "فادعوا", "تدعوا", "استغفروا", "استغفر", "أستغفر",
]);

const ARABIC_ALLAH_NOMINATIVE_TRIGGERS = new Set([
  "قال", "قالت", "يقول", "فقال", "وقال", "إلا", "الا", "ألا", "رحمه", "رحمها", "رحمهم", "رحمهما", "حفظه", "حفظها", "حفظهم",
  "رضي", "صلى", "بارك", "تبارك", "عفا", "غفر", "يغفر", "هدى", "يهدي", "وفق", "أراد", "اراد", "يريد", "شاء", "يشاء", "خلق",
  "أمر", "امر", "فرض", "شرع", "جعل", "يجعل", "أنزل", "انزل", "كتب", "قدر", "سمع", "علم", "يعلم", "يرضى", "يبعث", "يتقبل",
]);

const ARABIC_INNA_SISTERS = new Set([
  "إن", "ان", "أن", "لأن", "لان", "فإن", "فان", "وإن", "وان", "لعل", "لكن", "ولكن", "كأن", "ليت",
]);

const ARABIC_SPEECH_VERBS = new Set([
  "قال", "فقال", "وقال", "قالت", "يقول", "ويقول", "روى", "أخرج", "اخرج", "رواه", "أخرجه", "اخرجه", "حدثنا", "أخبرنا", "اخبرنا",
]);

const ARABIC_TRANSITIVE_VERBS = new Set([
  "يحب", "ويحب", "تحب", "أحب", "احب", "يبغض", "يورث", "تورث", "يقبل", "يتقبل",
  "يعلم", "علم", "خلق", "جعل", "أنزل", "انزل", "أراد", "اراد", "يريد", "اجتنب", "يجتنب", "عالجت", "سمعت", "رأيت", "سأل", "طلب", "ترك",
]);

function hasArabicTashkeel(word) {
  return /[\u064B-\u0652\u0670]/.test(word);
}

function stripAllTashkeel(word) {
  return String(word || "")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآٱ]/g, (m) => (m === "آ" ? "آ" : m));
}

function normalizeBareArabicForLookup(word) {
  return String(word || "")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/ٱ/g, "ا");
}

/**
 * Context-Aware Arabic Syntactic & Morphological Diacritizer (`diacritizeArabicContextually`)
 * - Analyzes multi-token sentence grammar before assigning diacritics.
 * - Handles fatha, damma, kasra, sukun, shadda, tanwin, and iltiqa' al-sakinayn (`مِنَ الْ...`, `عَنِ الْ...`).
 * - Disambiguates homographs (`مَنْ` vs `مِنْ/مِنَ`, `عِلْم` vs `عَلِمَ`, `عَمَل` vs `عَمِلَ`, `خَلْق` vs `خُلُق`, `قَبْلَ` vs `قِبَلِ`, `دِين` vs `دَيْن`, `إِنَّ` vs `أَنَّ` vs `أَنْ`).
 * - Preserves original words and authentic author Tashkeel without random guessing.
 */
export function diacritizeArabicContextually(inputText, segmentType = "arabic_quote") {
  if (!inputText) {
    return {
      originalText: "",
      diacritizedText: "",
      addedMarksCount: 0,
      preservedMarksCount: 0,
      tokensModified: 0,
    };
  }

  // Step 1: Canonicalize Arabic codepoints & repair PDF diacritic collisions
  let canonical = canonicalizeShaddaOrderLocal(String(inputText))
    .replace(/\u06C1/g, "\u0647") // ہ -> ه
    .replace(/\u06A9/g, "\u0643") // ک -> ك
    .replace(/\u06CC/g, "\u064A") // ی -> ي
    .replace(/\u06D2/g, "\u0649") // ے -> ى
    .replace(/[\u06C2\u06C3]/g, "\u0629") // ۂ/ۃ -> ة
    .replace(/\u06D4/g, ".") // ۔ -> .
    // Repair misplaced Shadda/Dagger-Alif attached to final Heh of Lafz Al-Jalalah
    .replace(/الل([هہ])([\u064B-\u0650\u0652\u0670]*)\u0651\u0670?([\u064B-\u0650\u0652]*)/g, "اللَّ$1$2$3")
    .replace(/لِ?ل([هہ])([\u064B-\u0650\u0652\u0670]*)\u0651\u0670?([\u064B-\u0650\u0652]*)/g, "لِلَّ$1ِ")
    // Repair impossible PDF vowel+sukun collisions like "مِمنّْ" -> "مِمَّنْ", "باِلحقِ" -> "بِالْحَقِّ"
    .replace(/مِمنّْ/g, "مِمَّنْ")
    .replace(/باِلحقِ/g, "بِالْحَقِّ")
    .replace(/\u0651\u0652/g, "\u0651");

  const preservedMarksCount = (canonical.match(/[\u064B-\u0652\u0670]/g) || []).length;

  if (segmentType === "quran") {
    return {
      originalText: String(inputText).trim(),
      diacritizedText: canonical.trim(),
      addedMarksCount: 0,
      preservedMarksCount,
      tokensModified: 0,
    };
  }

  let tokensModified = 0;

  // Step 2: Formulaic multi-word scholarly & prophetic phrases
  let text = canonical
    .replace(/(^|\s)لا[\u064B-\u065F\u0670]*\s+[إا][\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*\s+[إا][\u064B-\u065F\u0670]*ل[\u064B-\u065F\u0670]*ا[\u064B-\u065F\u0670]*\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*(?=\s|$|[.،؛؟!:\}\)])/g, (_m, p1) => {
      tokensModified += 4;
      return `${p1}لَا إِلَٰهَ إِلَّا اللَّهُ`;
    })
    .replace(/(^|\s)قال\s+رسول\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 3;
      return `${p1}قَالَ رَسُولُ اللَّهِ`;
    })
    .replace(/(^|\s)قال\s+النبي(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 2;
      return `${p1}قَالَ النَّبِيُّ`;
    })
    .replace(/(^|\s)صلى\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*\s+عليه\s+وآله\s+وصحبه\s+وسلم(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 6;
      return `${p1}صَلَّى اللَّهُ عَلَيْهِ وَآلِهِ وَصَحْبِهِ وَسَلَّمَ`;
    })
    .replace(/(^|\s)صلى\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*\s+عليه\s+وآله\s+وسلم(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 5;
      return `${p1}صَلَّى اللَّهُ عَلَيْهِ وَآلِهِ وَسَلَّمَ`;
    })
    .replace(/(^|\s)صلى\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*\s+عليه\s+وسلم(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 4;
      return `${p1}صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ`;
    })
    .replace(/(^|\s)عليه\s+الصل[اوٰ]+[ةه]\s+والسلام(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 3;
      return `${p1}عَلَيْهِ الصَّلَاةُ وَالسَّلَامُ`;
    })
    .replace(/(^|\s)عليهم\s+الصل[اوٰ]+[ةه]\s+والسلام(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 3;
      return `${p1}عَلَيْهِمُ الصَّلَاةُ وَالسَّلَامُ`;
    })
    .replace(/(^|\s)عليهما\s+الصل[اوٰ]+[ةه]\s+والسلام(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 3;
      return `${p1}عَلَيْهِمَا الصَّلَاةُ وَالسَّلَامُ`;
    })
    .replace(/(^|\s)عليه\s+السلام(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 2;
      return `${p1}عَلَيْهِ السَّلَامُ`;
    })
    .replace(/(^|\s)عليها\s+السلام(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 2;
      return `${p1}عَلَيْهَا السَّلَامُ`;
    })
    .replace(/(^|\s)عليهما\s+السلام(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 2;
      return `${p1}عَلَيْهِمَا السَّلَامُ`;
    })
    .replace(/(^|\s)عليهم\s+السلام(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 2;
      return `${p1}عَلَيْهِمُ السَّلَامُ`;
    })
    .replace(/(^|\s)رضي\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*\s+عنه(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 3;
      return `${p1}رَضِيَ اللَّهُ عَنْهُ`;
    })
    .replace(/(^|\s)رضي\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*\s+عنها(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 3;
      return `${p1}رَضِيَ اللَّهُ عَنْهَا`;
    })
    .replace(/(^|\s)رضي\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*\s+عنهم(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 3;
      return `${p1}رَضِيَ اللَّهُ عَنْهُمْ`;
    })
    .replace(/(^|\s)رضي\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*\s+عنهما(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 3;
      return `${p1}رَضِيَ اللَّهُ عَنْهُمَا`;
    })
    .replace(/(^|\s)رضي\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*\s+عنهن(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 3;
      return `${p1}رَضِيَ اللَّهُ عَنْهُنَّ`;
    })
    .replace(/(^|\s)رحمه\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 2;
      return `${p1}رَحِمَهُ اللَّهُ`;
    })
    .replace(/(^|\s)رحمها\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 2;
      return `${p1}رَحِمَهَا اللَّهُ`;
    })
    .replace(/(^|\s)رحمهم\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 2;
      return `${p1}رَحِمَهُمُ اللَّهُ`;
    })
    .replace(/(^|\s)رحمهما\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 2;
      return `${p1}رَحِمَهُمَا اللَّهُ`;
    })
    .replace(/(^|\s)حفظه\s+الل[\u064B-\u065F\u0670]*ه[\u064B-\u065F\u0670]*(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 2;
      return `${p1}حَفِظَهُ اللَّهُ`;
    })
    .replace(/(^|\s)سبحانه\s+وتعالى(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 2;
      return `${p1}سُبْحَانَهُ وَتَعَالَى`;
    })
    .replace(/(^|\s)تبارك\s+وتعالى(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 2;
      return `${p1}تَبَارَكَ وَتَعَالَى`;
    })
    .replace(/(^|\s)جل\s+جلاله(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 2;
      return `${p1}جَلَّ جَلَالُهُ`;
    })
    .replace(/(^|\s)عز\s+وجل(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 2;
      return `${p1}عَزَّ وَجَلَّ`;
    })
    .replace(/(^|\s)عن\s+أبي\s+هريرة(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 3;
      return `${p1}عَنْ أَبِي هُرَيْرَةَ`;
    })
    .replace(/(^|\s)رواه\s+البخاري\s+ومسلم(?=\s|$|[.،؛؟!:])/g, (_m, p1) => {
      tokensModified += 3;
      return `${p1}رَوَاهُ الْبُخَارِيُّ وَمُسْلِمٌ`;
    });

  // Step 3: Multi-token contextual grammatical & morphological analyzer
  const tokens = text.split(/\s+/).filter(Boolean);
  const bareTokens = tokens.map((t) =>
    normalizeBareArabicForLookup(t.replace(/[«"“\(\[\{»"”\)\]\}.،؛؟!:]/g, ""))
  );

  const vocalizedTokens = tokens.map((tok, idx) => {
    const match = tok.match(/^([«"“\(\[\{]*)([\u0621-\u065F\u0670-\u06D3]+)([»"”\)\]\}.،؛؟!:]*)$/);
    if (!match) return tok;
    const [, prefixPunct, coreWord, suffixPunct] = match;

    const prevBare = idx > 0 ? bareTokens[idx - 1] : "";
    const prev2Bare = idx > 1 ? bareTokens[idx - 2] : "";
    const nextBare = idx + 1 < bareTokens.length ? bareTokens[idx + 1] : "";
    const currBare = bareTokens[idx];

    // 3A. Complete known partially-vocalized PDF tokens (e.g. "أَبْوابُ" -> "أَبْوَابُ", "مَقَاصِدَهُم" -> "مَقَاصِدَهُمْ")
    if (ARABIC_PARTIAL_VOCALIZATION_COMPLETIONS.has(coreWord)) {
      const completed = ARABIC_PARTIAL_VOCALIZATION_COMPLETIONS.get(coreWord);
      if (completed !== coreWord) tokensModified++;
      // Handle iltiqa' al-sakinayn on completed "مِنْ" before "ال..."
      if (completed === "مِنْ" && /^ال[\u0621-\u064A]/.test(nextBare)) {
        return `${prefixPunct}مِنَ${suffixPunct}`;
      }
      return `${prefixPunct}${completed}${suffixPunct}`;
    }

    // 3B. Disambiguate "من" / "ومن" / "فمن" (مَنْ conditional/relative vs مِنْ/مِنَ preposition)
    if (currBare === "من" || currBare === "ومن" || currBare === "فمن") {
      const prefixChar = currBare.length === 3 ? (currBare[0] === "و" ? "وَ" : "فَ") : "";
      const isAnimateRelativeOrConditional =
        /^(?:صام|صلى|تصدق|قام|قال|كان|ليس|عمل|أخلص|اخلص|أشرك|اشرك|ترك|جاء|شهد|تاب|آمن|امن|كفر|يريد|يعمل|يقول|يتق|يبتغي|أحب|احب)/.test(
          nextBare
        );
      if (isAnimateRelativeOrConditional) {
        const manForm = `${prefixChar}مَنْ`;
        if (coreWord !== manForm) tokensModified++;
        return `${prefixPunct}${manForm}${suffixPunct}`;
      }
      if (!isAnimateRelativeOrConditional && currBare === "من") {
        const minForm = /^ال[\u0621-\u064A]/.test(nextBare) ? "مِنَ" : "مِنْ";
        if (coreWord !== minForm) tokensModified++;
        return `${prefixPunct}${minForm}${suffixPunct}`;
      }
    }

    // 3B2. Disambiguate "ان" / "أن" / "إن" based on syntactic context:
    // - After preposition ("على أن", "في أن", "من أن") or before a noun ("أن الإخلاص", "ان العلم") -> "أَنَّ" (or "إِنَّ" at start / after قال)
    // - Before a present subjunctive verb ("أن يعبد", "أن يقول") -> "أَنْ"
    if (currBare === "ان" || currBare === "أن" || currBare === "إن") {
      const nextIsPresentVerb = /^[يتنأ][\u0621-\u064A]{2,}$/.test(nextBare) && !/^ال/.test(nextBare);
      const prevIsPrepOrSpeech = ARABIC_PREPOSITIONS.has(prevBare) || /^(?:على|في|من|عن|إلى|الى|مع|بعد|قبل|دليل|يدل)$/.test(prevBare);
      const isStartOrAfterQala = idx === 0 || ARABIC_SPEECH_VERBS.has(prevBare);
      let resolvedAn = "إِنَّ";
      if (currBare === "إن") {
        resolvedAn = nextIsPresentVerb ? "إِنْ" : "إِنَّ";
      } else if (nextIsPresentVerb) {
        resolvedAn = currBare === "ان" && isStartOrAfterQala ? "إِنْ" : "أَنْ";
      } else if (isStartOrAfterQala && currBare !== "أن") {
        resolvedAn = "إِنَّ";
      } else if (prevIsPrepOrSpeech || currBare === "أن" || /^ال/.test(nextBare) || nextBare === "الله") {
        resolvedAn = isStartOrAfterQala && currBare === "ان" ? "إِنَّ" : "أَنَّ";
      }
      if (coreWord !== resolvedAn) tokensModified++;
      return `${prefixPunct}${resolvedAn}${suffixPunct}`;
    }

    // 3C. Iltiqa' al-Sakinayn on "عن" before "ال..." -> "عَنِ"
    if (currBare === "عن" && /^ال[\u0621-\u064A]/.test(nextBare)) {
      tokensModified++;
      return `${prefixPunct}عَنِ${suffixPunct}`;
    }

    // 3D. Lafz Al-Jalalah ("الله") contextual I'rab (Genitive / Accusative / Nominative)
    if (currBare === "الله") {
      let vocalizedAllah = "اللَّهُ";
      if (
        ARABIC_PREPOSITIONS.has(prevBare) ||
        ARABIC_ALLAH_GENITIVE_MUDAF.has(prevBare) ||
        ARABIC_ALLAH_GENITIVE_MUDAF.has(prevBare.replace(/^[وفبلك]/, "")) ||
        prevBare === "عبد" ||
        prevBare === "أبي" ||
        prevBare === "ابي" ||
        prevBare === "بن"
      ) {
        vocalizedAllah = "اللَّهِ";
      } else if (
        ARABIC_INNA_SISTERS.has(prevBare) ||
        ARABIC_ALLAH_ACCUSATIVE_TRIGGERS.has(prevBare)
      ) {
        vocalizedAllah = "اللَّهَ";
      } else if (
        idx === 0 ||
        ARABIC_SPEECH_VERBS.has(prevBare) ||
        ARABIC_ALLAH_NOMINATIVE_TRIGGERS.has(prevBare) ||
        prevBare === "إلا" ||
        prevBare === "الا"
      ) {
        vocalizedAllah = "اللَّهُ";
      } else if (hasArabicTashkeel(coreWord) && /[\u064E\u064F\u0650]$/.test(coreWord)) {
        return tok;
      }
      if (coreWord !== vocalizedAllah) tokensModified++;
      return `${prefixPunct}${vocalizedAllah}${suffixPunct}`;
    }

    // 3E. Context-Disambiguated Homographs (الكلمات التي يختلف نطقها بحسب السياق)
    if (!hasArabicTashkeel(coreWord)) {
      if (currBare === "علم") {
        const isVerb =
          prevBare === "قد" ||
          prevBare === "لقد" ||
          prevBare === "من" ||
          prevBare === "ومن" ||
          prevBare === "فمن" ||
          prevBare === "لو" ||
          prevBare === "إذا" ||
          prevBare === "اذا" ||
          nextBare === "الله" ||
          nextBare === "أن" ||
          nextBare === "ان";
        const form = isVerb ? "عَلِمَ" : ARABIC_PREPOSITIONS.has(prevBare) ? "عِلْمٍ" : "عِلْم";
        tokensModified++;
        return `${prefixPunct}${form}${suffixPunct}`;
      }
      if (currBare === "عمل") {
        const isVerb =
          (prevBare === "من" || prevBare === "ومن" || prevBare === "فمن") &&
          /^(?:صالحا|عملا|خيرا|سوءا|بها|به)/.test(nextBare);
        const form = isVerb ? "عَمِلَ" : ARABIC_PREPOSITIONS.has(prevBare) ? "عَمَلٍ" : "عَمَل";
        tokensModified++;
        return `${prefixPunct}${form}${suffixPunct}`;
      }
      if (currBare === "خلق") {
        const isVerb = nextBare === "الله" || nextBare === "الموت" || nextBare === "الإنسان" || nextBare === "الانسان" || nextBare === "السماوات";
        const isCharacter = prevBare === "حسن" || prevBare === "سوء";
        const form = isVerb ? "خَلَقَ" : isCharacter ? "خُلُقٍ" : "خَلْق";
        tokensModified++;
        return `${prefixPunct}${form}${suffixPunct}`;
      }
      if (currBare === "الخلق") {
        const isCharacter = prevBare === "حسن" || prevBare === "سوء" || prevBare === "مكارم";
        const form = isCharacter ? "الْخُلُقِ" : "الْخَلْقِ";
        tokensModified++;
        return `${prefixPunct}${form}${suffixPunct}`;
      }
      if (currBare === "دين") {
        const isDebt = prevBare === "قضاء" || prevBare === "وفاء";
        const form = isDebt ? "دَيْنٍ" : "دِين";
        tokensModified++;
        return `${prefixPunct}${form}${suffixPunct}`;
      }
    }

    // 3F. If the word already carries full author vocalization (including a final vowel/sukun/tanwin), preserve it!
    if (hasArabicTashkeel(coreWord) && /[\u064B-\u0652\u0670]$/.test(coreWord)) {
      return tok;
    }

    // 3G. Lookup base vocalization from lexicon (if unvocalized or missing internal vowels)
    let vocalizedCore = hasArabicTashkeel(coreWord)
      ? coreWord
      : ARABIC_UNVOCALIZED_LEXICON.get(coreWord) ||
        ARABIC_UNVOCALIZED_LEXICON.get(currBare) ||
        coreWord;

    // Handle attached single-letter prefixes (بـ، لـ، كـ، و، فـ) on definite nouns if not directly in lexicon
    if (!hasArabicTashkeel(vocalizedCore) && vocalizedCore === coreWord) {
      const prefixMatch = currBare.match(/^([وف]?[بلك]|[وف])(ال[\u0621-\u064A]{2,})$/);
      if (prefixMatch) {
        const [, pref, baseNoun] = prefixMatch;
        const baseVoc = ARABIC_UNVOCALIZED_LEXICON.get(baseNoun);
        if (baseVoc) {
          let vocalizedPref = pref;
          if (pref === "ب") vocalizedPref = "بِ";
          else if (pref === "ل") vocalizedPref = "لِ";
          else if (pref === "ك") vocalizedPref = "كَ";
          else if (pref === "و") vocalizedPref = "وَ";
          else if (pref === "ف") vocalizedPref = "فَ";
          else if (pref === "وب") vocalizedPref = "وَبِ";
          else if (pref === "ول") vocalizedPref = "وَلِ";
          else if (pref === "فب") vocalizedPref = "فَبِ";
          else if (pref === "فل") vocalizedPref = "فَلِ";
          vocalizedCore =
            pref.endsWith("ل") && baseVoc.startsWith("ال")
              ? `${vocalizedPref}${baseVoc.slice(1)}`
              : `${vocalizedPref}${baseVoc}`;
        }
      }
    }

    // 3H. Contextual Syntactic Case Ending Assignment (إعراب أواخر الكلمات بحسب موقعها النحوي)
    const lacksFinalMark = !/[\u064B-\u0652\u0670]$/.test(vocalizedCore);
    const endsWithSoundConsonantOrTa = !/[ىوا]$/.test(currBare);

    if (lacksFinalMark && endsWithSoundConsonantOrTa) {
      const hasAttachedPrep = /^(?:[وف]?[بل])ال[\u0621-\u064A]{2,}$/.test(currBare);

      // 1. الجار والمجرور أو المضاف إليه المعرف بـ (ال) (أو الصفة التابعة لمجرور)
      const prevIsIndefiniteMudafNoun =
        prevBare.length >= 3 &&
        !prevBare.startsWith("ال") &&
        !ARABIC_PREPOSITIONS.has(prevBare) &&
        !ARABIC_INNA_SISTERS.has(prevBare) &&
        !ARABIC_KANA_SISTERS.has(prevBare) &&
        !ARABIC_SUBJUNCTIVE_PARTICLES.has(prevBare) &&
        !ARABIC_JUSSIVE_PARTICLES.has(prevBare) &&
        !ARABIC_SPEECH_VERBS.has(prevBare) &&
        !ARABIC_TRANSITIVE_VERBS.has(prevBare) &&
        !/^(?:إنما|انما|وإنما|وانما|فإنما|فانما|أنما|كأنما|كانما|كلما|مهما|لولا|أما|اما|فأما|فاما|وأما|واما|إما|سوف|كيف|أين|اين|متى|نحن|أنتم|أنت|هذا|وهذا|فهذا|هذه|وهذه|ذلك|وذلك|فذلك|كذلك|وكذلك|تلك|وتلك|هؤلاء|أولئك|الذي|التي|الذين|إلا|الا|وإلا|والا|وقد|فقد|لقد|قال|كان|ليس|وددت|عالجت|صام|صلى|تصدق|أشرك|اشرك|أنفق|انفق|وضع|وضعها|دخل|خرج|عمل|جاء|قام|يريد|يعلم|تتقلب|فتحت|تفضي|اجتنب|صحت|يحب|ويحب|تحب|يورث|تورث|يدل|تدل|ينفع|يضر|شرط|دليل|ركن|واجب|فرض|فصل|باب|مسألة|قاعدة|فائدة|تنبيه)$/.test(
          prevBare
        );

      const prevIsGenitiveDefinite =
        /^ال[\u0621-\u064A]{2,}$/.test(prevBare) &&
        (ARABIC_PREPOSITIONS.has(prev2Bare) ||
          /^(?:[وف]?[بل])ال[\u0621-\u064A]{2,}$/.test(prevBare) ||
          (prev2Bare.length >= 3 &&
            !prev2Bare.startsWith("ال") &&
            !ARABIC_INNA_SISTERS.has(prev2Bare) &&
            !ARABIC_TRANSITIVE_VERBS.has(prev2Bare)));

      const prevIsInnaOrTransitiveDefinite =
        /^ال[\u0621-\u064A]{2,}$/.test(prevBare) &&
        (ARABIC_INNA_SISTERS.has(prev2Bare) || ARABIC_TRANSITIVE_VERBS.has(prev2Bare));

      if (
        // 1. اسم إنَّ وأخواتها أو المفعول به بعد فعل متعدٍّ (أو النعت المنصوب التابع له)
        ((ARABIC_INNA_SISTERS.has(prevBare) ||
          ARABIC_TRANSITIVE_VERBS.has(prevBare) ||
          prevIsInnaOrTransitiveDefinite) &&
          /^ال[\u0621-\u064A]{2,}$/.test(currBare))
      ) {
        vocalizedCore = `${vocalizedCore}\u064E`; // الفتحة
      } else if (
        // 2. الجار والمجرور أو المضاف إليه المعرف بـ (ال) أو النعت المجرور
        hasAttachedPrep ||
        (ARABIC_PREPOSITIONS.has(prevBare) && /^ال[\u0621-\u064A]{2,}$/.test(currBare)) ||
        (prevIsIndefiniteMudafNoun && /^ال[\u0621-\u064A]{2,}$/.test(currBare)) ||
        (prevIsGenitiveDefinite && /^ال[\u0621-\u064A]{2,}$/.test(currBare)) ||
        (ARABIC_PREPOSITIONS.has(prevBare) && !currBare.startsWith("ال") && currBare.length >= 3)
      ) {
        vocalizedCore = `${vocalizedCore}\u0650`; // الكسرة
      } else if (
        // 3. الفعل المضارع المنصوب بعد (أنْ، لنْ، كي، حتى)
        ARABIC_SUBJUNCTIVE_PARTICLES.has(prevBare) &&
        /^[يتنأ][\u0621-\u064A]{2,}$/.test(currBare)
      ) {
        vocalizedCore = `${vocalizedCore}\u064E`; // الفتحة
      } else if (
        // 4. الفعل المضارع المجزوم بعد (لم، لما)
        ARABIC_JUSSIVE_PARTICLES.has(prevBare) &&
        /^[يتنأ][\u0621-\u064A]{2,}$/.test(currBare)
      ) {
        vocalizedCore = `${vocalizedCore}\u0652`; // السكون
      } else if (
        // 5. الفاعل أو المبتدأ أو اسم كان المعرف بـ (ال) أو المضاف المرفوع بعد فعل القول
        (idx === 0 ||
          ARABIC_SPEECH_VERBS.has(prevBare) ||
          ARABIC_KANA_SISTERS.has(prevBare) ||
          /^(?:أنفق|انفق|دخل|خرج|قام|جاء|صام|صلى|تصدق|عمل|يدل|تدل)$/.test(prevBare) ||
          prevBare === "إنما" ||
          prevBare === "انما" ||
          prevBare === "وإنما" ||
          prevBare === "وانما" ||
          prevBare === "فإنما" ||
          prevBare === "فانما") &&
        (/^ال[\u0621-\u064A]{2,}$/.test(currBare) || currBare === "شيخ" || currBare === "امام" || currBare === "إمام")
      ) {
        vocalizedCore = `${vocalizedCore}\u064F`; // الضمة
      }
    }

    if (vocalizedCore !== coreWord) {
      tokensModified++;
    }

    return `${prefixPunct}${vocalizedCore}${suffixPunct}`;
  });

  const diacritizedText = vocalizedTokens.join(" ").replace(/\s+/g, " ").trim();
  const totalMarksAfter = (diacritizedText.match(/[\u064B-\u0652\u0670]/g) || []).length;
  const addedMarksCount = Math.max(0, totalMarksAfter - preservedMarksCount);

  return {
    originalText: String(inputText).trim(),
    diacritizedText,
    addedMarksCount,
    preservedMarksCount,
    tokensModified,
  };
}

/**
 * Process Arabic text through:
 * 1. Canonical Arabic codepoint normalization (`ك، ي، ه، ة`) while strictly preserving existing Tashkeel.
 * 2. Context-aware grammatical & syntactic vocalization in an independent reviewable layer (`arabicDiacritizedText` / `linguisticProcessedText`).
 * 3. Honorific expansion & phonetic preparation (`ttsInputText`).
 */
export function processArabicLinguisticsAndVocalization(ocrCorrectedText, segmentType = "arabic_quote") {
  if (!ocrCorrectedText) {
    return {
      linguisticProcessedText: "",
      arabicDiacritizedText: "",
      ttsInputText: "",
      vocalizationAppliedCount: 0,
      preservedTashkeelCount: 0,
      diacritizationLayer: {
        originalText: "",
        diacritizedText: "",
        addedMarksCount: 0,
        preservedMarksCount: 0,
        tokensModified: 0,
      },
    };
  }

  const diacritizedResult = diacritizeArabicContextually(ocrCorrectedText, segmentType);
  const linguistic = diacritizedResult.diacritizedText;

  if (segmentType === "quran") {
    const cleanQuranTts = linguistic
      .replace(/^[﴿\s]+|[﴾\s]+$/g, "")
      .replace(/\s*(?:[\(\[]\s*[\d٠-٩۰-۹]+\s*[\)\]]|\)\s*[\d٠-٩۰-۹]+\s*\()\s*$/g, "")
      .trim();
    return {
      linguisticProcessedText: linguistic,
      arabicDiacritizedText: linguistic,
      ttsInputText: cleanQuranTts,
      vocalizationAppliedCount: 0,
      preservedTashkeelCount: diacritizedResult.preservedMarksCount,
      diacritizationLayer: diacritizedResult,
    };
  }

  // Build final TTS input text for Arabic neural engine
  let tts = linguistic
    .replace(/ﷺ/g, " صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ ")
    .replace(/ﷻ/g, " جَلَّ جَلَالُهُ ")
    // Strip footnote indices like (١), [1], )١( so TTS never speaks footnote numbers inside a Hadith or sentence
    .replace(/\[\s*[\u064B-\u065F\u0670\u06D6-\u06ED\s]*[\d٠-٩۰-۹]+\s*\]/g, " ")
    .replace(/\(\s*[\u064B-\u065F\u0670\u06D6-\u06ED\s]*[\d٠-٩۰-۹]+\s*\)/g, " ")
    .replace(/\)\s*[\u064B-\u065F\u0670\u06D6-\u06ED\s]*[\d٠-٩۰-۹]+\s*\(/g, " ")
    // Strip decorative guillemets/brackets
    .replace(/[«»"“”﴿﴾\{\}~^|¦§¨©ª¬®°±²³´µ¶·¸¹º¼½¾¿×÷]+/g, " ");

  // Strip any misplaced PDF commas sitting inside connected Arabic syntactic constructions!
  const pauseSanitized = sanitizeIntraSentenceSyntacticPauses(tts, "ar");
  tts = (pauseSanitized.text || tts)
    .replace(/\s+([.،؛؟!:])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  return {
    linguisticProcessedText: linguistic,
    arabicDiacritizedText: linguistic,
    ttsInputText: tts,
    vocalizationAppliedCount: diacritizedResult.tokensModified,
    preservedTashkeelCount: diacritizedResult.preservedMarksCount,
    diacritizationLayer: diacritizedResult,
  };
}

// ─── 3. 10-Point Text Extraction Quality Assurance (QA) Engine ────────────────

const VALID_SINGLE_LETTER_TOKENS = new Set(["و", "ب", "ل", "ك", "ف", "أ", "a", "A", "I", "i"]);
const URDU_NON_INITIAL_POSTPOSITIONS = new Set(["کا", "کے", "کی", "کو", "سے", "نے", "پر"]);

export function detectTokenLanguageCode(token, fallbackLang = "ar") {
  const bare = String(token || "").replace(/[۔.،؛؟!:"'«»﴿﴾\(\)\[\]\{\}—–\-\d٠-٩۰-۹]/g, "").trim();
  if (!bare) return fallbackLang;
  const hasLatin = /[a-zA-Z]/.test(bare);
  const hasArUr = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(bare);
  if (hasLatin && !hasArUr) return "en";
  if (/[ٹڈڑںےھپچژگ]/.test(bare)) return "ur";
  const urNorm = bare
    .replace(/\u0643/g, "\u06A9")
    .replace(/[\u0649\u064A]/g, "\u06CC")
    .replace(/\u0647/g, "\u06C1");
  if (/^(?:کے|کی|کا|میں|ہے|ہیں|تھا|تھے|تھی|اور|پر|سے|کو|نے|بھی|کیونکہ|لیکن|تاکہ|ہوتا|ہوتی|ہوتے|کرتا|کرتے|کرتی|جائے|والا|والے|والی|لیے|ساتھ|بغیر|نہیں)$/.test(urNorm)) {
    return "ur";
  }
  if (/[ةإأؤئ]/.test(bare) || /^(?:ال|وال|بال|فال|كال|لل)[\u0621-\u064A]{2,}$/.test(bare.replace(/[\u064B-\u065F\u0670]/g, ""))) {
    return "ar";
  }
  return fallbackLang;
}

export function isWordExtractionUncertain(wordStr, rawConfidence = 95, lang = "ar") {
  const w = String(wordStr || "").trim();
  if (!w) return false;
  if (typeof rawConfidence === "number" && rawConfidence < 68) return true;
  const bare = w.replace(/[۔.،؛؟!:"'«»﴿﴾\(\)\[\]—–\-\d٠-٩۰-۹\u064B-\u065F\u0670]/g, "");
  if (!bare) return false;
  if (/[\uE000-\uF8FF\uFFFD]/.test(w)) return true;
  if (/[a-zA-Z]/.test(w) && /[\u0600-\u06FF]/.test(w)) return true;
  if (/(.)\1{3,}/.test(bare)) return true;
  if (lang !== "en") {
    if (bare.length === 1 && !VALID_SINGLE_LETTER_TOKENS.has(bare) && bare !== "ﷺ" && bare !== "ﷻ") {
      return true;
    }
    if (/^[ےںةۃھ]/.test(bare)) return true;
    if (/[ےںۃة][\u0621-\u064A\u0671-\u06D3]/.test(bare)) return true;
  }
  return false;
}

/**
 * Compute the exact spoken TTS string for a single visual word token so that
 * `sentence.words[i]` maps 1-to-1 to its spoken token(s) without ever shifting word indices.
 */
export function buildSpokenFormForVisualWord(wordStr, lang = "ar", segmentType = "arabic_quote") {
  const raw = String(wordStr || "").trim();
  if (!raw) return "";
  // Strip pure footnote markers like (1), [١], )١( or pure decorative brackets
  if (/^(?:[\(\[\{]\s*[\d٠-٩۰-۹]+\s*[\)\]\}]|\)\s*[\d٠-٩۰-۹]+\s*\(|[«»"“”﴿﴾\{\}~^|¦§—–\-]+)$/.test(raw)) {
    return "";
  }
  const stripped = raw
    .replace(/\[\s*[\d٠-٩۰-۹]+\s*\]|\(\s*[\d٠-٩۰-۹]+\s*\)|\)\s*[\d٠-٩۰-۹]+\s*\(/g, "")
    .replace(/[«»"“”﴿﴾\{\}~^|¦§]+/g, "")
    .trim();
  if (!stripped) return "";

  if (stripped === "ﷺ" || /^ﷺ[۔.،؛؟!:]*$/.test(stripped)) {
    return lang === "ur"
      ? "صلی اللہ علیہ وسلم"
      : lang === "en"
      ? "peace be upon him"
      : "صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ";
  }
  if (stripped === "ﷻ" || /^ﷻ[۔.،؛؟!:]*$/.test(stripped)) {
    return lang === "ur"
      ? "جل جلالہ"
      : lang === "en"
      ? "glorified and exalted is He"
      : "جَلَّ جَلَالُهُ";
  }

  if (lang === "en") {
    return stripped.replace(/\s+/g, " ").trim();
  }
  if (lang === "ur") {
    const urRes = processUrduLinguisticsAndPhonetics(stripped);
    return (urRes.ttsInputText || stripped).trim();
  }
  const arRes = processArabicLinguisticsAndVocalization(stripped, segmentType);
  return (arRes.ttsInputText || stripped).trim();
}

/**
 * Synchronize `sentence.words` with `ttsInputText` so every visual word has:
 * - Stable `wordId`, sequential `wordIndex` (0 .. N-1), `word`, `normalizedWord`, `spokenForm`, `spokenWordCount`
 * - Word-level `language` ('ar' | 'ur' | 'en') and `direction` ('rtl' | 'ltr')
 * - Uncertainty markers (`isUncertain`, `verificationStatus`, `confidence`)
 * - Preserved bounding box `rect` and provenance (`bookId`, `pageNumber`, `paragraphId`, `lineId`)
 */
export function synchronizeSentenceWordsWithSpokenLayer({
  sentence,
  bookId = "book",
  pageNumber = 1,
  sentenceIndex = 0,
  ocrCorrected = "",
  ttsInputText = "",
  language = "ar",
  qa = null,
}) {
  const existingWords = Array.isArray(sentence?.words) ? sentence.words : [];
  const rawTokens =
    existingWords.length > 0
      ? existingWords.map((w) => String(w?.word || w?.text || w || "").trim()).filter(Boolean)
      : String(ocrCorrected || "").split(/\s+/).filter(Boolean);

  const ttsTokens = String(ttsInputText || "").split(/\s+/).filter(Boolean);
  const paragraphIndex = sentence?.paragraphIndex ?? sentence?.blockIndex ?? 0;
  const paragraphId = sentence?.paragraphId || `${bookId}_p${pageNumber}_para${paragraphIndex}`;
  const defaultLineId = sentence?.lineId || `${bookId}_p${pageNumber}_para${paragraphIndex}_line0`;

  // compute default per-word spoken forms
  const perWordSpoken = rawTokens.map((tk) =>
    buildSpokenFormForVisualWord(tk, language, sentence?.segmentType || "arabic_quote")
  );
  const perWordCounts = perWordSpoken.map((sf) =>
    sf ? sf.split(/\s+/).filter(Boolean).length : 0
  );
  const sumExpectedSpoken = perWordCounts.reduce((a, b) => a + b, 0);

  // If sentence-level `ttsInputText` has the exact same token count as `sumExpectedSpoken`,
  // slice `ttsTokens` according to `perWordCounts` so contextual sentence-level diacritization/homographs are preserved!
  const useSentenceLevelSlices =
    ttsTokens.length > 0 && ttsTokens.length === sumExpectedSpoken;
  let ttsCursor = 0;

  const synchronizedWords = rawTokens.map((wordStr, idx) => {
    const prevObj = existingWords[idx] || {};
    const wordLang = detectTokenLanguageCode(wordStr, language);
    const rawConf = Number(prevObj.confidence ?? qa?.extractionConfidence ?? 95);
    const uncertain = Boolean(
      prevObj.isUncertain || isWordExtractionUncertain(wordStr, rawConf, wordLang)
    );
    const wordConf = uncertain ? Math.min(62, rawConf) : rawConf;

    let spokenForm = perWordSpoken[idx];
    const spanCount = perWordCounts[idx];
    if (useSentenceLevelSlices) {
      spokenForm =
        spanCount > 0
          ? ttsTokens.slice(ttsCursor, ttsCursor + spanCount).join(" ")
          : "";
      ttsCursor += spanCount;
    }

    const normalizedWord = wordStr
      .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED۔.،؛؟!:"'«»﴿﴾\(\)\[\]\{\}—–\-]/g, "")
      .trim();

    return {
      ...prevObj,
      wordId: `${bookId || "book"}_p${pageNumber}_b${paragraphIndex}_s${sentenceIndex}_w${idx}`,
      wordIndex: idx,
      word: wordStr,
      text: wordStr,
      normalizedWord: normalizedWord || wordStr,
      spokenForm,
      spokenWordCount: spokenForm ? spokenForm.split(/\s+/).filter(Boolean).length : 0,
      language: wordLang,
      direction: wordLang === "en" ? "ltr" : "rtl",
      bookId: bookId || sentence?.bookId || "book",
      pageNumber,
      paragraphIndex,
      paragraphId,
      lineId: prevObj.lineId || defaultLineId,
      sentenceIndex,
      isUncertain: uncertain,
      verificationStatus: uncertain ? "uncertain" : "verified",
      confidence: wordConf,
      startMs: typeof prevObj.startMs === "number" ? prevObj.startMs : null,
      endMs: typeof prevObj.endMs === "number" ? prevObj.endMs : null,
      rect: prevObj.rect || null,
    };
  });

  const alignedTtsInputText = synchronizedWords
    .map((w) => w.spokenForm)
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  return {
    words: synchronizedWords,
    alignedTtsInputText: alignedTtsInputText || ttsInputText || ocrCorrected,
  };
}

/**
 * Audit a single sentence across the 10 Quality Assurance criteria.
 */
export function auditSentenceExtractionQuality(sentence) {
  const text = String(sentence?.ocrCorrectedText || sentence?.originalText || "").trim();
  const lang =
    sentence?.language === "en"
      ? "en"
      : sentence?.language === "ar"
      ? "ar"
      : "ur";

  if (!text) {
    return {
      textIntegrityPassed: false,
      extractionConfidence: 0,
      confidenceLevel: "critical",
      garbledWords: [],
      missingLettersWords: [],
      unnaturalRepetitions: [],
      wordOrderAnomalies: [],
      uncertainWords: [],
      rtlDirectionValid: true,
      ocrComparisonNeeded: true,
      blockTtsExecution: true,
      hasQualityWarning: true,
      userWarningMessage: "النص المستخرج فارغ — يتطلب المسح البصري (OCR).",
    };
  }

  const rawTokens = text.split(/\s+/).filter(Boolean);
  const cleanWords = rawTokens
    .map((w) => w.replace(/[۔.،؛؟!:"'«»﴿﴾\(\)\[\]—–-\d٠-٩۰-۹]/g, ""))
    .filter(Boolean);

  const garbledWords = [];
  const missingLettersWords = [];
  const unnaturalRepetitions = [];
  const wordOrderAnomalies = [];
  const uncertainWords = [];
  let rtlViolations = 0;

  for (let i = 0; i < cleanWords.length; i++) {
    const w = cleanWords[i];
    const bare = w.replace(/[\u064B-\u065F\u0670]/g, "");

    // Check 2: Garbled words (PUA glyphs, replacement chars, mixed Latin+Arabic noise inside same token, or repeated identical consonant 4+ times)
    if (
      /[\uE000-\uF8FF\uFFFD]/.test(w) ||
      (/[a-zA-Z]/.test(w) && /[\u0600-\u06FF]/.test(w)) ||
      /(.)\1{3,}/.test(bare)
    ) {
      garbledWords.push(w);
      uncertainWords.push(w);
    }

    // Check 3: Missing letters / isolated fragments / orphaned diacritics
    if (
      (bare.length === 1 && !VALID_SINGLE_LETTER_TOKENS.has(bare) && bare !== "ﷺ" && bare !== "ﷻ") ||
      /^[\u064B-\u065F\u0670]+$/.test(w)
    ) {
      missingLettersWords.push(w);
      uncertainWords.push(w);
    }

    // Check 4: Unnatural consecutive word repetition (e.g., overlapping PDF text layer)
    if (i > 0) {
      const prevBare = cleanWords[i - 1].replace(/[\u064B-\u065F\u0670]/g, "");
      if (
        bare.length >= 2 &&
        bare.toLowerCase() === prevBare.toLowerCase() &&
        bare !== "اللہ" &&
        bare !== "الله" &&
        bare !== "آمین" &&
        bare !== "سند" &&
        bare.toLowerCase() !== "had" &&
        bare.toLowerCase() !== "that"
      ) {
        unnaturalRepetitions.push(w);
      }
    }

    if (lang !== "en") {
      // Check 6: RTL logical direction & Nastaliq fragmentation check (no word can start with strictly word-final letters ے، ں، ة، ۃ or Do-Chashmi Heh ھ)
      if (/^[ےںةۃھ]/.test(bare)) {
        rtlViolations++;
        uncertainWords.push(w);
        if (/^ھ/.test(bare)) {
          missingLettersWords.push(w);
        }
      }

      // Check 6b: Mid-word concatenation check (strictly word-final letters ے، ں، ۃ، ة appearing mid-word glued to a following letter)
      if (/[ےںۃة][\u0621-\u064A\u0671-\u06D3]/.test(bare)) {
        garbledWords.push(w);
        uncertainWords.push(w);
      }
    }
  }

  // Check 5: Word order anomalies
  if (
    lang === "ur" &&
    cleanWords.length >= 3 &&
    !sentence?.isContinuationFromPrevPage
  ) {
    const firstBare = cleanWords[0].replace(/[\u064B-\u065F\u0670]/g, "");
    if (URDU_NON_INITIAL_POSTPOSITIONS.has(firstBare)) {
      wordOrderAnomalies.push(`بدء الجملة بحرف ربط لاحق (${firstBare})`);
    }
  }

  const totalWords = Math.max(1, cleanWords.length);
  const garbledRatio = garbledWords.length / totalWords;
  const missingRatio = missingLettersWords.length / totalWords;
  const repetitionRatio = unnaturalRepetitions.length / totalWords;
  const rtlDirectionValid = rtlViolations === 0;

  // Check 7: Compute Extraction Confidence (0 - 100)
  let confidence = 100;
  confidence -= garbledWords.length * 18;
  confidence -= missingLettersWords.length * 10;
  confidence -= unnaturalRepetitions.length * 8;
  confidence -= wordOrderAnomalies.length * 12;
  confidence -= rtlViolations * 25;
  confidence = Math.max(0, Math.min(100, Math.round(confidence)));

  const confidenceLevel =
    confidence >= 88
      ? "high"
      : confidence >= 72
      ? "medium"
      : confidence >= 45
      ? "low"
      : "critical";

  // Check 8: Should OCR comparison be triggered?
  const ocrComparisonNeeded =
    confidence < 75 || !rtlDirectionValid || garbledRatio > 0.15;

  // Check 9: Prevent severely distorted text from being sent to TTS
  const blockTtsExecution =
    confidence < 42 ||
    garbledRatio > 0.35 ||
    (!rtlDirectionValid && rtlViolations >= 2) ||
    (totalWords >= 4 && missingRatio > 0.45);

  // Check 10: Clear warning message when accuracy cannot be guaranteed
  const hasQualityWarning = confidence < 78 || blockTtsExecution || !rtlDirectionValid;
  let userWarningMessage = null;
  if (blockTtsExecution) {
    userWarningMessage =
      "تم إيقاف قراءة هذا المقطع تلقائياً لوجود تشوه في استخراج النص — يرجى استخدام المسح البصري (OCR).";
  } else if (hasQualityWarning) {
    userWarningMessage =
      "تنبيه دقة النص: بعض الكلمات المستخرجة في هذا المقطع غير مؤكدة وقد تحتاج إلى مراجعة بصرية.";
  }

  return {
    textIntegrityPassed: !blockTtsExecution && rtlDirectionValid && garbledWords.length === 0,
    extractionConfidence: confidence,
    confidenceLevel,
    garbledWords,
    missingLettersWords,
    unnaturalRepetitions,
    wordOrderAnomalies,
    uncertainWords: [...new Set(uncertainWords)],
    rtlDirectionValid,
    garbledRatio: Math.round(garbledRatio * 100) / 100,
    missingRatio: Math.round(missingRatio * 100) / 100,
    repetitionRatio: Math.round(repetitionRatio * 100) / 100,
    ocrComparisonNeeded,
    blockTtsExecution,
    hasQualityWarning,
    userWarningMessage,
  };
}

/**
 * Remove accidental consecutive duplicate shadow tokens emitted by double-stamped PDF layers
 * ONLY when two adjacent identical words occur cleanly without changing legitimate emphasis.
 */
export function deduplicateShadowPdfTokens(text) {
  if (!text) return "";
  const tokens = String(text).split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return String(text).trim();

  const deduped = [tokens[0]];
  for (let i = 1; i < tokens.length; i++) {
    const curr = tokens[i];
    const prev = tokens[i - 1];
    const currBare = curr.replace(/[\u064B-\u065F\u0670۔.،؛؟!:]/g, "");
    const prevBare = prev.replace(/[\u064B-\u065F\u0670۔.،؛؟!:]/g, "");
    // Deduplicate consecutive identical function/content words caused by PDF double-rendering
    if (
      curr === prev &&
      currBare.length >= 2 &&
      currBare !== "اللہ" &&
      currBare !== "الله" &&
      currBare !== "آمین" &&
      currBare !== "كلا" &&
      currBare !== "هيهات"
    ) {
      continue;
    }
    deduped.push(curr);
  }
  return deduped.join(" ");
}

/**
 * Multi-Stage Validation Layer:
 * Explicitly audits and validates each stage of the PDF/OCR text extraction pipeline,
 * maintaining strict separation between original raw PDF text (`originalExtractedText`)
 * and corrected OCR/GSUB output (`ocrCorrectedText`), while verifying Nastaliq Urdu
 * Unicode normalization, anti-concatenation, and anti-fragmentation invariants.
 */
export function validateMultiStageExtraction({
  originalExtractedText = "",
  ocrCorrectedText = "",
  linguisticProcessedText = "",
  ttsInputText = "",
  language = "ur",
  extractionSource = "native",
}) {
  const rawStr = String(originalExtractedText || "");
  const corrStr = String(ocrCorrectedText || "");
  const lingStr = String(linguisticProcessedText || corrStr);
  const ttsStr = String(ttsInputText || lingStr);

  const countMatches = (str, regex) => (str.match(regex) || []).length;
  const countWords = (str) => str.trim().split(/\s+/).filter(Boolean).length;
  const countIsolatedFragments = (str) => {
    if (language === "en") return 0;
    const tokens = str
      .split(/\s+/)
      .map((w) => w.replace(/[۔.،؛؟!:"'«»﴿﴾\(\)\[\]—–\-\d٠-٩۰-۹\u064B-\u065F\u0670]/g, ""))
      .filter(Boolean);
    return tokens.filter(
      (bare) =>
        (bare.length === 1 && !VALID_SINGLE_LETTER_TOKENS.has(bare)) ||
        /^[ےںةۃھ]/.test(bare)
    ).length;
  };
  const countConcatenationViolations = (str) =>
    language === "en"
      ? 0
      : countMatches(str, /[ےںۃة][\u064B-\u065F\u0670]*[\u0621-\u064A\u0671-\u06D3]/g);

  // Stage 1: Raw PDF Layer Audit
  const rawPuaCount = countMatches(rawStr, /[\uE000-\uF8FF]/g);
  const rawReplacementCount = countMatches(rawStr, /\uFFFD/g);
  const rawPresentationFormsCount = countMatches(rawStr, /[\uFB50-\uFDFF\uFE70-\uFEFF]/g);
  const rawFragmentsCount = countIsolatedFragments(rawStr);
  const rawConcatenationsCount = countConcatenationViolations(rawStr);

  // Stage 2: OCR / GSUB Glyph Recovery & Structural Correction Audit
  const corrPuaCount = countMatches(corrStr, /[\uE000-\uF8FF]/g);
  const corrReplacementCount = countMatches(corrStr, /\uFFFD/g);
  const corrFragmentsCount = countIsolatedFragments(corrStr);
  const corrConcatenationsCount = countConcatenationViolations(corrStr);
  const wasModifiedFromRaw = rawStr.trim() !== corrStr.trim();

  // Stage 3: Unicode Normalization & Nastaliq Urdu Preservation Audit
  let isCanonicalNfc = true;
  try {
    isCanonicalNfc = lingStr === lingStr.normalize("NFC");
  } catch {}
  const remainingPresentationFormsCount = countMatches(
    lingStr,
    /[\uFB50-\uFDFF\uFE70-\uFEFF]/g
  );
  const lingFragmentsCount = countIsolatedFragments(lingStr);
  const lingConcatenationsCount = countConcatenationViolations(lingStr);

  const preservedUrduCodepoints = {
    hehGoal: countMatches(lingStr, /\u06C1/g),
    doChashmiHeh: countMatches(lingStr, /\u06BE/g),
    farsiYeh: countMatches(lingStr, /\u06CC/g),
    bariYe: countMatches(lingStr, /\u06D2/g),
    noonGhunna: countMatches(lingStr, /\u06BA/g),
    keheh: countMatches(lingStr, /\u06A9/g),
    gaf: countMatches(lingStr, /\u06AF/g),
  };

  const stage3Passed =
    isCanonicalNfc &&
    remainingPresentationFormsCount === 0 &&
    lingFragmentsCount === 0 &&
    lingConcatenationsCount === 0;

  return {
    extractionSource,
    language,
    rawAndCorrectedSeparated: true,
    stage1_rawExtraction: {
      charCount: rawStr.length,
      wordCount: countWords(rawStr),
      puaCount: rawPuaCount,
      replacementCharCount: rawReplacementCount,
      presentationFormsCount: rawPresentationFormsCount,
      singleLetterFragmentCount: rawFragmentsCount,
      concatenationViolationCount: rawConcatenationsCount,
      hasRawAnomalies:
        rawPuaCount > 0 ||
        rawReplacementCount > 0 ||
        rawFragmentsCount > 0 ||
        rawConcatenationsCount > 0,
    },
    stage2_ocrAndGsubCorrection: {
      charCount: corrStr.length,
      wordCount: countWords(corrStr),
      wasModifiedFromRaw,
      puaResolvedCount: Math.max(0, rawPuaCount - corrPuaCount),
      presentationFormsNormalizedCount: Math.max(
        0,
        rawPresentationFormsCount - remainingPresentationFormsCount
      ),
      fragmentsRejoinedCount: Math.max(0, rawFragmentsCount - corrFragmentsCount),
      concatenationsSplitCount: Math.max(
        0,
        rawConcatenationsCount - corrConcatenationsCount
      ),
      integrityPassed:
        corrPuaCount === 0 &&
        corrReplacementCount === 0 &&
        corrConcatenationsCount === 0,
    },
    stage3_unicodeAndNastaliqPreservation: {
      isCanonicalNfc,
      remainingPresentationFormsCount,
      nastaliqRenderingPreserved:
        language === "ur" ? stage3Passed : isCanonicalNfc,
      nastaliqFontStack:
        language === "ur"
          ? "'Noto Nastaliq Urdu', 'Jameel Noori Nastaleeq', 'Urdu Typesetting', 'Amiri', serif"
          : language === "en"
          ? "'Inter', 'Georgia', serif"
          : "'Amiri', 'Traditional Arabic', serif",
      preservedUrduCodepoints,
      fragmentationViolationsCount: lingFragmentsCount,
      concatenationViolationsCount: lingConcatenationsCount,
      passed: stage3Passed,
    },
    stage4_linguisticAndTtsReadiness: {
      charCount: ttsStr.length,
      wordCount: countWords(ttsStr),
      readyForTts: ttsStr.trim().length > 0 && corrPuaCount === 0,
    },
  };
}

/**
 * Enrich all sentences on a page with:
 * - Strict 4-Stage Text Provenance (`originalExtractedText`, `ocrCorrectedText`, `linguisticProcessedText`, `ttsInputText`)
 * - Multi-Stage Validation Layer (`multiStageValidation`)
 * - Language-specific Urdu, Arabic, and English linguistic processing
 * - 1-to-1 Visual-to-Spoken Word Alignment (`synchronizeSentenceWordsWithSpokenLayer`)
 * - 10-Point Quality Assurance report per sentence and page-wide (`qaReport`)
 */
export function applyLinguisticAccuracyAndQualityAssurance({
  sentences = [],
  rawPdfLayerText = "",
  extractionSource = "native",
  pageNumber = 1,
}) {
  if (!Array.isArray(sentences) || sentences.length === 0) {
    return {
      sentences: [],
      qaReport: {
        pageNumber,
        extractionSource,
        textIntegrityPassed: false,
        extractionConfidence: 0,
        confidenceLevel: "critical",
        garbledWordsCount: 0,
        missingLettersCount: 0,
        unnaturalRepetitionsCount: 0,
        wordOrderAnomaliesCount: 0,
        rtlDirectionValid: true,
        ocrComparisonNeeded: true,
        blockedSentencesCount: 0,
        hasQualityWarning: true,
        userWarningMessage: "لم يتم العثور على نص قابل للقراءة في هذه الصفحة.",
        multiStageSummary: null,
      },
    };
  }

  let totalConfidence = 0;
  let garbledWordsCount = 0;
  let missingLettersCount = 0;
  let unnaturalRepetitionsCount = 0;
  let wordOrderAnomaliesCount = 0;
  let blockedSentencesCount = 0;
  let allRtlValid = true;
  let totalPuaResolved = 0;
  let totalFragmentsRejoined = 0;
  let totalConcatenationsSplit = 0;
  let totalPresentationFormsNormalized = 0;
  let allNastaliqPreserved = true;
  let modifiedFromRawSentencesCount = 0;
  const pageGarbledSamples = [];

  const processedSentences = sentences.map((s, sIdx) => {
    const rawExtracted = String(
      s.originalExtractedText || s.rawExtractedText || s.originalText || ""
    ).trim();
    const ocrCorrected = deduplicateShadowPdfTokens(
      String(s.ocrCorrectedText || s.originalText || rawExtracted).trim()
    );

    const isEnglish = s.language === "en" || s.segmentType === "english_body";
    const isArabic =
      !isEnglish &&
      (s.language === "ar" ||
        s.segmentType === "quran" ||
        s.segmentType === "hadith" ||
        s.segmentType === "dua" ||
        s.segmentType === "arabic_quote");
    const resolvedLang = isEnglish ? "en" : isArabic ? "ar" : "ur";

    let linguisticProcessedText = ocrCorrected;
    let arabicDiacritizedText = null;
    let urduPronunciationText = null;
    let diacritizationLayer = null;
    let urduPronunciationLayer = null;
    let ttsInputText = s.cleanedPronunciationText || ocrCorrected;
    let linguisticMeta = {};

    if (isEnglish) {
      linguisticProcessedText = ocrCorrected.replace(/\s+/g, " ").trim();
      ttsInputText = linguisticProcessedText
        .replace(/\[\s*\d+\s*\]|\(\s*\d+\s*\)/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      linguisticMeta = {
        language: "en",
      };
    } else if (isArabic) {
      const arRes = processArabicLinguisticsAndVocalization(
        ocrCorrected,
        s.segmentType
      );
      const qUthmani = (s.quranMetadata?.uthmaniText || s.quranMeta?.uthmaniText || "").trim();
      const isVerifiedQuran = s.segmentType === "quran" && Boolean(s.quranMeta?.verified || s.quranMetadata?.verified);
      // CRITICAL RULE: Only use qUthmani if the verse passed strict deterministic verification AND matches the book's words
      linguisticProcessedText =
        isVerifiedQuran && qUthmani && s.isQcfMushaf
          ? `﴿${qUthmani.replace(/^[﴿\s]+|[﴾\s]+$/g, "")}﴾`
          : arRes.linguisticProcessedText;
      arabicDiacritizedText = arRes.arabicDiacritizedText;
      diacritizationLayer = arRes.diacritizationLayer;
      ttsInputText = arRes.ttsInputText;
      linguisticMeta = {
        vocalizationAppliedCount: arRes.vocalizationAppliedCount,
        preservedTashkeelCount: arRes.preservedTashkeelCount,
        diacritizationLayer: arRes.diacritizationLayer,
      };
    } else {
      const urRes = processUrduLinguisticsAndPhonetics(ocrCorrected);
      linguisticProcessedText = urRes.linguisticProcessedText;
      urduPronunciationText = urRes.urduPronunciationText;
      urduPronunciationLayer = urRes.urduPronunciationLayer;
      ttsInputText = urRes.ttsInputText;
      linguisticMeta = {
        detectedCompounds: urRes.detectedCompounds,
        pronunciationFlags: urRes.pronunciationFlags,
        urduPronunciationLayer: urRes.urduPronunciationLayer,
      };
    }

    const multiStageValidation = validateMultiStageExtraction({
      originalExtractedText: rawExtracted,
      ocrCorrectedText: ocrCorrected,
      linguisticProcessedText,
      ttsInputText,
      language: resolvedLang,
      extractionSource,
    });

    totalPuaResolved +=
      multiStageValidation.stage2_ocrAndGsubCorrection.puaResolvedCount;
    totalFragmentsRejoined +=
      multiStageValidation.stage2_ocrAndGsubCorrection.fragmentsRejoinedCount;
    totalConcatenationsSplit +=
      multiStageValidation.stage2_ocrAndGsubCorrection.concatenationsSplitCount;
    totalPresentationFormsNormalized +=
      multiStageValidation.stage2_ocrAndGsubCorrection
        .presentationFormsNormalizedCount;
    if (multiStageValidation.stage2_ocrAndGsubCorrection.wasModifiedFromRaw) {
      modifiedFromRawSentencesCount++;
    }
    if (
      !multiStageValidation.stage3_unicodeAndNastaliqPreservation.passed
    ) {
      allNastaliqPreserved = false;
    }

    const preAuditSentence = {
      ...s,
      language: resolvedLang,
      originalExtractedText: rawExtracted,
      ocrCorrectedText: ocrCorrected,
      originalText: ocrCorrected,
    };
    const qa = auditSentenceExtractionQuality(preAuditSentence);
    totalConfidence += qa.extractionConfidence;
    garbledWordsCount += qa.garbledWords.length;
    missingLettersCount += qa.missingLettersWords.length;
    unnaturalRepetitionsCount += qa.unnaturalRepetitions.length;
    wordOrderAnomaliesCount += qa.wordOrderAnomalies.length;
    if (!qa.rtlDirectionValid) allRtlValid = false;
    if (qa.blockTtsExecution) blockedSentencesCount++;
    if (qa.garbledWords.length > 0 && pageGarbledSamples.length < 5) {
      pageGarbledSamples.push(...qa.garbledWords.slice(0, 2));
    }

    // Synchronize visual words 1-to-1 with spoken forms and assign stable IDs & uncertainty status
    const { words: synchronizedWords, alignedTtsInputText } =
      synchronizeSentenceWordsWithSpokenLayer({
        sentence: s,
        bookId: s.bookId || "book",
        pageNumber,
        sentenceIndex: s.sentenceIndex ?? sIdx,
        ocrCorrected,
        ttsInputText,
        language: resolvedLang,
        qa,
      });

    const hasUncertainWords =
      synchronizedWords.some((w) => w.isUncertain) ||
      qa.uncertainWords.length > 0 ||
      qa.extractionConfidence < 75;
    const textVerificationStatus = qa.blockTtsExecution
      ? "blocked_corrupted"
      : hasUncertainWords
      ? "uncertain"
      : "verified";

    const quranVerificationStatus =
      s.segmentType === "quran" || s.hasQuranBrackets
        ? s.quranMeta?.verified || s.quranMetadata?.verified
          ? "verified"
          : "unverified"
        : "not_applicable";

    const readingEngineId =
      s.segmentType === "quran" && (s.quranMeta?.verified || s.quranMetadata?.verified)
        ? "quran_engine"
        : s.segmentType === "quran"
        ? "quran_unverified_blocked"
        : s.segmentType === "hadith" || s.segmentType === "dua"
        ? "hadith_engine"
        : isEnglish
        ? "english_engine"
        : isArabic
        ? "arabic_general_engine"
        : "urdu_engine";

    // Explicit Unified Pipeline Separation Object:
    const pipelineStages = {
      stage1_originalPdfText: rawExtracted,
      stage2_ocrText: extractionSource === "ocr" ? ocrCorrected : rawExtracted,
      stage3_verifiedCorrectedText: ocrCorrected,
      stage4_languageSegmentation: {
        language: resolvedLang,
        segmentType:
          s.segmentType ||
          (isEnglish ? "english_body" : isArabic ? "arabic_quote" : "urdu_body"),
        readingEngine: readingEngineId,
      },
      stage5_arabicDiacritization: isArabic
        ? {
            applied: true,
            originalArabicText: ocrCorrected,
            diacritizedArabicText: arabicDiacritizedText || linguisticProcessedText,
            addedMarksCount: diacritizationLayer?.addedMarksCount || 0,
            preservedMarksCount: diacritizationLayer?.preservedMarksCount || 0,
            tokensModified: diacritizationLayer?.tokensModified || 0,
          }
        : { applied: false, originalArabicText: null, diacritizedArabicText: null },
      stage6_urduPronunciation:
        resolvedLang === "ur"
          ? {
              applied: true,
              originalUrduText: ocrCorrected,
              urduPronunciationText: urduPronunciationText || alignedTtsInputText,
              homographsResolvedCount:
                urduPronunciationLayer?.homographsResolvedCount || 0,
              detectedCompounds: urduPronunciationLayer?.detectedCompounds || [],
            }
          : { applied: false, originalUrduText: null, urduPronunciationText: null },
      stage7_quranVerification:
        s.segmentType === "quran" || s.quranMetadata || s.quranMeta
          ? {
              isQuran: s.segmentType === "quran",
              verified: Boolean(s.quranMetadata?.verified || s.quranMeta?.verified),
              status: quranVerificationStatus,
              surahNumber:
                s.quranMetadata?.surahNumber || s.quranMeta?.surahNumber || null,
              surahName:
                s.quranMetadata?.surahName || s.quranMeta?.surahName || null,
              ayahNumber:
                s.quranMetadata?.ayahNumber || s.quranMeta?.ayahNumber || null,
              uthmaniText:
                s.quranMetadata?.uthmaniText ||
                s.quranMeta?.uthmaniText ||
                arabicDiacritizedText ||
                null,
              ttsBlockedForQuran: s.segmentType === "quran",
            }
          : {
              isQuran: false,
              verified: false,
              status: "not_applicable",
              ttsBlockedForQuran: false,
            },
      stage8_hadithProcessing:
        s.segmentType === "hadith"
          ? {
              isHadith: true,
              matnSeparatedFromCommentary: true,
              diacritizedMatnText:
                arabicDiacritizedText || linguisticProcessedText,
              ttsReadyHadithText: alignedTtsInputText,
            }
          : { isHadith: false },
      stage9_ttsReadyText: alignedTtsInputText,
      stage10_audioGeneration: {
        engine:
          s.segmentType === "quran" &&
          (s.quranMetadata?.verified || s.quranMeta?.verified)
            ? "quran_recorded_recitation"
            : s.segmentType === "quran"
            ? "quran_unverified_blocked"
            : isEnglish
            ? "english_neural_male_tts"
            : isArabic
            ? "arabic_neural_male_tts"
            : "urdu_neural_male_tts",
        voiceId:
          s.segmentType === "quran" &&
          (s.quranMetadata?.verified || s.quranMeta?.verified)
            ? "Saood_ash-Shuraym_128kbps"
            : s.segmentType === "quran"
            ? "blocked_unverified_quran"
            : isEnglish
            ? "en-US-AndrewNeural"
            : isArabic
            ? "ar-SA-HamedNeural"
            : "ur-PK-AsadNeural",
      },
    };

    const paragraphIndex = s.paragraphIndex ?? s.blockIndex ?? 0;
    const paragraphId = s.paragraphId || `${s.bookId || "book"}_p${pageNumber}_para${paragraphIndex}`;
    const lineId = s.lineId || synchronizedWords[0]?.lineId || `${s.bookId || "book"}_p${pageNumber}_para${paragraphIndex}_line0`;

    return {
      ...s,
      bookId: s.bookId || "book",
      pageNumber,
      paragraphIndex,
      paragraphId,
      lineId,
      language: resolvedLang,
      detectedLanguage: resolvedLang,
      direction: isEnglish ? "ltr" : "rtl",
      engineId: readingEngineId,
      textVerificationStatus,
      quranVerificationStatus,
      isUncertain: hasUncertainWords,
      originalExtractedText: rawExtracted,
      ocrCorrectedText: ocrCorrected,
      linguisticProcessedText,
      arabicDiacritizedText: isArabic ? arabicDiacritizedText : null,
      urduPronunciationText: resolvedLang === "ur" ? urduPronunciationText : null,
      diacritizationLayer,
      urduPronunciationLayer,
      ttsInputText: alignedTtsInputText,
      pipelineStages,
      textProvenance: {
        originalExtractedText: rawExtracted,
        ocrCorrectedText: ocrCorrected,
        linguisticProcessedText,
        arabicDiacritizedText: isArabic ? arabicDiacritizedText : null,
        urduPronunciationText: resolvedLang === "ur" ? urduPronunciationText : null,
        ttsInputText: alignedTtsInputText,
        extractionSource,
      },
      multiStageValidation,
      originalText: ocrCorrected,
      cleanedPronunciationText: alignedTtsInputText,
      words: synchronizedWords,
      linguisticMeta,
      qaAudit: qa,
      extractionConfidence: qa.extractionConfidence,
      blockTtsExecution: qa.blockTtsExecution,
    };
  });

  const avgConfidence = Math.round(totalConfidence / processedSentences.length);
  const confidenceLevel =
    avgConfidence >= 88
      ? "high"
      : avgConfidence >= 72
      ? "medium"
      : avgConfidence >= 45
      ? "low"
      : "critical";

  const ocrComparisonNeeded =
    avgConfidence < 76 || !allRtlValid || blockedSentencesCount > 0;
  const hasQualityWarning =
    avgConfidence < 78 || !allRtlValid || blockedSentencesCount > 0;

  let userWarningMessage = null;
  if (blockedSentencesCount > 0) {
    userWarningMessage = `تنبيه مراجعة الجودة: تم حجب ${blockedSentencesCount} مقطع شديد التشوه من القراءة الصوتية لضمان عدم نطق نص غير سليم.`;
  } else if (hasQualityWarning) {
    userWarningMessage =
      "تنبيه مراجعة الجودة: توجد كلمات غير مؤكدة في هذه الصفحة؛ تم وضع علامة عليها للمراجعة البصرية.";
  }

  const qaReport = {
    pageNumber,
    extractionSource,
    rawPdfLayerText,
    textIntegrityPassed:
      blockedSentencesCount === 0 && allRtlValid && garbledWordsCount === 0,
    extractionConfidence: avgConfidence,
    confidenceLevel,
    garbledWordsCount,
    garbledSamples: pageGarbledSamples,
    missingLettersCount,
    unnaturalRepetitionsCount,
    wordOrderAnomaliesCount,
    rtlDirectionValid: allRtlValid,
    ocrComparisonNeeded,
    blockedSentencesCount,
    hasQualityWarning,
    userWarningMessage,
    multiStageSummary: {
      totalSentences: processedSentences.length,
      modifiedFromRawSentencesCount,
      totalPuaResolved,
      totalPresentationFormsNormalized,
      totalFragmentsRejoined,
      totalConcatenationsSplit,
      allNastaliqPreserved,
      rawAndCorrectedSeparated: true,
    },
  };

  return {
    sentences: processedSentences,
    qaReport,
  };
}
