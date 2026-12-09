import { SubtitleCue } from '../types';
import { translateBatch } from '../services/kaiwatubeApi';
import { normalizeSubtitleCueTimings } from '../services/subtitleTiming';
import {
  parseJson3TimedWords,
  parseSrv3XmlTimedWords,
  resegmentTimedWords,
  type TimedWord,
} from '../services/subtitleResegmenter';
import {
  detectLanguageFromText,
  normalizeYouTubeLangCode,
  type LearnLang,
  type SourceLangPreference,
  type UiLang,
} from '../i18n/languages';

export interface CaptionTrack {
  baseUrl?: string;
  languageCode?: string;
  kind?: string;
}

const INNERTUBE_PLAYER_URL = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';

export function extractVideoIdFromUrl(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    if (!u.hostname.endsWith('youtube.com')) return null;
    if (u.pathname === '/watch') {
      const v = (u.searchParams.get('v') || '').trim();
      return /^[a-zA-Z0-9_-]{6,32}$/.test(v) ? v : null;
    }
    return null;
  } catch {
    return null;
  }
}

function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  if (typeof document !== 'undefined') {
    const el = document.createElement('textarea');
    el.innerHTML = input;
    return el.value;
  }
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

export function parseYouTubeTranscriptXml(xmlText: string): Array<{ start: number; end: number; text: string }> {
  const out: Array<{ start: number; end: number; text: string }> = [];
  if (!xmlText) return out;

  const pMatches = [...xmlText.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)];
  if (pMatches.length > 0) {
    for (const match of pMatches) {
      const attrs = match[1] || '';
      const tMatch = attrs.match(/\bt="(\d+(?:\.\d+)?)"/);
      if (!tMatch) continue;
      const dMatch = attrs.match(/\bd="(\d+(?:\.\d+)?)"/);
      const start = Number(tMatch[1]) / 1000;
      const dur = dMatch ? Number(dMatch[1]) / 1000 : 2.5;
      const text = decodeHtmlEntities((match[2] || '').replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
      if (text) {
        out.push({ start: Math.max(0, start), end: Math.max(start, start + dur), text });
      }
    }
    if (out.length > 0) return out;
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
    const text = decodeHtmlEntities((match[2] || '').replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (text) {
      out.push({
        start: Math.max(0, start),
        end: Math.max(start, start + (Number.isFinite(dur) ? dur : 2.5)),
        text,
      });
    }
  }
  return out;
}

function extractInlinePlayerResponse(html: string): any {
  const token = 'var ytInitialPlayerResponse = ';
  const startIdx = html.indexOf(token);
  if (startIdx === -1) return null;

  const jsonStart = startIdx + token.length;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = jsonStart; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(jsonStart, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function isSafeYouTubeCaptionUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'https:' && u.hostname.endsWith('.youtube.com');
  } catch {
    return false;
  }
}

async function fetchCaptionTracksForVideo(videoId: string): Promise<CaptionTrack[]> {
  // 1. Try InnerTube player API directly from the user's browser IP
  try {
    const res = await fetch(INNERTUBE_PLAYER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'ANDROID',
            clientVersion: '20.10.38',
            hl: 'ja',
          },
        },
        videoId,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) {
      const data = await res.json();
      const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      if (Array.isArray(tracks) && tracks.length > 0) return tracks;
    }
  } catch {
    // Fallback to watch HTML
  }

  // 2. Fallback: fetch same-origin watch HTML
  try {
    const res = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
      credentials: 'include',
      signal: AbortSignal.timeout(12_000),
    });
    if (res.ok) {
      const html = await res.text();
      const playerResp = extractInlinePlayerResponse(html);
      const tracks = playerResp?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      if (Array.isArray(tracks) && tracks.length > 0) return tracks;
    }
  } catch {
    // Ignore
  }

  return [];
}

async function fetchTrackXml(track: CaptionTrack): Promise<Array<{ start: number; end: number; text: string }>> {
  if (!track?.baseUrl || !isSafeYouTubeCaptionUrl(track.baseUrl)) return [];
  try {
    const res = await fetch(track.baseUrl, { signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseYouTubeTranscriptXml(xml);
  } catch {
    return [];
  }
}

async function fetchTrackTimedWords(
  track: CaptionTrack,
  hintLang: LearnLang
): Promise<TimedWord[]> {
  if (!track?.baseUrl || !isSafeYouTubeCaptionUrl(track.baseUrl)) return [];
  // 1. Prefer fmt=json3 for word-level tOffsetMs timings
  try {
    const json3Url = new URL(track.baseUrl);
    json3Url.searchParams.set('fmt', 'json3');
    const jRes = await fetch(json3Url.toString(), { signal: AbortSignal.timeout(10_000) });
    if (jRes.ok) {
      const jData = await jRes.json();
      const parsed = parseJson3TimedWords(jData, hintLang);
      if (parsed.words.length > 0) return parsed.words;
    }
  } catch {
    // Fall through to XML/srv3
  }
  // 2. Fallback: XML / srv3 (<s t="...">)
  try {
    const res = await fetch(track.baseUrl, { signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseSrv3XmlTimedWords(xml, hintLang).words;
  } catch {
    return [];
  }
}

function alignViToJaCues(
  jaItems: Array<{ start: number; end: number; text: string }>,
  viItems: Array<{ start: number; end: number; text: string }>
): string[] {
  return jaItems.map((ja) => {
    const mid = (ja.start + ja.end) / 2;
    const match = viItems.find((v) => mid >= v.start - 0.3 && mid <= v.end + 0.3);
    return match?.text || '';
  });
}

function matchesLangCode(trackCode: string | undefined, target: LearnLang | UiLang): boolean {
  const lc = String(trackCode || '').trim().toLowerCase();
  if (!lc) return false;
  if (target === 'zh') return lc === 'zh' || lc.startsWith('zh-') || lc.startsWith('zh_');
  return lc === target || lc.startsWith(`${target}-`) || lc.startsWith(`${target}_`);
}

export function selectBestSourceTrack(
  tracks: CaptionTrack[],
  sourceLangPref: SourceLangPreference = 'auto'
): CaptionTrack | null {
  if (!tracks.length) return null;

  if (sourceLangPref !== 'auto') {
    const manual =
      tracks.find((t) => matchesLangCode(t.languageCode, sourceLangPref) && t.kind !== 'asr') ||
      tracks.find((t) => matchesLangCode(t.languageCode, sourceLangPref));
    if (manual) return manual;
  }

  // Auto mode: prefer non-ASR track in one of our 4 supported learning languages, else first track
  const supportedOrder: LearnLang[] = ['ja', 'en', 'ko', 'zh'];
  for (const track of tracks) {
    const norm = normalizeYouTubeLangCode(track.languageCode);
    if (norm && track.kind !== 'asr') return track;
  }
  for (const lang of supportedOrder) {
    const found = tracks.find((t) => matchesLangCode(t.languageCode, lang));
    if (found) return found;
  }
  return tracks[0];
}

export async function fetchYouTubeBilingualSubtitles(
  videoId: string,
  sourceLangPref: SourceLangPreference = 'auto',
  targetLang: UiLang = 'vi'
): Promise<{ cues: SubtitleCue[]; detectedLang: LearnLang; targetLang: UiLang }> {
  const tracks = await fetchCaptionTracksForVideo(videoId);
  if (!tracks.length) {
    return {
      cues: [],
      detectedLang: sourceLangPref === 'auto' ? 'ja' : sourceLangPref,
      targetLang,
    };
  }

  const sourceTrack = selectBestSourceTrack(tracks, sourceLangPref);
  if (!sourceTrack) {
    return {
      cues: [],
      detectedLang: sourceLangPref === 'auto' ? 'ja' : sourceLangPref,
      targetLang,
    };
  }

  const hintLang: LearnLang =
    sourceLangPref !== 'auto'
      ? sourceLangPref
      : normalizeYouTubeLangCode(sourceTrack.languageCode) || 'ja';

  const words = await fetchTrackTimedWords(sourceTrack, hintLang);
  if (!words.length) {
    return {
      cues: [],
      detectedLang: hintLang,
      targetLang,
    };
  }

  const sampleText = words.slice(0, 45).map((w) => w.text).join(' ');
  const detectedLang: LearnLang =
    sourceLangPref !== 'auto'
      ? sourceLangPref
      : normalizeYouTubeLangCode(sourceTrack.languageCode) || detectLanguageFromText(sampleText);

  const resegmented = resegmentTimedWords(words, detectedLang);
  const sourceItems = resegmented.map((c) => ({
    start: c.start,
    end: c.end,
    text: c.text,
    words: c.words,
  }));

  let translatedTexts: string[] = [];
  if (detectedLang !== targetLang) {
    const nativeTargetTrack =
      tracks.find((t) => matchesLangCode(t.languageCode, targetLang) && t.kind !== 'asr') ||
      tracks.find((t) => matchesLangCode(t.languageCode, targetLang));

    if (nativeTargetTrack && nativeTargetTrack !== sourceTrack) {
      const targetItems = await fetchTrackXml(nativeTargetTrack);
      if (targetItems.length > 0) {
        translatedTexts = alignViToJaCues(sourceItems, targetItems);
      }
    }

    if (!translatedTexts.some((t) => t.trim().length > 0)) {
      translatedTexts = await translateBatch(
        sourceItems.map((it) => it.text),
        detectedLang,
        targetLang
      );
    }
  }

  const cues: SubtitleCue[] = sourceItems.map((it, idx) => ({
    id: `yt-${Math.round(it.start * 1000)}-${idx}`,
    start: it.start,
    end: it.end,
    ja: it.text,
    vi: translatedTexts[idx] || undefined,
    lang: detectedLang,
    targetLang,
    words: it.words,
  }));

  return {
    cues: normalizeSubtitleCueTimings(cues),
    detectedLang,
    targetLang,
  };
}
