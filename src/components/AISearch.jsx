// Normalize Arabic & multilingual strings for smart offline semantic/keyword matching
function normalizeSearchText(str) {
  if (!str) return "";
  return String(str)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, "") // Remove tashkeel / harakat
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .trim();
}

const TOPIC_SYNONYMS = [
  ["صلاه", "الصلاه", "فقه", "عبادات", "طهاره", "وضوء", "اذان", "prayer", "salah", "namaz"],
  ["توحيد", "عقيده", "ايمان", "شرك", "اسماء", "صفات", "tawhid", "aqeedah", "creed"],
  ["قران", "تفسير", "تدبر", "ايات", "سور", "تجويد", "quran", "tafsir"],
  ["حديث", "سنه", "بخاري", "مسلم", "اربعين", "متون", "hadith", "sunnah"],
  ["سيره", "تاريخ", "نبي", "رسول", "صحابه", "غزوات", "seerah", "biography", "history"],
  ["تزكيه", "رقائق", "اخلاق", "اذكار", "دعاء", "قلوب", "اداب", "zikr", "dua"],
];

const _bookNormCache = new WeakMap();

function getNormalizedBookFields(book) {
  let cached = _bookNormCache.get(book);
  if (
    cached &&
    cached._title === book.title &&
    cached._author === book.author &&
    cached._category === book.category &&
    cached._description === book.description &&
    cached._language === book.language
  ) {
    return cached;
  }
  cached = {
    _title: book.title,
    _author: book.author,
    _category: book.category,
    _description: book.description,
    _language: book.language,
    titleNorm: normalizeSearchText(book.title),
    authorNorm: normalizeSearchText(book.author),
    catNorm: normalizeSearchText(book.category),
    descNorm: normalizeSearchText(book.description),
    langNorm: normalizeSearchText(book.language),
  };
  _bookNormCache.set(book, cached);
  return cached;
}

export function runOfflineSmartBookSearch(books, rawQuery) {
  const qNorm = normalizeSearchText(rawQuery);
  if (!qNorm) return [];

  const rawTokens = qNorm
    .split(/\s+/)
    .map((w) => w.replace(/^ال/, ""))
    .filter((w) => w.length >= 2);

  if (rawTokens.length === 0) {
    rawTokens.push(qNorm);
  }

  // Expand tokens with domain synonyms
  const expandedTokens = new Set(rawTokens);
  for (const token of rawTokens) {
    for (const group of TOPIC_SYNONYMS) {
      if (group.some((term) => term.includes(token) || token.includes(term))) {
        group.forEach((term) => expandedTokens.add(term.replace(/^ال/, "")));
      }
    }
  }

  const scored = [];
  for (const book of books || []) {
    if (!book) continue;
    const { titleNorm, authorNorm, catNorm, descNorm, langNorm } = getNormalizedBookFields(book);

    let score = 0;

    // Exact phrase match bonus
    if (titleNorm.includes(qNorm)) score += 12;
    if (catNorm.includes(qNorm)) score += 8;
    if (authorNorm.includes(qNorm)) score += 8;
    if (descNorm.includes(qNorm)) score += 5;

    // Direct token match
    for (const tok of rawTokens) {
      if (titleNorm.includes(tok)) score += 6;
      if (catNorm.includes(tok)) score += 5;
      if (authorNorm.includes(tok)) score += 4;
      if (descNorm.includes(tok)) score += 2;
      if (langNorm.includes(tok)) score += 2;
    }

    // Semantic synonym match
    for (const syn of expandedTokens) {
      if (rawTokens.includes(syn)) continue;
      if (titleNorm.includes(syn)) score += 2;
      if (catNorm.includes(syn)) score += 2.5;
      if (descNorm.includes(syn)) score += 1;
    }

    if (score > 0) {
      scored.push({ book, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((item) => item.book);
}

export default function AISearch() {
  return null;
}