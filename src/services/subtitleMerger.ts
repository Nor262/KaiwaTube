import type { LearnLang } from '../i18n/languages';
import type { SubtitleCue } from '../types';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const RECOMMENDED_GEMINI_MODELS: Array<{
  id: string;
  name: string;
  description: string;
}> = [
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite (Đề xuất)',
    description: 'Nhanh nhất, tiết kiệm quota, thay thế trực tiếp cho 2.5 Flash — tối ưu cho gộp sub và phân tích nhanh.',
  },
  {
    id: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash',
    description: 'Cân bằng tốc độ và độ chính xác ngữ pháp cao cho cả 4 ngôn ngữ JA/EN/KO/ZH.',
  },
  {
    id: 'gemini-3.6-flash',
    name: 'Gemini 3.6 Flash',
    description: 'Phiên bản Flash ổn định cho phân tích câu chuyên sâu.',
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    description: 'Thế hệ Gemini 4 tốc độ cao, mạnh về ngữ cảnh và giải thích tự nhiên.',
  },
];

const LEGACY_DEPRECATED_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite-preview',
]);

export function resolveActiveGeminiModel(rawModel?: string | null): string {
  const trimmed = (rawModel || '').trim();
  if (!trimmed || LEGACY_DEPRECATED_MODELS.has(trimmed)) {
    return DEFAULT_GEMINI_MODEL;
  }
  return trimmed;
}

const NON_SPEECH_RE =
  /^[\s♪♫♬]*(?:\[[^\]]{1,40}\]|\([^)]{1,40}\)|【[^】]{1,40}】|[♪♫♬]+)+[\s♪♫♬]*$/;

export function isNonSpeechSubtitle(text: string): boolean {
  const clean = (text || '').trim();
  if (!clean) return true;
  return NON_SPEECH_RE.test(clean);
}

/**
 * Joins subtitle fragments cleanly for JA, ZH, EN, and KO:
 * - CJK (ja, zh): no space between CJK chars, preserve space between Latin/digits, strip stray space before CJK punctuation.
 * - Space-delimited (en, ko): single space between fragments, clean punctuation spacing, handle hyphenated wraps.
 */
export function joinSubtitleFragments(fragments: string[], lang: LearnLang): string {
  const parts = fragments
    .map((f) => String(f || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];

  if (lang === 'en' || lang === 'ko') {
    let out = parts[0];
    for (let i = 1; i < parts.length; i++) {
      const next = parts[i];
      // Handle English hyphenated word wrap: "inter-" + "national" -> "international"
      if (lang === 'en' && /[A-Za-z]-$/.test(out) && /^[a-z]/.test(next)) {
        out = out.slice(0, -1) + next;
        continue;
      }
      // Avoid space before closing punctuation
      if (/^[,.;:!?)\]】」』、。]/.test(next)) {
        out += next;
      } else {
        out += ` ${next}`;
      }
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  // Japanese ('ja') & Chinese ('zh')
  let out = parts[0];
  for (let i = 1; i < parts.length; i++) {
    const next = parts[i];
    const prevLast = out[out.length - 1];
    const nextFirst = next[0];
    const needsSpace = /[A-Za-z0-9]$/.test(prevLast) && /^[A-Za-z0-9]/.test(nextFirst);
    out += (needsSpace ? ' ' : '') + next;
  }
  return out
    .replace(/\s+([。！？、，；：」』）】])/g, '$1')
    .replace(/([「『（【])\s+/g, '$1')
    .trim();
}

function endsWithSentenceBoundary(text: string, lang: LearnLang): boolean {
  const t = (text || '').trim();
  if (!t) return false;
  if (/[。！？.!?…]["'”’」』）】]*$/.test(t)) return true;
  if (lang === 'ko') {
    return /(?:요|다|까|죠|네|군|구나|세요|습니다|ㅂ니다)["'”’)]*$/.test(t);
  }
  if (lang === 'ja') {
    return /(?:です|ます|ました|ません|でした|だよ|だね|ですよ|ますね|かな|よね)["'”’」』）】]*$/.test(t);
  }
  return false;
}

function getMergeLimits(lang: LearnLang) {
  const isCjk = lang === 'ja' || lang === 'zh';
  return {
    maxLines: 6,
    maxChars: isCjk ? 90 : 180,
    maxDurationSec: 15,
    hardSilenceGapSec: 1.8,
    softSilenceGapSec: 1.1,
  };
}

/**
 * Deterministic fallback grouper using silence gaps, non-speech isolation,
 * sentence-ending punctuation, and character/duration caps.
 */
export function heuristicGroupWindow(
  cues: SubtitleCue[],
  windowStart: number,
  windowEnd: number,
  lang: LearnLang
): Array<[number, number]> {
  const limits = getMergeLimits(lang);
  const groups: Array<[number, number]> = [];
  let gStart = windowStart;
  let gChars = (cues[windowStart]?.ja || '').trim().length;

  for (let i = windowStart; i <= windowEnd; i++) {
    const cur = cues[i];
    const curText = (cur?.ja || '').trim();
    const curNonSpeech = isNonSpeechSubtitle(curText);

    if (i === windowEnd) {
      groups.push([gStart, i]);
      break;
    }

    const next = cues[i + 1];
    const nextText = (next?.ja || '').trim();
    const nextNonSpeech = isNonSpeechSubtitle(nextText);
    const gap = Math.max(0, (next?.start ?? 0) - (cur?.end ?? 0));
    const lineCount = i - gStart + 1;
    const duration = Math.max(0, (cur?.end ?? 0) - (cues[gStart]?.start ?? 0));

    const shouldSplit =
      curNonSpeech ||
      nextNonSpeech ||
      gap >= limits.softSilenceGapSec ||
      endsWithSentenceBoundary(curText, lang) ||
      lineCount >= limits.maxLines ||
      gChars + nextText.length > limits.maxChars ||
      duration >= limits.maxDurationSec;

    if (shouldSplit) {
      groups.push([gStart, i]);
      gStart = i + 1;
      gChars = nextText.length;
    } else {
      gChars += nextText.length;
    }
  }

  return groups;
}

/**
 * Splits any single group [startIdx, endIdx] that violates hard safety invariants:
 * - Never mix non-speech cues ([♪], [Music]) with dialogue
 * - Never bridge across a silence gap >= 1.8s
 * - Never exceed maxLines / maxChars / maxDurationSec
 */
function clampSingleGroup(
  cues: SubtitleCue[],
  startIdx: number,
  endIdx: number,
  lang: LearnLang
): Array<[number, number]> {
  if (startIdx >= endIdx) return [[startIdx, endIdx]];
  const limits = getMergeLimits(lang);
  const out: Array<[number, number]> = [];
  let curStart = startIdx;
  let curChars = (cues[startIdx]?.ja || '').trim().length;

  for (let i = startIdx; i < endIdx; i++) {
    const cur = cues[i];
    const next = cues[i + 1];
    const curNonSpeech = isNonSpeechSubtitle(cur?.ja || '');
    const nextNonSpeech = isNonSpeechSubtitle(next?.ja || '');
    const gap = Math.max(0, (next?.start ?? 0) - (cur?.end ?? 0));
    const lineCount = i - curStart + 1;
    const duration = Math.max(0, (cur?.end ?? 0) - (cues[curStart]?.start ?? 0));
    const nextLen = (next?.ja || '').trim().length;

    if (
      curNonSpeech ||
      nextNonSpeech ||
      gap >= limits.hardSilenceGapSec ||
      lineCount >= limits.maxLines ||
      curChars + nextLen > limits.maxChars * 1.25 ||
      duration >= limits.maxDurationSec
    ) {
      out.push([curStart, i]);
      curStart = i + 1;
      curChars = nextLen;
    } else {
      curChars += nextLen;
    }
  }
  out.push([curStart, endIdx]);
  return out;
}

/**
 * Guarantees monotonic, contiguous, non-overlapping coverage from windowStart to windowEnd,
 * and clamps overly long/cross-silence AI groups so 0 lines are ever dropped or mangled.
 */
export function normalizeAndClampGroups(
  rawGroups: unknown,
  cues: SubtitleCue[],
  windowStart: number,
  windowEnd: number,
  lang: LearnLang
): Array<[number, number]> {
  const parsed: Array<[number, number]> = [];
  if (Array.isArray(rawGroups)) {
    for (const item of rawGroups) {
      if (!Array.isArray(item) || item.length < 2) continue;
      let a = Math.floor(Number(item[0]));
      let b = Math.floor(Number(item[1]));
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      if (a > b) [a, b] = [b, a];
      if (b < windowStart || a > windowEnd) continue;
      a = Math.max(windowStart, Math.min(windowEnd, a));
      b = Math.max(windowStart, Math.min(windowEnd, b));
      parsed.push([a, b]);
    }
  }

  if (parsed.length === 0) {
    return heuristicGroupWindow(cues, windowStart, windowEnd, lang);
  }

  parsed.sort((x, y) => x[0] - y[0] || x[1] - y[1]);

  const contiguous: Array<[number, number]> = [];
  let cursor = windowStart;
  for (const [rawA, rawB] of parsed) {
    if (rawB < cursor) continue;
    const a = Math.max(cursor, rawA);
    if (a > cursor) {
      contiguous.push(...heuristicGroupWindow(cues, cursor, a - 1, lang));
    }
    const b = Math.max(a, rawB);
    contiguous.push([a, b]);
    cursor = b + 1;
  }
  if (cursor <= windowEnd) {
    contiguous.push(...heuristicGroupWindow(cues, cursor, windowEnd, lang));
  }

  // Clamp every group against silence gaps, non-speech isolation, and max length
  const clamped: Array<[number, number]> = [];
  for (const [a, b] of contiguous) {
    clamped.push(...clampSingleGroup(cues, a, b, lang));
  }
  return clamped;
}

/**
 * Formats indexed subtitle lines with explicit silence-gap annotations so the LLM
 * sees pauses between speakers/scenes across all languages.
 */
export function buildIndexedSubtitleLines(
  cues: SubtitleCue[],
  windowStart: number,
  windowEnd: number,
  sanitize: (s: string, max: number) => string
): string {
  const lines: string[] = [];
  for (let i = windowStart; i <= windowEnd; i++) {
    const cur = cues[i];
    const prev = i > windowStart ? cues[i - 1] : null;
    const gap = prev ? Math.max(0, cur.start - prev.end) : 0;
    const gapTag = gap >= 0.8 ? ` (pause:${gap.toFixed(1)}s)` : '';
    const text = sanitize(String(cur.ja || '').replace(/\s+/g, ' '), 300);
    lines.push(`[${i}]${gapTag} ${text}`);
  }
  return lines.join('\n');
}

export function getLangMergeRulesHint(lang: LearnLang): string {
  switch (lang) {
    case 'en':
      return 'Merge broken English clauses into complete natural sentences ending at ., ?, ! or clear pauses (pause >= 1.2s).';
    case 'ko':
      return 'Merge Korean fragments into complete sentences ending at natural verb endings (요/다/까/죠/습니다) or clear pauses.';
    case 'zh':
      return 'Merge Chinese fragments into complete sentences ending at 。/？/！ or natural clause boundaries (了/吗/呢/吧) and pauses.';
    case 'ja':
    default:
      return 'Merge Japanese fragments into complete sentences ending at natural sentence endings (です/ます/だ/ね/よ/。/？/！) or pauses.';
  }
}
