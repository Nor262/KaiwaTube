import kuromoji, { IpadicFeatures, Tokenizer } from 'kuromoji';
import { FuriganaPart, TokenizedWord } from '../types';

const KANJI_CHAR_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff々]/;
const KATAKANA_RE = /[\u30a1-\u30f6]/g;

let tokenizerPromise: Promise<Tokenizer<IpadicFeatures>> | null = null;
let loadedDicPath = '';

export function katakanaToHiragana(input: string): string {
  if (!input) return '';
  return input.replace(KATAKANA_RE, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

export function containsKanji(text: string): boolean {
  return KANJI_CHAR_RE.test(text);
}

/**
 * Splits a surface word containing Kanji + Okurigana into clean ruby segments.
 * Example: surface="食べる", hiragana="たべる" -> [{ text: "食", ruby: "た" }, { text: "べる" }]
 */
export function alignFuriganaParts(surface: string, readingHiragana: string): FuriganaPart[] {
  if (!surface) return [];
  if (!containsKanji(surface) || !readingHiragana || readingHiragana === '*') {
    return [{ text: surface }];
  }

  const normalizedReading = katakanaToHiragana(readingHiragana);
  const surfaceChars = Array.from(surface);
  const readingChars = Array.from(normalizedReading);

  let prefixLen = 0;
  while (
    prefixLen < surfaceChars.length &&
    prefixLen < readingChars.length &&
    !KANJI_CHAR_RE.test(surfaceChars[prefixLen]) &&
    katakanaToHiragana(surfaceChars[prefixLen]) === readingChars[prefixLen]
  ) {
    prefixLen++;
  }

  let suffixLen = 0;
  while (
    suffixLen < surfaceChars.length - prefixLen &&
    suffixLen < readingChars.length - prefixLen &&
    !KANJI_CHAR_RE.test(surfaceChars[surfaceChars.length - 1 - suffixLen]) &&
    katakanaToHiragana(surfaceChars[surfaceChars.length - 1 - suffixLen]) ===
      readingChars[readingChars.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  const parts: FuriganaPart[] = [];
  if (prefixLen > 0) {
    parts.push({ text: surfaceChars.slice(0, prefixLen).join('') });
  }

  const midSurface = surfaceChars.slice(prefixLen, surfaceChars.length - suffixLen).join('');
  const midReading = readingChars.slice(prefixLen, readingChars.length - suffixLen).join('');
  if (midSurface) {
    if (containsKanji(midSurface) && midReading && midReading !== midSurface) {
      parts.push({ text: midSurface, ruby: midReading });
    } else {
      parts.push({ text: midSurface });
    }
  }

  if (suffixLen > 0) {
    parts.push({ text: surfaceChars.slice(surfaceChars.length - suffixLen).join('') });
  }

  return parts.length > 0 ? parts : [{ text: surface }];
}

function resolveDefaultDicPath(): string {
  if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function') {
    return chrome.runtime.getURL('dict/');
  }
  return 'dict/';
}

export function getKuromojiTokenizer(customDicPath?: string): Promise<Tokenizer<IpadicFeatures>> {
  const targetPath = customDicPath || resolveDefaultDicPath();
  if (tokenizerPromise && loadedDicPath === targetPath) {
    return tokenizerPromise;
  }

  loadedDicPath = targetPath;
  tokenizerPromise = new Promise((resolve, reject) => {
    kuromoji.builder({ dicPath: targetPath }).build((err, tokenizer) => {
      if (err || !tokenizer) {
        tokenizerPromise = null;
        reject(err || new Error('Không thể khởi tạo từ điển Kuromoji.'));
        return;
      }
      resolve(tokenizer);
    });
  });

  return tokenizerPromise;
}

export async function tokenizeJapaneseWithFurigana(
  text: string,
  customDicPath?: string
): Promise<TokenizedWord[]> {
  const cleanText = (text || '').trim();
  if (!cleanText) return [];

  const tokenizer = await getKuromojiTokenizer(customDicPath);
  const rawTokens = tokenizer.tokenize(cleanText);

  return rawTokens.map((t) => {
    const surface = t.surface_form || '';
    const baseForm = t.basic_form && t.basic_form !== '*' ? t.basic_form : surface;
    const rawReading = t.reading && t.reading !== '*' ? katakanaToHiragana(t.reading) : '';
    const hasKanji = containsKanji(surface);
    return {
      surface,
      baseForm,
      reading: rawReading,
      pos: t.pos || '',
      hasKanji,
      furiganaParts: alignFuriganaParts(surface, rawReading),
    };
  });
}

export function extractUniqueKanjiChars(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const ch of Array.from(text || '')) {
    if (/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(ch) && !seen.has(ch)) {
      seen.add(ch);
      out.push(ch);
    }
  }
  return out;
}
