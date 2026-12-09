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

// ============================================================================
// Tier-2: Verbatim Split+Merge & Exact Character-Timeline Alignment
// ============================================================================

export interface CharTimeSlot {
  rawChar: string;
  normChar: string;
  start: number;
  end: number;
  cueIndex: number;
}

export interface VerbatimAiSentenceInput {
  text: string;
  translation?: string;
}

export interface AlignedSentence {
  start: number;
  end: number;
  text: string;
  translation?: string;
  startCueIndex: number;
  endCueIndex: number;
}

const ALIGN_SKIP_RE = /[\s\u3000。！？、，；：.,?!…「」『』()（）\[\]【】"'`´’‘”“・～〜\-—–·♪♫♬]/;

export function normalizeAlignChar(ch: string): string {
  const nfkc = ch.normalize('NFKC').toLowerCase();
  if (!nfkc || ALIGN_SKIP_RE.test(nfkc)) return '';
  return nfkc;
}

function extractAlignableChars(text: string): Array<{ rawChar: string; normChar: string }> {
  const out: Array<{ rawChar: string; normChar: string }> = [];
  for (const ch of text) {
    const norm = normalizeAlignChar(ch);
    if (norm) {
      out.push({ rawChar: ch, normChar: norm });
    }
  }
  return out;
}

export function stripPauseMarkers(text: string): string {
  return String(text || '')
    .replace(/\[PAUSE\s+[\d.]+s\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Builds a character-level timeline across cues[startIdx..endIdx], using word-level
 * TimedWord spans when available for sub-cue accuracy.
 */
export function buildCharTimeline(
  cues: SubtitleCue[],
  startIdx: number,
  endIdx: number
): CharTimeSlot[] {
  const slots: CharTimeSlot[] = [];
  for (let i = startIdx; i <= endIdx; i++) {
    const cue = cues[i];
    if (!cue) continue;
    const text = String(cue.ja || '').trim();
    if (!text || isNonSpeechSubtitle(text)) continue;

    if (Array.isArray(cue.words) && cue.words.length > 0) {
      for (const w of cue.words) {
        const wChars = extractAlignableChars(w.text);
        if (wChars.length === 0) continue;
        const wStart = Math.max(0, Number(w.start) || cue.start);
        const wEnd = Math.max(wStart + 0.04, Number(w.end) || wStart + 0.2);
        const step = (wEnd - wStart) / wChars.length;
        for (let k = 0; k < wChars.length; k++) {
          slots.push({
            rawChar: wChars[k].rawChar,
            normChar: wChars[k].normChar,
            start: wStart + k * step,
            end: wStart + (k + 1) * step,
            cueIndex: i,
          });
        }
      }
      continue;
    }

    const chars = extractAlignableChars(text);
    if (chars.length === 0) continue;
    const cStart = Math.max(0, Number(cue.start) || 0);
    const cEnd = Math.max(cStart + 0.1, Number(cue.end) || cStart + 1.5);
    const step = (cEnd - cStart) / chars.length;
    for (let k = 0; k < chars.length; k++) {
      slots.push({
        rawChar: chars[k].rawChar,
        normChar: chars[k].normChar,
        start: cStart + k * step,
        end: cStart + (k + 1) * step,
        cueIndex: i,
      });
    }
  }
  return slots;
}

/**
 * Formats a window of cues into a continuous transcript with `[PAUSE X.Xs]` markers
 * wherever acoustic gaps >= 0.35s occur (between words or between cues).
 */
export function buildPauseAnnotatedTranscript(
  cues: SubtitleCue[],
  startIdx: number,
  endIdx: number,
  lang: LearnLang,
  sanitize: (s: string, max: number) => string
): string {
  const tokens: string[] = [];
  let prevEnd: number | null = null;

  for (let i = startIdx; i <= endIdx; i++) {
    const cue = cues[i];
    if (!cue) continue;
    if (Array.isArray(cue.words) && cue.words.length > 0) {
      for (const w of cue.words) {
        const cleanW = sanitize(String(w.text || '').replace(/\s+/g, ' '), 150).trim();
        if (!cleanW) continue;
        if (prevEnd !== null) {
          const gap = w.start - prevEnd;
          if (gap >= 0.35) {
            tokens.push(`[PAUSE ${gap.toFixed(1)}s]`);
          }
        }
        tokens.push(cleanW);
        prevEnd = Math.max(prevEnd ?? 0, w.end);
      }
    } else {
      const cleanC = sanitize(String(cue.ja || '').replace(/\s+/g, ' '), 300).trim();
      if (!cleanC) continue;
      if (prevEnd !== null) {
        const gap = cue.start - prevEnd;
        if (gap >= 0.35) {
          tokens.push(`[PAUSE ${gap.toFixed(1)}s]`);
        }
      }
      tokens.push(cleanC);
      prevEnd = Math.max(prevEnd ?? 0, cue.end);
    }
  }

  // Join tokens cleanly respecting language spacing while keeping [PAUSE ...] spaced
  if (lang === 'en' || lang === 'ko') {
    return tokens.join(' ').replace(/\s+/g, ' ').trim();
  }
  let out = '';
  for (const tok of tokens) {
    if (tok.startsWith('[PAUSE ')) {
      out += ` ${tok} `;
    } else if (!out || out.endsWith(' ')) {
      out += tok;
    } else {
      const prevLast = out[out.length - 1];
      const nextFirst = tok[0];
      const needsSpace = /[A-Za-z0-9]$/.test(prevLast) && /^[A-Za-z0-9]/.test(nextFirst);
      out += (needsSpace ? ' ' : '') + tok;
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Deterministically aligns AI-resegmented verbatim sentences back onto exact character
 * timestamps from `cues[windowStart..windowEnd]`. Rejects hallucinated/truncated outputs
 * (`ok: false` if character coverage < 85%).
 */
export function alignVerbatimSentences(
  aiItems: VerbatimAiSentenceInput[],
  cues: SubtitleCue[],
  windowStart: number,
  windowEnd: number,
  lang: LearnLang
): { ok: boolean; coverage: number; aligned: AlignedSentence[] } {
  const timeline = buildCharTimeline(cues, windowStart, windowEnd);
  const cleanedInputs = aiItems
    .map((item) => ({
      text: joinSubtitleFragments([stripPauseMarkers(item.text)], lang),
      translation: item.translation ? stripPauseMarkers(item.translation) : undefined,
    }))
    .filter((item) => item.text.length > 0 && !isNonSpeechSubtitle(item.text));

  if (timeline.length === 0 || cleanedInputs.length === 0) {
    return { ok: false, coverage: 0, aligned: [] };
  }

  let cursor = 0;
  let matchedCount = 0;
  let totalAiChars = 0;
  const aligned: AlignedSentence[] = [];
  const LOOKAHEAD = 14;

  for (const item of cleanedInputs) {
    const sChars = extractAlignableChars(item.text);
    if (sChars.length === 0) continue;
    totalAiChars += sChars.length;

    let firstSlotIdx = -1;
    let lastSlotIdx = -1;

    for (let si = 0; si < sChars.length; si++) {
      const target = sChars[si].normChar;
      const nextTarget = si + 1 < sChars.length ? sChars[si + 1].normChar : null;

      let matchedIdx = -1;
      const maxSearch = Math.min(timeline.length - 1, cursor + LOOKAHEAD);

      if (cursor < timeline.length && timeline[cursor].normChar === target) {
        matchedIdx = cursor;
      } else {
        // Prefer 2-char anchor when skipping minor drift
        if (nextTarget) {
          for (let j = cursor + 1; j <= maxSearch - 1; j++) {
            if (timeline[j].normChar === target && timeline[j + 1].normChar === nextTarget) {
              matchedIdx = j;
              break;
            }
          }
        }
        if (matchedIdx === -1) {
          for (let j = cursor + 1; j <= maxSearch; j++) {
            if (timeline[j].normChar === target) {
              matchedIdx = j;
              break;
            }
          }
        }
      }

      if (matchedIdx !== -1) {
        if (firstSlotIdx === -1) firstSlotIdx = matchedIdx;
        lastSlotIdx = matchedIdx;
        cursor = matchedIdx + 1;
        matchedCount += 1;
      }
    }

    if (firstSlotIdx !== -1 && lastSlotIdx !== -1) {
      const startSlot = timeline[firstSlotIdx];
      const endSlot = timeline[lastSlotIdx];
      aligned.push({
        start: startSlot.start,
        end: Math.max(startSlot.start + 0.2, endSlot.end),
        text: item.text,
        translation: item.translation,
        startCueIndex: startSlot.cueIndex,
        endCueIndex: endSlot.cueIndex,
      });
    }
  }

  const coverage = matchedCount / timeline.length;
  const precision = totalAiChars > 0 ? matchedCount / totalAiChars : 0;
  if (aligned.length === 0 || coverage < 0.85 || precision < 0.85) {
    return { ok: false, coverage, aligned: [] };
  }

  // Enforce strict monotonic timestamps without overlap
  for (let i = 0; i < aligned.length; i++) {
    const cur = aligned[i];
    if (i > 0 && cur.start < aligned[i - 1].start) {
      cur.start = aligned[i - 1].end;
    }
    if (i > 0 && aligned[i - 1].end > cur.start) {
      aligned[i - 1].end = Math.max(aligned[i - 1].start + 0.15, cur.start);
    }
    if (cur.end < cur.start + 0.15) {
      cur.end = cur.start + 0.15;
    }
  }

  return { ok: true, coverage, aligned };
}

/**
 * Decides which aligned items from the current window to emit and where to set the
 * next window cursor. Prevents duplicating prefix sentences when a boundary cue was
 * split into multiple aligned items.
 */
export function commitAlignedWindowWithOverlap(
  windowAligned: AlignedSentence[],
  cursor: number,
  windowEnd: number,
  isLastOrFollowedByNonSpeech: boolean
): { emit: AlignedSentence[]; nextCursor: number } {
  if (isLastOrFollowedByNonSpeech || windowAligned.length <= 1) {
    return { emit: windowAligned, nextCursor: windowEnd + 1 };
  }

  let cutIdx = windowAligned.length - 1;
  let rewindCue = windowAligned[cutIdx].startCueIndex;
  while (cutIdx > 0 && windowAligned[cutIdx - 1].endCueIndex >= rewindCue) {
    cutIdx -= 1;
    rewindCue = Math.min(rewindCue, windowAligned[cutIdx].startCueIndex);
  }

  if (cutIdx > 0 && rewindCue > cursor && rewindCue <= windowEnd) {
    return {
      emit: windowAligned.slice(0, cutIdx),
      nextCursor: rewindCue,
    };
  }

  return { emit: windowAligned, nextCursor: windowEnd + 1 };
}

/**
 * Deterministic fallback when AI output fails validation or rate-limits:
 * splits/merges cues at acoustic pauses and natural sentence endings.
 */
export function heuristicResegmentCues(
  cues: SubtitleCue[],
  windowStart: number,
  windowEnd: number,
  lang: LearnLang
): AlignedSentence[] {
  const groups = heuristicGroupWindow(cues, windowStart, windowEnd, lang);
  return groups.map(([a, b]) => {
    const slice = cues.slice(a, b + 1);
    const start = slice[0]?.start ?? 0;
    const end = Math.max(start + 0.2, slice[slice.length - 1]?.end ?? start + 1);
    const text = joinSubtitleFragments(
      slice.map((c) => c.ja),
      lang
    );
    return {
      start,
      end,
      text,
      startCueIndex: a,
      endCueIndex: b,
    };
  });
}

export function getLangVerbatimResegmentRules(lang: LearnLang): string {
  switch (lang) {
    case 'en':
      return 'Split fused clauses or rapid speaker turns into separate standalone English sentences, and add natural punctuation (., ?, !, ,).';
    case 'ko':
      return 'Split glued Korean utterances into standalone sentences at verb endings (요/다/까/죠/습니다) and [PAUSE] markers, adding natural punctuation (. ? ! ,).';
    case 'zh':
      return 'Split glued Chinese utterances into standalone sentences at clause boundaries (了/吗/呢/吧) and [PAUSE] markers, adding natural punctuation (。？！、).';
    case 'ja':
    default:
      return 'Split glued Japanese speaker turns (e.g. "だめよ 分かってる" or "行ってきます お行儀よくね") into separate standalone sentences, join broken words across boundaries, and add natural Japanese punctuation (。！？、).';
  }
}
