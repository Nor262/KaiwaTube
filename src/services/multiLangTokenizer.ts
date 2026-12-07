import TinySegmenter from 'tiny-segmenter';
import { pinyin } from 'pinyin-pro';
import type { LearnLang } from '../i18n/languages';
import { hasHangul, romanizeKorean } from './koreanRomanizer';

export interface MultiLangToken {
  text: string;
  isPunct: boolean;
  /** True if token contains CJK ideographs (JA Kanji or ZH Hanzi) */
  hasHanzi: boolean;
  /** Optional pronunciation guide for <ruby> (Pinyin for ZH, Romanization for KO) */
  ruby?: string;
}

const jaSegmenter = new TinySegmenter();

const PUNCT_ONLY_RE = /^[\s\p{P}\p{S}]+$/u;
const JA_PUNCT_SPLIT_RE = /([（）\(\)\[\]「」『』【】、。！？!?\s\.,:;—…]+)/;
const HANZI_RE = /[\u3400-\u4dbf\u4e00-\u9faf\uf900-\ufaff]/;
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
 * Synchronously tokenize a subtitle sentence for any supported learning language.
 * - `ja`: TinySegmenter word splits (hover lookup for Kanji/vocab)
 * - `zh`: Intl.Segmenter('zh') + offline `pinyin-pro` tone-marked Pinyin ruby (Simplified & Traditional)
 * - `ko`: Intl.Segmenter('ko') + offline Revised Romanization ruby
 * - `en`: Word tokens (no inline ruby; IPA & audio shown in hover popover)
 */
export function tokenizeForLang(text: string, lang: LearnLang): MultiLangToken[] {
  if (!text) return [];

  if (lang === 'ja') {
    const parts = text.split(JA_PUNCT_SPLIT_RE).filter(Boolean);
    const result: MultiLangToken[] = [];
    for (const part of parts) {
      if (JA_PUNCT_SPLIT_RE.test(part)) {
        result.push({ text: part, isPunct: true, hasHanzi: false });
      } else {
        for (const st of jaSegmenter.segment(part)) {
          if (!st) continue;
          result.push({
            text: st,
            isPunct: PUNCT_ONLY_RE.test(st),
            hasHanzi: HANZI_RE.test(st),
          });
        }
      }
    }
    return result;
  }

  if (lang === 'zh') {
    const rawParts = segmentWithIntl(text, 'zh') ?? Array.from(text);
    return rawParts.map((seg) => {
      const isPunct = PUNCT_ONLY_RE.test(seg);
      const hasHanzi = HANZI_RE.test(seg);
      let ruby: string | undefined;
      if (!isPunct && hasHanzi) {
        const py = pinyin(seg, { toneType: 'symbol', nonZh: 'consecutive' }).trim();
        if (py && py !== seg) ruby = py;
      }
      return { text: seg, isPunct, hasHanzi, ruby };
    });
  }

  if (lang === 'ko') {
    const rawParts = segmentWithIntl(text, 'ko') ?? text.split(/(\s+)/).filter(Boolean);
    return rawParts.map((seg) => {
      const isPunct = PUNCT_ONLY_RE.test(seg);
      const isKorean = hasHangul(seg);
      const ruby = !isPunct && isKorean ? romanizeKorean(seg) : undefined;
      return {
        text: seg,
        isPunct,
        hasHanzi: HANZI_RE.test(seg),
        ruby,
      };
    });
  }

  // English ('en')
  const rawParts = text.match(EN_TOKEN_RE) ?? [text];
  return rawParts.map((seg) => {
    const isWord = /[A-Za-z]/.test(seg);
    return {
      text: seg,
      isPunct: !isWord,
      hasHanzi: false,
    };
  });
}
