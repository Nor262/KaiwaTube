import { pinyin } from 'pinyin-pro';
import type { LearnLang } from '../i18n/languages';
import type { TokenizedWord } from '../types';
import { tokenizeJapaneseWithFurigana } from './kuromojiEngine';
import { hasHangul, romanizeKorean } from './koreanRomanizer';

const PUNCT_ONLY_RE = /^[\s\p{P}\p{S}]+$/u;
const HANZI_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const EN_TOKEN_RE = /([A-Za-z]+(?:['’][A-Za-z]+)*|\d+|[^A-Za-z\d]+)/g;

function segmentWithIntl(text: string, locale: string): string[] | null {
  if (typeof Intl !== 'undefined' && typeof (Intl as any).Segmenter === 'function') {
    try {
      const seg = new (Intl as any).Segmenter(locale, { granularity: 'word' });
      const out: string[] = [];
      for (const item of seg.segment(text)) {
        if (item.segment) out.push(item.segment);
      }
      return out;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Unified async tokenizer for the Chrome Extension:
 * - `ja`: Offline Kuromoji IPADIC with exact Kanji/Okurigana Furigana alignment
 * - `zh`: Intl.Segmenter('zh') + offline `pinyin-pro` tone-marked Pinyin <ruby>
 * - `ko`: Intl.Segmenter('ko') + offline Revised Romanization <ruby>
 * - `en`: Word tokens (no inline ruby; IPA + audio in WordPopover)
 */
export async function tokenizeMultiLang(
  text: string,
  lang: LearnLang,
  customJaDicPath?: string
): Promise<TokenizedWord[]> {
  const cleanText = (text || '').trim();
  if (!cleanText) return [];

  if (lang === 'ja') {
    return tokenizeJapaneseWithFurigana(cleanText, customJaDicPath);
  }

  if (lang === 'zh') {
    const segments = segmentWithIntl(cleanText, 'zh') ?? Array.from(cleanText);
    return segments.map((seg) => {
      const isPunct = PUNCT_ONLY_RE.test(seg);
      const hasHanzi = HANZI_RE.test(seg);
      let reading = '';
      if (!isPunct && hasHanzi) {
        reading = pinyin(seg, { toneType: 'symbol', nonZh: 'consecutive' }).trim();
      }
      return {
        surface: seg,
        baseForm: seg,
        reading,
        pos: isPunct ? '記号' : '名詞',
        hasKanji: hasHanzi,
        furiganaParts:
          reading && reading !== seg
            ? [{ text: seg, ruby: reading }]
            : [{ text: seg }],
      };
    });
  }

  if (lang === 'ko') {
    const segments = segmentWithIntl(cleanText, 'ko') ?? cleanText.split(/(\s+)/).filter(Boolean);
    return segments.map((seg) => {
      const isPunct = PUNCT_ONLY_RE.test(seg);
      const isHangul = hasHangul(seg);
      const reading = !isPunct && isHangul ? romanizeKorean(seg) : '';
      return {
        surface: seg,
        baseForm: seg,
        reading,
        pos: isPunct ? '記号' : '名詞',
        hasKanji: HANZI_RE.test(seg),
        furiganaParts:
          reading && reading !== seg
            ? [{ text: seg, ruby: reading }]
            : [{ text: seg }],
      };
    });
  }

  // English ('en')
  const segments = cleanText.match(EN_TOKEN_RE) ?? [cleanText];
  return segments.map((seg) => {
    const isWord = /[A-Za-z]/.test(seg);
    return {
      surface: seg,
      baseForm: seg.toLowerCase(),
      reading: '',
      pos: isWord ? 'word' : '記号',
      hasKanji: false,
      furiganaParts: [{ text: seg }],
    };
  });
}
