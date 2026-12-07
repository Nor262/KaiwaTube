import { BoundedMemoryCache, sanitizeAiText } from '../utils/aiSecurity';
import type { LearnLang, UiLang } from '../i18n/languages';

export interface KanjiInfo {
  type: 'kanji';
  lang?: LearnLang;
  kanji: string;
  hanViet: string;
  pinyin?: string;
  meaning: string;
  fullDetail?: string;
  on?: string;
  kun?: string;
  jlpt?: string;
  strokes?: string | number;
  compDetail?: Array<{ w: string; h: string | null }>;
  decomposition?: string;
  mnemonic?: string;
}

export interface WordInfo {
  type: 'word';
  lang?: LearnLang;
  word: string;
  pos?: string;
  reading: string;
  ipa?: string;
  audioUrl?: string;
  pinyin?: string;
  romanization?: string;
  definition?: string;
  examples?: Array<{ content?: string; mean?: string; transcription?: string }>;
  meanings: Array<{
    kind?: string;
    mean: string;
    examples?: Array<{ content?: string; mean?: string; transcription?: string }>;
  }>;
}

export interface ComprehensiveHoverData {
  lang?: LearnLang;
  wordInfo?: WordInfo | null;
  kanjiList: KanjiInfo[];
  singleChar?: KanjiInfo | null;
}

const memoryCache = new BoundedMemoryCache<string, any>(800);

export function updateCachedKanjiMnemonic(
  kanji: string,
  decomposition: string,
  mnemonic: string,
  lang: LearnLang = 'ja',
  tl: UiLang = 'vi'
): void {
  for (const key of [`char:${lang}:${tl}:${kanji}`, `char:ja:vi:${kanji}`, `char:zh:vi:${kanji}`]) {
    const existing = memoryCache.get(key);
    if (existing) {
      memoryCache.set(key, {
        ...existing,
        decomposition,
        mnemonic,
      });
    }
  }
}

export async function lookupKanji(
  char: string,
  lang: LearnLang = 'ja',
  tl: UiLang = 'vi'
): Promise<KanjiInfo | null> {
  const safeChar = sanitizeAiText(char, 4);
  if (!safeChar) return null;
  const cacheKey = `char:${lang}:${tl}:${safeChar}`;
  const cached = memoryCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const res = await fetch(
      `/api/lookup?q=${encodeURIComponent(safeChar)}&lang=${encodeURIComponent(lang)}&tl=${encodeURIComponent(tl)}&type=char`
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (data && !data.notFound) {
      memoryCache.set(cacheKey, data);
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

export async function lookupWord(
  word: string,
  lang: LearnLang = 'ja',
  tl: UiLang = 'vi'
): Promise<WordInfo | null> {
  const safeWord = sanitizeAiText(word, 64);
  if (!safeWord) return null;
  const cacheKey = `word:${lang}:${tl}:${safeWord}`;
  const cached = memoryCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const res = await fetch(
      `/api/lookup?q=${encodeURIComponent(safeWord)}&lang=${encodeURIComponent(lang)}&tl=${encodeURIComponent(tl)}&type=word`
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (data && !data.notFound) {
      memoryCache.set(cacheKey, data);
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Multi-language lookup:
 * - `ja` / `zh`: returns BOTH compound word lookup AND individual Kanji/Hanzi character breakdowns.
 * - `en`: returns IPA, audio URL, and localized + English meanings.
 * - `ko`: returns Revised Romanization and localized meanings.
 */
export async function lookupComprehensive(
  wordOrChar: string,
  lang: LearnLang = 'ja',
  tl: UiLang = 'vi'
): Promise<ComprehensiveHoverData> {
  const isHanzi = (ch: string) => /[\u3400-\u4dbf\u4e00-\u9faf\uf900-\ufaff]/.test(ch);
  const clean = sanitizeAiText(
    wordOrChar.replace(/[（）\(\)\[\]「」『』【】、。！？!?\s\.,:;""''—…]+/g, ''),
    64
  );
  if (!clean) {
    return { lang, kanjiList: [] };
  }

  if (lang === 'en' || lang === 'ko') {
    const wordInfo = await lookupWord(clean, lang, tl);
    return {
      lang,
      wordInfo: wordInfo || null,
      kanjiList: [],
    };
  }

  const chars = Array.from(clean);
  const hanziChars = Array.from(new Set(chars.filter(isHanzi))).slice(0, 4);

  const [wordInfo, ...kanjis] = await Promise.all([
    lookupWord(clean, lang, tl),
    ...hanziChars.map((ch) => lookupKanji(ch, lang, tl)),
  ]);

  return {
    lang,
    wordInfo: wordInfo || null,
    kanjiList: kanjis.filter(Boolean) as KanjiInfo[],
  };
}
