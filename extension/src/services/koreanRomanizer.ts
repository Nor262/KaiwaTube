/**
 * Pure TypeScript Revised Romanization of Korean (국어의 로마자 표기법)
 * Zero external dependencies — decomposes Hangul syllables (U+AC00..U+D7A3) into
 * initial (choseong), medial (jungseong), and final (jongseong) jamo.
 */

const HANGUL_BASE = 0xac00;
const HANGUL_END = 0xd7a3;

const INITIALS = [
  'g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp',
  's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h',
];

const MEDIALS = [
  'a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o',
  'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu',
  'eu', 'ui', 'i',
];

const FINALS = [
  '', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm',
  'p', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't',
  'ng', 't', 't', 'k', 't', 'p', 't',
];

const HANGUL_RE = /[\uac00-\ud7a3]/;

export function hasHangul(text: string): boolean {
  return HANGUL_RE.test(text);
}

export function romanizeHangulChar(ch: string): string {
  const code = ch.charCodeAt(0);
  if (code < HANGUL_BASE || code > HANGUL_END) return ch;
  const offset = code - HANGUL_BASE;
  const initialIdx = Math.floor(offset / 588);
  const medialIdx = Math.floor((offset % 588) / 28);
  const finalIdx = offset % 28;
  return `${INITIALS[initialIdx]}${MEDIALS[medialIdx]}${FINALS[finalIdx]}`;
}

export function romanizeKorean(text: string): string {
  if (!text || !hasHangul(text)) return text;

  const chars = Array.from(text);
  const out: string[] = [];

  for (let i = 0; i < chars.length; i++) {
    const code = chars[i].charCodeAt(0);
    if (code < HANGUL_BASE || code > HANGUL_END) {
      out.push(chars[i]);
      continue;
    }

    const offset = code - HANGUL_BASE;
    const initialIdx = Math.floor(offset / 588);
    const medialIdx = Math.floor((offset % 588) / 28);
    const finalIdx = offset % 28;

    let initStr = INITIALS[initialIdx];
    const medStr = MEDIALS[medialIdx];
    let finStr = FINALS[finalIdx];

    if (finalIdx > 0 && i + 1 < chars.length) {
      const nextCode = chars[i + 1].charCodeAt(0);
      if (nextCode >= HANGUL_BASE && nextCode <= HANGUL_END) {
        const nextInit = Math.floor((nextCode - HANGUL_BASE) / 588);
        if (nextInit === 11) {
          if (finalIdx === 1) finStr = 'g';
          else if (finalIdx === 7) finStr = 'd';
          else if (finalIdx === 8) finStr = 'r';
          else if (finalIdx === 17) finStr = 'b';
          else if (finalIdx === 19) finStr = 's';
          else if (finalIdx === 22) finStr = 'j';
          else if (finalIdx === 23) finStr = 'ch';
        }
      }
    }

    if (initialIdx === 5 && i > 0) {
      const prevCode = chars[i - 1].charCodeAt(0);
      if (prevCode >= HANGUL_BASE && prevCode <= HANGUL_END) {
        const prevFin = (prevCode - HANGUL_BASE) % 28;
        if (prevFin === 8) initStr = 'l';
      }
    }

    out.push(`${initStr}${medStr}${finStr}`);
  }

  return out.join('');
}
