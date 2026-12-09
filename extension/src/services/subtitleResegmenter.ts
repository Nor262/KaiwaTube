/**
 * Tier-1 YouTube Subtitle Parser & Acoustic/Linguistic Resegmenter (Zero-AI).
 * Extracts word-level timestamps from YouTube `json3` / `srv3` payloads and
 * resegments rolling ASR chunks into clean, natural utterances.
 */

export type ResegmentLang = 'ja' | 'en' | 'ko' | 'zh';

export interface TimedWord {
  text: string;
  start: number;
  end: number;
  carryoverCandidate?: boolean;
}

export interface ResegmentedCue {
  start: number;
  end: number;
  text: string;
  words: TimedWord[];
}

const NON_SPEECH_RE =
  /^[\s♪♫♬]*(?:\[[^\]]{1,40}\]|\([^)]{1,40}\)|【[^】]{1,40}】|[♪♫♬]+)+[\s♪♫♬]*$/;

export function isNonSpeechText(text: string): boolean {
  const clean = (text || '').trim();
  if (!clean) return true;
  return NON_SPEECH_RE.test(clean);
}

function decodeHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    });
}

export function joinWordFragments(fragments: string[], lang: ResegmentLang): string {
  const parts = fragments
    .map((f) => String(f || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];

  if (lang === 'en' || lang === 'ko') {
    let out = parts[0];
    for (let i = 1; i < parts.length; i++) {
      const next = parts[i];
      if (lang === 'en' && /[A-Za-z]-$/.test(out) && /^[a-z]/.test(next)) {
        out = out.slice(0, -1) + next;
        continue;
      }
      if (/^[,.;:!?)\]】」』、。]/.test(next)) {
        out += next;
      } else {
        out += ` ${next}`;
      }
    }
    return out.replace(/\s+/g, ' ').trim();
  }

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

function estimateWordDurationSec(text: string, lang: ResegmentLang): number {
  const len = text.replace(/\s+/g, '').length;
  if (len === 0) return 0.15;
  const secPerChar = lang === 'ja' || lang === 'zh' ? 0.15 : 0.065;
  return Math.max(0.16, Math.min(1.35, len * secPerChar));
}

function splitTextIntoProportionallyTimedWords(
  text: string,
  start: number,
  end: number,
  lang: ResegmentLang = 'ja'
): TimedWord[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const safeEnd = Math.max(start + 0.1, end);
  if (isNonSpeechText(clean)) {
    return [{ text: clean, start, end: safeEnd }];
  }
  let rawParts = clean.split(/\s+/).filter(Boolean);
  if (rawParts.length <= 1) {
    const punctParts = clean
      .split(/(?<=[。！？!?])(?![」』）】"'”’。！？!?])/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (punctParts.length > 1) {
      rawParts = punctParts;
    } else {
      return [{ text: clean, start, end: safeEnd }];
    }
  } else if (lang === 'en' || lang === 'ko') {
    // Also split space-delimited chunks that contain internal sentence punctuation (e.g. "Yes.What?" or multi-word segs).
    const expanded: string[] = [];
    for (const part of rawParts) {
      const sub = part
        .split(/(?<=[。！？!?])(?![」』）】"'”’。！？!?])/)
        .map((p) => p.trim())
        .filter(Boolean);
      if (sub.length > 1) {
        expanded.push(...sub);
      } else {
        expanded.push(part);
      }
    }
    rawParts = expanded;
  }
  const totalChars = rawParts.reduce((sum, p) => sum + Math.max(1, p.length), 0);
  const totalDur = safeEnd - start;
  const out: TimedWord[] = [];
  let cursor = start;
  for (let i = 0; i < rawParts.length; i++) {
    const part = rawParts[i];
    const share = Math.max(1, part.length) / totalChars;
    const wEnd = i === rawParts.length - 1 ? safeEnd : cursor + totalDur * share;
    out.push({ text: part, start: cursor, end: Math.max(cursor + 0.04, wEnd) });
    cursor = wEnd;
  }
  return out;
}

function splitSegmentOnInternalSentencePunct(
  text: string,
  start: number,
  end: number,
  lang: ResegmentLang
): TimedWord[] | null {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || isNonSpeechText(clean)) return null;
  let parts: string[];
  if (lang === 'ja' || lang === 'zh') {
    parts = clean
      .split(/(?<=[。！？!?])(?![」』）】"'”’。！？!?])/)
      .map((p) => p.trim())
      .filter(Boolean);
  } else {
    parts = clean
      .split(/(?<!\b(?:Mr|Mrs|Ms|Dr|Prof|Jr|Sr|St|vs))(?<=[.!?])(?:\s+)/)
      .map((p) => p.trim())
      .filter(Boolean);
  }
  if (parts.length <= 1) return null;
  const safeEnd = Math.max(start + 0.08, end);
  const totalChars = parts.reduce((sum, p) => sum + Math.max(1, p.length), 0);
  const totalDur = safeEnd - start;
  const out: TimedWord[] = [];
  let cursor = start;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const share = Math.max(1, part.length) / totalChars;
    const wEnd = i === parts.length - 1 ? safeEnd : cursor + totalDur * share;
    out.push({ text: part, start: cursor, end: Math.max(cursor + 0.04, wEnd) });
    cursor = wEnd;
  }
  return out;
}

function isPlausibleCarryoverToken(text: string, lang: ResegmentLang): boolean {
  const clean = (text || '').trim();
  if (!clean || isNonSpeechText(clean)) return false;
  if (isPurePunctuation(clean)) return true;
  const body = clean.replace(/[。！？、，,.!?…]+$/, '');
  if (!body) return true;
  // Multi-word or comma/period-containing segments are whole phrases, not single carryover tokens.
  if (/[\s。！？、，,.!?…]/.test(body)) return false;
  if (lang === 'ja' || lang === 'zh') {
    return body.length <= 6;
  }
  return body.length <= 14;
}

/**
 * Parses YouTube `fmt=json3` caption payload preserving exact word-level `tOffsetMs` timings.
 */
export function parseJson3TimedWords(
  payload: any,
  lang: ResegmentLang = 'ja'
): { words: TimedWord[]; hasWordTimings: boolean } {
  const events = Array.isArray(payload?.events) ? payload.events : [];
  const rawWords: TimedWord[] = [];
  let hasWordTimings = false;

  for (const ev of events) {
    if (!ev || typeof ev !== 'object' || !Array.isArray(ev.segs)) continue;
    const baseMs = Number(ev.tStartMs);
    if (!Number.isFinite(baseMs)) continue;
    const durMs = Math.max(200, Number(ev.dDurationMs) || 2000);
    const evEndSec = (baseMs + durMs) / 1000;

    const nonEmptySegs = ev.segs
      .map((seg: any) => ({
        text: decodeHtmlEntities(String(seg?.utf8 || '')).replace(/\n/g, ' ').trim(),
        offsetMs: Number.isFinite(Number(seg?.tOffsetMs)) ? Number(seg.tOffsetMs) : null,
      }))
      .filter((s: { text: string }) => s.text.length > 0);

    if (nonEmptySegs.length === 0) continue;

    const eventHasOffsets = nonEmptySegs.some(
      (s: { offsetMs: number | null }) => s.offsetMs !== null && s.offsetMs > 0
    );
    if (eventHasOffsets) {
      hasWordTimings = true;
      for (let i = 0; i < nonEmptySegs.length; i++) {
        const cur = nonEmptySegs[i];
        const next = nonEmptySegs[i + 1];
        const wStart = Math.max(0, (baseMs + (cur.offsetMs ?? 0)) / 1000);
        const estEnd = wStart + estimateWordDurationSec(cur.text, lang);
        const nextStart =
          next && next.offsetMs !== null
            ? Math.max(wStart + 0.05, (baseMs + next.offsetMs) / 1000)
            : evEndSec;
        const wEnd = Math.max(wStart + 0.05, Math.min(nextStart, Math.min(evEndSec, estEnd)));
        const splitMulti = splitSegmentOnInternalSentencePunct(cur.text, wStart, wEnd, lang);
        if (splitMulti) {
          rawWords.push(...splitMulti);
          continue;
        }
        const isCarryoverCandidate =
          i === 0 &&
          (cur.offsetMs ?? 0) === 0 &&
          next !== undefined &&
          next.offsetMs !== null &&
          next.offsetMs >= 850 &&
          next.offsetMs <= 1150 &&
          isPlausibleCarryoverToken(cur.text, lang);
        rawWords.push({
          text: cur.text,
          start: wStart,
          end: wEnd,
          ...(isCarryoverCandidate ? { carryoverCandidate: true } : {}),
        });
      }
    } else {
      const joined = joinWordFragments(
        nonEmptySegs.map((s: { text: string }) => s.text),
        lang
      );
      const startSec = Math.max(0, baseMs / 1000);
      rawWords.push(...splitTextIntoProportionallyTimedWords(joined, startSec, evEndSec, lang));
    }
  }

  return { words: normalizeTimedWords(rawWords, lang), hasWordTimings };
}

/**
 * Parses YouTube `srv3` / standard XML captions preserving `<s t="...">` word offsets.
 */
export function parseSrv3XmlTimedWords(
  xmlText: string,
  lang: ResegmentLang = 'ja'
): { words: TimedWord[]; hasWordTimings: boolean } {
  const rawWords: TimedWord[] = [];
  let hasWordTimings = false;
  if (!xmlText) return { words: [], hasWordTimings: false };

  const pMatches = [...xmlText.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)];
  if (pMatches.length > 0) {
    for (const match of pMatches) {
      const attrs = match[1] || '';
      const inner = match[2] || '';
      const tMatch = attrs.match(/\bt="(\d+(?:\.\d+)?)"/);
      if (!tMatch) continue;
      const dMatch = attrs.match(/\bd="(\d+(?:\.\d+)?)"/);
      const baseMs = Number(tMatch[1]);
      const durMs = dMatch ? Math.max(200, Number(dMatch[1])) : 2500;
      const evEndSec = (baseMs + durMs) / 1000;

      const sMatches = [...inner.matchAll(/<s\b([^>]*)>([\s\S]*?)<\/s>/gi)];
      if (sMatches.length > 0) {
        const segs = sMatches
          .map((sm) => {
            const sAttrs = sm[1] || '';
            const stMatch = sAttrs.match(/\bt="(\d+(?:\.\d+)?)"/);
            return {
              text: decodeHtmlEntities((sm[2] || '').replace(/<[^>]+>/g, ' '))
                .replace(/\s+/g, ' ')
                .trim(),
              offsetMs: stMatch ? Number(stMatch[1]) : null,
            };
          })
          .filter((s) => s.text.length > 0);

        if (segs.some((s) => s.offsetMs !== null && s.offsetMs > 0)) {
          hasWordTimings = true;
          for (let i = 0; i < segs.length; i++) {
            const cur = segs[i];
            const next = segs[i + 1];
            const wStart = Math.max(0, (baseMs + (cur.offsetMs ?? 0)) / 1000);
            const estEnd = wStart + estimateWordDurationSec(cur.text, lang);
            const nextStart =
              next && next.offsetMs !== null
                ? Math.max(wStart + 0.05, (baseMs + next.offsetMs) / 1000)
                : evEndSec;
            const wEnd = Math.max(wStart + 0.05, Math.min(nextStart, Math.min(evEndSec, estEnd)));
            const splitMulti = splitSegmentOnInternalSentencePunct(cur.text, wStart, wEnd, lang);
            if (splitMulti) {
              rawWords.push(...splitMulti);
              continue;
            }
            const isCarryoverCandidate =
              i === 0 &&
              (cur.offsetMs ?? 0) === 0 &&
              next !== undefined &&
              next.offsetMs !== null &&
              next.offsetMs >= 850 &&
              next.offsetMs <= 1150 &&
              isPlausibleCarryoverToken(cur.text, lang);
            rawWords.push({
              text: cur.text,
              start: wStart,
              end: wEnd,
              ...(isCarryoverCandidate ? { carryoverCandidate: true } : {}),
            });
          }
          continue;
        }
      }

      const plain = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
      if (plain) {
        rawWords.push(
          ...splitTextIntoProportionallyTimedWords(plain, Math.max(0, baseMs / 1000), evEndSec, lang)
        );
      }
    }
    return { words: normalizeTimedWords(rawWords, lang), hasWordTimings };
  }

  const textMatches = [...xmlText.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/gi)];
  for (const match of textMatches) {
    const attrs = match[1] || '';
    const sMatch = attrs.match(/\bstart="([^"]+)"/);
    if (!sMatch) continue;
    const dMatch = attrs.match(/\bdur="([^"]+)"/);
    const start = Number(sMatch[1]);
    const dur = dMatch ? Number(dMatch[1]) : 2.5;
    if (!Number.isFinite(start)) continue;
    const plain = decodeHtmlEntities((match[2] || '').replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (plain) {
      rawWords.push(
        ...splitTextIntoProportionallyTimedWords(
          plain,
          Math.max(0, start),
          Math.max(start + 0.1, start + (Number.isFinite(dur) ? dur : 2.5)),
          lang
        )
      );
    }
  }
  return { words: normalizeTimedWords(rawWords, lang), hasWordTimings };
}

function normalizeTimedWords(words: TimedWord[], lang: ResegmentLang): TimedWord[] {
  const sorted = words
    .filter((w) => w.text.trim().length > 0 && Number.isFinite(w.start))
    .sort((a, b) => a.start - b.start);

  const out: TimedWord[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const cur = { ...sorted[i] };
    const next = sorted[i + 1];
    const maxEstEnd = cur.start + estimateWordDurationSec(cur.text, lang) * 1.4;
    if (cur.end > maxEstEnd) {
      cur.end = maxEstEnd;
    }
    if (next && cur.end > next.start) {
      cur.end = Math.max(cur.start + 0.04, next.start);
    }
    if (cur.end < cur.start + 0.04) {
      cur.end = cur.start + 0.04;
    }
    out.push(cur);
  }
  return out;
}

const PURE_PUNCTUATION_RE = /^[。！？、，；：.,?!…「」『』()（）\[\]【】"'”’]+$/;

const JA_SENTENCE_END_RE =
  /(?:[。！？…?!]|です|ます|ました|ません|でした|ましょう|ください|ございます|いたします|だよ|だね|ですよ|ますね|かな|よね|だめよ|分かってる|わかってる|てるよ|ている|てる|てた|くるよ|いくよ|行くんだ|んだ|んだよ|んだね|んでしょ|でしょ|でしょう|のよ|なの|ないよ|いいよ|てきます|きます|てくるわ|くるわ|手伝うわ|だわ|わね|しょう|ろう|もらおう|あげよう|しまおう|しよう|行こう|いこう|来よう|見よう|食べよう|飲もう|読もう|書こう|話そう|待とう|帰ろう|遊ぼう|泳ごう|やろう|だろ|だろう|かよ|もん|じゃん|てよ|わよ|ぞ|ぜ|よ|ね)["'”’」』）】]*$/;

const JA_EXPLANATORY_NO_END_RE = /(?:た|く|る|い|う|す|つ|む|ぶ|ぐ)の["'”’」』）】]*$/;
const JA_POSSESSIVE_NO_FALSE_RE =
  /(?:(?:[0-9０-９一二三四五六七八九十いく]|ひと|ふた|みっ|よっ|いつ|むっ|なな|やっ|ここの|べ)つの|(?:あなた|あした|明日|きた|した|下|ぼく|僕|おおく|多く|ちかく|近く|とおく|遠く|おく|奥|きょう|今日|きのう|昨日|ふつう|普通|むこう|向こう|ほう|方)の)["'”’」』）】]*$/;

const JA_EXACT_INTERJECTION_RE =
  /^(?:あ|あっ|あー|ああ|あい|う|うっ|うー|うわ|え|えっ|えー|ええ|お|おっ|おー|おお|はい|うん|いや|いいえ|へえ|ほお|ほぉ|あら|あらら+|よし|わあ|わー|ねえ|おい)[。！？…?!]*$/;

const JA_COMPLETE_STANDALONE_RE =
  /^(?:はい|うん|いや|いいえ|あい|おお|へえ|ほお|ほぉ|あら|あらら+|よし|よろしく|いらっしゃい|ありがとう|すみません|ごめん|ただいま|おかえり|お帰り|おはよう|こんにちは|こんばんは|さようなら|じゃあね|バイバイ|何何|なになに)[。！？…?!]*$/;

const JA_TURN_STARTER_PREFIX_RE =
  /^(?:じゃ|じゃあ|でも|だけど|えっ|えー|あっ|あー|うん|はい|いや|いいえ|ちょっと|ねえ|おい|あの|その|まあ|ほら|さて|ほぉ|ほお|へえ|あら|いやあ|いやー|それじゃ|おっ|おお|うわ|わあ)/;

const KO_SENTENCE_END_RE =
  /(?:[.!?…]|요|다|까|죠|네|군|구나|세요|습니다|ㅂ니다|거든|잖아)["'”’)]*$/;

const ZH_SENTENCE_END_RE = /(?:[。！？…?!]|吗|呢|吧|啊|呀|哦|嘛|啦|了)["'”’」』）】]*$/;

const JA_WEAK_ENDING_RE =
  /(?:だ|か|な|た|わ|いい|ない|たい|らしい|ほしい|(?:んだ|んです|た|ない)けど|(?:んだ|んです|た|ない)けれど|ってば|てよ|いよ)["'”’」』）】]*$/;

const JA_WEAK_ENDING_FALSE_RE =
  /(?:ていうか|っていうか|というか|なんか|とか|ほか|いつか|どこか|だれか|誰か|なにか|何か|自然な|不自然な|綺麗な|きれいな|簡単な|大切な|好きな|嫌な|いろんな|どんな|こんな|そんな|あんな|大きな|小さな)["'”’」』）】]*$/;

const JA_VOCATIVE_END_RE = /(?:ちゃん|さん|くん|君)["'”’」』）】]*$/;

const JA_TRAILING_PARTICLE_RE =
  /^(?:よ|ね|よね|か|な|の|わ|わよ|ぞ|ぜ|さ|かな|もん|じゃん|よな|のか|のだ|んだ|から|けど|けれど|のに|ので|でしょ|でしょう|だろ|だろう|に|を|が|は|で|と|へ|も|た|だ|て|ん)[。！？…?!]*$/;

// Only tokens that can plausibly start an interjection/turn (e.g. よ伸びた) may ever merge forward.
const JA_FORWARD_MERGEABLE_PARTICLE_RE = /^(?:よ|ね|な|さ|わ|か)[。！？…?!]*$/;

// Strictly post-positional particles/auxiliaries that cannot begin a new Japanese sentence on short pauses.
const JA_STRICT_POSTPOSITION_RE =
  /^(?:に|を|が|は|へ|も|や|て|てた|てる|ている|てく|ていく|てくる|てきた|てきます|てしまう|ちゃう|じゃう|た|たら|から|まで|より|だけ|ばかり|ほど|くらい|ぐらい|など|って|けど|けれど|けれども|のに|ので|られる|られた|させる|させた|ば|れば|さん|くん|君|ちゃん|様|さま|たち|達)[。！？…?!]*$/;

const JA_BACKWARD_CONTINUATION_RE =
  /^(?:に|を|が|は|で|と|の|へ|も|や|から|まで|より|だけ|ばかり|ほど|くらい|ぐらい|など|って|て|てた|てる|ている|てく|ていく|てくる|てきた|てきます|てしまう|ちゃう|じゃう|た|だ|たら|だろ|だろう|です|ます|ました|ません|でした|でしょう|でしょ|ない|なかった|ぬ|ん|んだ|んだよ|んだね|のか|のだ|のに|ので|けど|けれど|けれども|だが|しかし|よ|ね|よね|よな|ぞ|ぜ|わ|わよ|か|かな|かも|な|なあ|さ|もん|じゃん|くれ|くれる|くれた|もらう|もらおう|もらった|やろう|あげる|あげよう|しまう|しまおう|よう|り|たり|だり|ば|れば|られる|られた|させる|させた|さん|くん|君|ちゃん|様|さま|たち|達)[。！？…?!]*$/;

const JA_SOKUON_SUFFIX_RE = /^(?:た|て|だ|で|てた|てる|ている|てます|てました)[。！？…?!]*$/;
const KO_TRAILING_PARTICLE_RE = /^(?:요|다|까|죠|네|군|구나|야|지)[.!?…]*$/;
const ZH_TRAILING_PARTICLE_RE = /^(?:吗|呢|吧|啊|呀|哦|嘛|啦|了)[。！？…?!]*$/;

function isPurePunctuation(text: string): boolean {
  const t = (text || '').trim();
  return t.length > 0 && PURE_PUNCTUATION_RE.test(t);
}

function isJaTurnStarter(text: string): boolean {
  const t = (text || '').trim();
  if (!t) return false;
  return JA_EXACT_INTERJECTION_RE.test(t) || JA_TURN_STARTER_PREFIX_RE.test(t);
}

function isStandaloneInterjectionOrGreeting(text: string, lang: ResegmentLang): boolean {
  const t = (text || '').trim();
  if (!t) return false;
  if (lang === 'ja') {
    return JA_EXACT_INTERJECTION_RE.test(t) || JA_COMPLETE_STANDALONE_RE.test(t);
  }
  return false;
}

function isCompleteStandaloneUtterance(text: string, lang: ResegmentLang): boolean {
  const t = (text || '').trim();
  if (!t) return false;
  if (lang === 'ja') {
    return JA_COMPLETE_STANDALONE_RE.test(t);
  }
  return false;
}

function isTrailingParticleOnly(text: string, lang: ResegmentLang): boolean {
  const t = (text || '').trim();
  if (!t) return false;
  if (isPurePunctuation(t)) return true;
  if (lang === 'ja') return JA_TRAILING_PARTICLE_RE.test(t);
  if (lang === 'ko') return KO_TRAILING_PARTICLE_RE.test(t);
  if (lang === 'zh') return ZH_TRAILING_PARTICLE_RE.test(t);
  return false;
}

function isContinuationNextWord(wordText: string, lang: ResegmentLang): boolean {
  const t = (wordText || '').trim();
  if (!t) return false;
  if (isPurePunctuation(t)) return true;
  if (lang === 'ja') return JA_BACKWARD_CONTINUATION_RE.test(t);
  if (lang === 'ko') return KO_TRAILING_PARTICLE_RE.test(t);
  if (lang === 'zh') return ZH_TRAILING_PARTICLE_RE.test(t);
  return false;
}

function isBackwardCarryover(
  wordText: string,
  prevText: string,
  nextText: string,
  lang: ResegmentLang
): boolean {
  const t = (wordText || '').trim();
  if (!t) return false;
  if (isPurePunctuation(t)) return true;
  if (lang === 'ja') {
    const prevClean = (prevText || '').trim();
    // Never attach any spoken token backward across terminal sentence punctuation (e.g. ちょっと大きいな。 + な).
    if (!prevClean || endsWithPunctuation(prevClean)) return false;
    // Pure interjections & standalone greetings never glue backward across a pause.
    if (isStandaloneInterjectionOrGreeting(t, lang)) return false;
    // Volitional 'う' only attaches after an o-row kana stem (e.g. 行こ + う).
    if (/^う[。！？…?!]*$/.test(t)) {
      return /[おこそとのほもよろごぞどぼぽ]$/.test(prevClean);
    }
    if (JA_BACKWARD_CONTINUATION_RE.test(t)) return true;
    if (isJaTurnStarter(t)) return false;
    // If the following word is a suffix/particle of `t` (e.g. 静か + さん), keep `t` forward.
    if (isContinuationNextWord(nextText, lang)) return false;
    if (endsWithNaturalEnding(prevClean, lang)) return false;
    if (isStandaloneInterjectionOrGreeting(prevClean, lang)) return false;
    if (t.length <= 3) return true;
    // Reattach split compound Katakana/Kanji nouns (e.g. ハウス + ロボット, 自動 + ドア).
    if (
      prevClean.length <= 6 &&
      t.length <= 5 &&
      /^[\p{sc=Katakana}\p{sc=Han}]+$/u.test(t) &&
      /[\p{sc=Katakana}\p{sc=Han}]$/u.test(prevClean)
    ) {
      return true;
    }
    return false;
  }
  return isTrailingParticleOnly(t, lang);
}

function mergeOrphanParticleCues(cues: ResegmentedCue[], lang: ResegmentLang): ResegmentedCue[] {
  const working = cues.map((c) => ({ ...c, words: [...c.words] }));
  const merged: ResegmentedCue[] = [];

  for (let i = 0; i < working.length; i++) {
    const cur = working[i];
    if (!isNonSpeechText(cur.text) && isTrailingParticleOnly(cur.text, lang)) {
      const prev =
        merged.length > 0 && !isNonSpeechText(merged[merged.length - 1].text)
          ? merged[merged.length - 1]
          : null;
      const next =
        i + 1 < working.length && !isNonSpeechText(working[i + 1].text)
          ? working[i + 1]
          : null;
      const prevWordEnd =
        prev && prev.words.length > 0 ? prev.words[prev.words.length - 1].end : prev?.end;
      const curWordEnd = cur.words.length > 0 ? cur.words[cur.words.length - 1].end : cur.end;
      const gapPrev = prev && prevWordEnd !== undefined ? Math.max(0, cur.start - prevWordEnd) : Infinity;
      const gapNext = next ? Math.max(0, next.start - curWordEnd) : Infinity;

      if (isPurePunctuation(cur.text)) {
        if (prev) {
          prev.end = Math.max(prev.end, cur.end);
          prev.words = [...prev.words, ...cur.words];
          prev.text = joinWordFragments(
            prev.words.map((w) => w.text),
            lang
          );
        }
        // Drop orphan punctuation with no preceding spoken cue (e.g. after [笑い] or at start of video).
        continue;
      }

      const canMergeForward =
        lang === 'ja' &&
        !endsWithPunctuation(cur.text) &&
        JA_FORWARD_MERGEABLE_PARTICLE_RE.test(cur.text.trim());
      if (
        canMergeForward &&
        next &&
        ((gapNext <= 0.45 && gapNext * 1.4 < gapPrev) ||
          (prev && endsWithPunctuation(prev.text) && /^ん/.test(next.text.trim()) && gapNext <= 1.6))
      ) {
        next.start = cur.start;
        next.words = [...cur.words, ...next.words];
        next.text = joinWordFragments(
          next.words.map((w) => w.text),
          lang
        );
        continue;
      }
      if (
        prev &&
        !endsWithPunctuation(prev.text) &&
        (gapPrev <= 1.65 || (gapPrev <= 2.4 && prev.text.length <= 8))
      ) {
        prev.end = cur.end;
        prev.words = [...prev.words, ...cur.words];
        prev.text = joinWordFragments(
          prev.words.map((w) => w.text),
          lang
        );
        continue;
      }
    }
    merged.push(cur);
  }

  // Final monotonic non-overlap pass across emitted cues (e.g. events starting 10ms apart).
  for (let i = 1; i < merged.length; i++) {
    const prev = merged[i - 1];
    const cur = merged[i];
    if (cur.start < prev.start) {
      cur.start = prev.start;
    }
    if (prev.end > cur.start) {
      if (cur.start > prev.start) {
        prev.end = cur.start;
      } else {
        cur.start = prev.end;
      }
    }
    if (cur.end < cur.start + 0.04) {
      cur.end = cur.start + 0.04;
    }
  }

  return merged;
}

function endsWithPunctuation(text: string): boolean {
  return /[。！？.!?…]["'”’」』）】]*$/.test((text || '').trim());
}

function endsWithJaExplanatoryNo(text: string): boolean {
  const t = (text || '').trim();
  if (t.length < 4) return false;
  if (!JA_EXPLANATORY_NO_END_RE.test(t)) return false;
  return !JA_POSSESSIVE_NO_FALSE_RE.test(t);
}

function endsWithNaturalEnding(text: string, lang: ResegmentLang): boolean {
  const t = (text || '').trim();
  if (!t) return false;
  if (endsWithPunctuation(t)) return true;
  if (lang === 'ja') return JA_SENTENCE_END_RE.test(t) || endsWithJaExplanatoryNo(t);
  if (lang === 'ko') return KO_SENTENCE_END_RE.test(t);
  if (lang === 'zh') return ZH_SENTENCE_END_RE.test(t);
  return false;
}

function hasWeakJaSentenceEnding(text: string): boolean {
  const t = (text || '').trim();
  if (!t || !JA_WEAK_ENDING_RE.test(t)) return false;
  return !JA_WEAK_ENDING_FALSE_RE.test(t);
}

/**
 * Tier-1 Heuristic Word-Level Resegmenter:
 * Rebuilds clean utterances from word-level timings using acoustic pauses,
 * sentence-ending punctuation/particles, dialogue turn starters, and length caps.
 */
export function resegmentTimedWords(
  words: TimedWord[],
  lang: ResegmentLang = 'ja'
): ResegmentedCue[] {
  const cleanWords = normalizeTimedWords(words, lang);
  if (cleanWords.length === 0) return [];

  const isCjk = lang === 'ja' || lang === 'zh';
  const maxChars = isCjk ? 34 : 84;
  const hardMaxChars = isCjk ? 48 : 115;
  const maxDurSec = 6.8;
  const strongPauseSec = 0.65;
  const endingPauseSec = 0.28;

  const out: ResegmentedCue[] = [];
  let buf: TimedWord[] = [];

  const flush = (nextStart?: number) => {
    if (buf.length === 0) return;
    const text = joinWordFragments(
      buf.map((w) => w.text),
      lang
    );
    if (text) {
      const start = buf[0].start;
      const wordEnd = Math.max(start + 0.04, buf[buf.length - 1].end);
      // Give the last word a natural 0.30s breathing tail without overlapping the next cue.
      const desiredEnd = Math.max(start + 0.15, wordEnd + 0.3);
      const end =
        nextStart !== undefined
          ? Math.max(
              start + 0.04,
              Math.min(nextStart, Math.max(wordEnd, Math.min(desiredEnd, nextStart - 0.05)))
            )
          : desiredEnd;
      out.push({ start, end, text, words: buf });
    }
    buf = [];
  };

  for (let i = 0; i < cleanWords.length; i++) {
    const cur = cleanWords[i];
    const curNonSpeech = isNonSpeechText(cur.text);

    if (curNonSpeech) {
      flush(cur.start);
      const nextWord = cleanWords[i + 1];
      const rawNonSpeechEnd = Math.max(cur.start + 0.3, cur.end);
      const safeNonSpeechEnd = nextWord
        ? Math.min(rawNonSpeechEnd, Math.max(cur.start + 0.08, nextWord.start))
        : rawNonSpeechEnd;
      out.push({
        start: cur.start,
        end: safeNonSpeechEnd,
        text: cur.text,
        words: [cur],
      });
      continue;
    }

    const next = cleanWords[i + 1];

    // YouTube ASR `json3` frequently flushes the last carryover word of an overflowing line at tOffsetMs=0
    // followed by a synthetic ~1000ms window-init offset on the next word.
    if (cur.carryoverCandidate && next && !isNonSpeechText(next.text)) {
      let handleCarryoverStandaloneOrForward = true;
      if (buf.length > 0) {
        const bufText = joinWordFragments(
          buf.map((w) => w.text),
          lang
        );
        if (isBackwardCarryover(cur.text, bufText, next.text, lang)) {
          const attachedEnd = Math.min(next.start - 0.05, buf[buf.length - 1].end + 0.25);
          buf.push({
            text: cur.text,
            start: buf[buf.length - 1].end,
            end: Math.max(buf[buf.length - 1].end + 0.05, attachedEnd),
          });
          flush(next.start);
          continue;
        }
        const gapFromBuf = Math.max(0, cur.start - buf[buf.length - 1].end);
        const shouldFlushBufBeforeCur =
          gapFromBuf >= strongPauseSec ||
          endsWithPunctuation(bufText) ||
          (endsWithNaturalEnding(bufText, lang) &&
            (gapFromBuf >= endingPauseSec ||
              (lang === 'ja' && isJaTurnStarter(cur.text)))) ||
          (isStandaloneInterjectionOrGreeting(cur.text, lang) && gapFromBuf >= 0.25);
        if (shouldFlushBufBeforeCur) {
          flush(cur.start);
        } else {
          // `cur` is continuing the active in-progress clause (not a new turn after a pause); let normal loop handle it.
          handleCarryoverStandaloneOrForward = false;
        }
      } else if (out.length > 0 && !isNonSpeechText(out[out.length - 1].text)) {
        const prevCue = out[out.length - 1];
        if (isBackwardCarryover(cur.text, prevCue.text, next.text, lang)) {
          const gapToCur = cur.start - prevCue.end;
          const tailStart = prevCue.end;
          const tailEnd =
            gapToCur <= 0.6
              ? Math.max(prevCue.end + 0.08, Math.min(next.start - 0.05, cur.end))
              : Math.min(next.start - 0.05, prevCue.end + 0.25);
          prevCue.words.push({
            text: cur.text,
            start: tailStart,
            end: Math.max(tailStart + 0.05, tailEnd),
          });
          prevCue.end = Math.max(prevCue.end, tailEnd);
          prevCue.text = joinWordFragments(
            prevCue.words.map((w) => w.text),
            lang
          );
          continue;
        }
      } else if (
        lang === 'ja' &&
        out.length >= 2 &&
        isNonSpeechText(out[out.length - 1].text) &&
        !isNonSpeechText(out[out.length - 2].text)
      ) {
        // Recover a mandatory sokuon verb suffix (e.g. 分かっ + [音楽] + た) flushed after a BGM tag.
        const prevSpoken = out[out.length - 2];
        const sfxCue = out[out.length - 1];
        if (/っ$/.test(prevSpoken.text) && JA_SOKUON_SUFFIX_RE.test(cur.text)) {
          const tailStart = prevSpoken.end;
          const tailEnd = Math.min(sfxCue.start - 0.05, prevSpoken.end + 0.25);
          prevSpoken.words.push({
            text: cur.text,
            start: tailStart,
            end: Math.max(tailStart + 0.05, tailEnd),
          });
          prevSpoken.end = Math.max(prevSpoken.end, tailEnd);
          prevSpoken.text = joinWordFragments(
            prevSpoken.words.map((w) => w.text),
            lang
          );
          continue;
        }
      }

      if (handleCarryoverStandaloneOrForward) {
        const nextIsCont = isContinuationNextWord(next.text, lang);
        const nextIsStarterOrInterj = lang === 'ja' && isJaTurnStarter(next.text);
        let lastSpokenEnd = -Infinity;
        for (let k = out.length - 1; k >= 0; k--) {
          if (!isNonSpeechText(out[k].text)) {
            lastSpokenEnd = out[k].end;
            break;
          }
        }
        const gapFromLastCue = cur.start - lastSpokenEnd;
        const isIsolatedInterjection =
          isStandaloneInterjectionOrGreeting(cur.text, lang) && gapFromLastCue > 3.0;

        // If `cur` itself is a complete utterance/greeting (e.g. "ないよ", "よろしく", "いらっしゃい", "何何")
        // or an isolated interjection after a long spoken silence (>3s), or `next` clearly starts a new interjection/turn
        // across the 1s gap, flush `cur` standalone.
        if (
          !nextIsCont &&
          ((endsWithNaturalEnding(cur.text, lang) &&
            (cur.text.length >= 3 || nextIsStarterOrInterj)) ||
            isCompleteStandaloneUtterance(cur.text, lang) ||
            isIsolatedInterjection ||
            nextIsStarterOrInterj)
        ) {
          buf.push(cur);
          flush(next.start);
          continue;
        }

        // Otherwise, `cur` belongs to the upcoming utterance at `next.start`; pull short carryover starts closer to `next.start`.
        const shouldPullStart =
          next.start - cur.start >= 0.85 && estimateWordDurationSec(cur.text, lang) <= 0.65;
        const pulledStart = shouldPullStart ? Math.max(cur.start, next.start - 0.35) : cur.start;
        buf.push({
          text: cur.text,
          start: pulledStart,
          end: Math.max(pulledStart + 0.05, shouldPullStart ? next.start : cur.end),
        });
        continue;
      }
    }

    buf.push(cur);

    if (!next) {
      flush();
      break;
    }

    if (isNonSpeechText(next.text)) {
      flush(next.start);
      continue;
    }

    const gap = Math.max(0, next.start - cur.end);
    const curText = joinWordFragments(
      buf.map((w) => w.text),
      lang
    );
    const curChars = curText.length;
    const curDur = cur.end - buf[0].start;
    const nextIsPunct = isPurePunctuation(next.text);
    const nextIsCont = isContinuationNextWord(next.text, lang);
    const hasPunct = endsWithPunctuation(cur.text);
    const isQuotedAttributionNext =
      lang === 'ja' &&
      ((/[。！？.!?…][」』）】"'”’]+$/.test(cur.text.trim()) &&
        /^(?:と|って|っていう|という)/.test(next.text.trim())) ||
        (/[？?]$/.test(cur.text.trim()) &&
          gap < 0.25 &&
          /^(?:と|って|っていう|という)/.test(next.text.trim())));
    const hasHardPunctSplit = hasPunct && !isQuotedAttributionNext;
    const hasEnding = endsWithNaturalEnding(curText, lang);
    const hasWeakJaEnding = lang === 'ja' && hasWeakJaSentenceEnding(curText);
    const hasVocativeJaEnding = lang === 'ja' && JA_VOCATIVE_END_RE.test(curText);
    const nextIsStarter = lang === 'ja' && isJaTurnStarter(next.text);
    const hasComma = /[、，,;；]$/.test(cur.text);

    // Never split immediately before pure punctuation (e.g. standalone '。').
    if (nextIsPunct) {
      continue;
    }

    // Never split before a grammatical continuation/particle/auxiliary unless there is a strong pause
    // (or for broken っ/ん stems like したいん + だ, require >=1.5s; for strictly bound post-positions like は/に/て, >=1.15s).
    const isBrokenStemContinuation =
      lang === 'ja' &&
      /[っん]$/.test(curText) &&
      /^(?:た|て|だ|で|だろ|だろう|でしょ|でしょう)[。！？…?!]*$/.test(next.text);
    const isStrictPostpositionNext =
      lang === 'ja' && !hasPunct && JA_STRICT_POSTPOSITION_RE.test(next.text.trim());
    const effectiveStrongPause = isBrokenStemContinuation
      ? 1.5
      : isStrictPostpositionNext
        ? 1.15
        : strongPauseSec;
    const blockMidClauseSplit = nextIsCont && gap < effectiveStrongPause;

    const shouldSplit =
      hasHardPunctSplit ||
      gap >= effectiveStrongPause ||
      (!blockMidClauseSplit &&
        ((hasEnding &&
          (gap >= endingPauseSec ||
            nextIsStarter ||
            (curChars >= (isCjk ? 12 : 28) && gap >= 0.14))) ||
          (nextIsStarter && gap >= 0.42 && curChars >= 4) ||
          (hasWeakJaEnding && gap >= 0.40 && curChars >= 3) ||
          (hasVocativeJaEnding && gap >= 0.38 && curChars >= 3) ||
          (curChars >= maxChars && (gap >= 0.14 || hasComma || hasEnding)) ||
          (curDur >= maxDurSec && gap >= 0.12) ||
          curChars >= hardMaxChars));

    if (shouldSplit) {
      flush(next.start);
    }
  }

  return mergeOrphanParticleCues(out, lang);
}

/**
 * Fallback heuristic resegmenter when only flat cues (no word offsets) are available.
 */
export function resegmentFlatCues(
  flatCues: Array<{ start: number; end: number; text: string }>,
  lang: ResegmentLang = 'ja'
): ResegmentedCue[] {
  const words: TimedWord[] = [];
  for (const cue of flatCues) {
    const clean = String(cue.text || '').replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const start = Math.max(0, Number(cue.start) || 0);
    const end = Math.max(start + 0.15, Number(cue.end) || start + 2);
    words.push(...splitTextIntoProportionallyTimedWords(clean, start, end, lang));
  }
  return resegmentTimedWords(words, lang);
}
