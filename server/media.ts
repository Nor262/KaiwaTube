/// <reference path="./ambient.d.ts" />
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  YoutubeTranscript,
  YoutubeTranscriptDisabledError,
  YoutubeTranscriptNotAvailableError,
  YoutubeTranscriptNotAvailableLanguageError,
  YoutubeTranscriptTooManyRequestError,
  YoutubeTranscriptVideoUnavailableError,
} from 'youtube-transcript';
import yts from 'yt-search';
import { pinyin } from 'pinyin-pro';
import { canPublishCommunitySub, getAuthUser } from './auth.js';
import { getDatabaseUrl, getDb } from './db.js';
import { getRequestUrl, readJsonBody, sendJson } from './httpUtils.js';
import {
  BoundedTtlCache,
  HttpError,
  SlidingWindowRateLimiter,
  enforceRateLimit,
  fetchWithTimeout,
  getClientIp,
  isSafeHttpUrl,
  isSingleKanji,
  isValidAkaiwaSlug,
  isValidYouTubePlaylistId,
  isValidYouTubeVideoId,
  sanitizeText,
} from './security.js';
import { normalizeSubtitleCueTimings } from '../src/services/subtitleTiming.js';
import {
  detectLanguageFromText,
  isValidLearnLang,
  isValidUiLang,
  normalizeYouTubeLangCode,
  toGoogleTranslateLang,
  type LearnLang,
  type UiLang,
} from '../src/i18n/languages.js';
import {
  parseJson3TimedWords,
  parseSrv3XmlTimedWords,
  resegmentFlatCues,
  resegmentTimedWords,
  type TimedWord,
} from './subtitleResegmenter.js';
import { romanizeKorean } from '../src/services/koreanRomanizer.js';

const kanjiCache = new BoundedTtlCache<string, any>(800, 60 * 60 * 1000);
const subCache = new BoundedTtlCache<string, { cues: any[]; detectedLang: LearnLang; targetLang: UiLang }>(120, 30 * 60 * 1000);
const missingSubCache = new BoundedTtlCache<string, TranscriptMissingReason>(200, 5 * 60 * 1000);
const searchCache = new BoundedTtlCache<string, any>(200, 5 * 60 * 1000);
const playlistCache = new BoundedTtlCache<string, any>(200, 10 * 60 * 1000);
const homeFeedCache = new BoundedTtlCache<string, any>(64, 15 * 60 * 1000);

export type TranscriptMissingReason =
  | 'disabled'
  | 'unavailable'
  | 'rate_limited'
  | 'empty'
  | 'unexpected';

export function classifyTranscriptError(err: unknown): {
  retryWithoutLang: boolean;
  reason: TranscriptMissingReason;
} {
  const msg = String((err as any)?.message || '');
  if (
    err instanceof YoutubeTranscriptNotAvailableLanguageError ||
    /No transcripts are available in/i.test(msg)
  ) {
    return { retryWithoutLang: true, reason: 'empty' };
  }
  if (
    err instanceof YoutubeTranscriptDisabledError ||
    /Transcript is disabled/i.test(msg)
  ) {
    return { retryWithoutLang: false, reason: 'disabled' };
  }
  if (
    err instanceof YoutubeTranscriptVideoUnavailableError ||
    /video is no longer available/i.test(msg)
  ) {
    return { retryWithoutLang: false, reason: 'unavailable' };
  }
  if (
    err instanceof YoutubeTranscriptTooManyRequestError ||
    /too many requests/i.test(msg)
  ) {
    return { retryWithoutLang: false, reason: 'rate_limited' };
  }
  if (
    err instanceof YoutubeTranscriptNotAvailableError ||
    /No transcripts are available/i.test(msg)
  ) {
    return { retryWithoutLang: false, reason: 'empty' };
  }
  return { retryWithoutLang: false, reason: 'unexpected' };
}

const translateRateLimiter = new SlidingWindowRateLimiter(40, 60 * 1000);
const mediaFetchLimiter = new SlidingWindowRateLimiter(90, 60 * 1000);
const mnemonicWriteLimiter = new SlidingWindowRateLimiter(30, 60 * 1000);

const HOME_TOPICS_BY_LANG: Record<LearnLang, Record<string, { label: string; queries: string[] }>> = {
  ja: {
    all: {
      label: 'Tất cả',
      queries: [
        'Japanese anime Japanese subtitles',
        'Nihongo no Mori Japanese lesson',
        'Japanese vlog Japanese subtitles',
      ],
    },
    anime: {
      label: 'Anime',
      queries: ['Anime tiếng Nhật vietsub playlist', 'Japanese anime with Japanese subtitles'],
    },
    jlpt_n5_n4: {
      label: 'JLPT N5 – N4',
      queries: ['JLPT N5 N4 listening conversation Japanese subtitles'],
    },
    jlpt_n3_n1: {
      label: 'JLPT N3 – N1',
      queries: ['Nihongo no Mori N3 N2', 'JLPT N3 listening Japanese subtitles'],
    },
    vlog: {
      label: 'Vlog & Daily',
      queries: ['Japanese daily vlog Japanese subtitles', 'Learn Japanese daily conversation'],
    },
    news: {
      label: 'News & Podcast',
      queries: ['NHK Easy News Japanese', 'Japanese podcast shadowing subtitles'],
    },
    music: {
      label: 'Music',
      queries: ['Japanese anime ost lyrics kanji', 'J-pop Japanese lyrics'],
    },
  },
  en: {
    all: {
      label: 'All',
      queries: [
        'TED-Ed English subtitles',
        'English daily conversation shadowing subtitles',
        'BBC Learning English 6 minute english',
      ],
    },
    ted: {
      label: 'TED & Talks',
      queries: ['TED Talk English subtitles', 'TED-Ed lesson subtitles'],
    },
    ielts: {
      label: 'IELTS & Academic',
      queries: ['IELTS listening speaking band 8 English subtitles', 'BBC Learning English'],
    },
    podcast: {
      label: 'Podcast & Shadowing',
      queries: ['English podcast with subtitles shadowing', 'Slow English conversation subtitles'],
    },
    vlog: {
      label: 'Vlog & Daily',
      queries: ['Daily life vlog English subtitles', 'American English daily conversation'],
    },
    tech: {
      label: 'Tech & Science',
      queries: ['Kurzgesagt English subtitles', 'Veritasium science English subtitles'],
    },
    music: {
      label: 'Music & Lyrics',
      queries: ['English pop song lyrics', 'Acoustic English songs lyrics'],
    },
  },
  ko: {
    all: {
      label: 'All',
      queries: [
        'Korean vlog Korean subtitles',
        'Talk To Me In Korean conversation subtitles',
        'Korean drama clips Korean subtitles',
      ],
    },
    kdrama: {
      label: 'K-Drama & Variety',
      queries: ['Korean drama scene Korean subtitles', 'Korean variety show Korean subtitles'],
    },
    topik: {
      label: 'TOPIK & Grammar',
      queries: ['TOPIK listening practice Korean subtitles', 'Learn Korean conversation beginner'],
    },
    vlog: {
      label: 'Vlog & Daily',
      queries: ['Seoul daily vlog Korean subtitles', 'Korean daily life vlog 자막'],
    },
    podcast: {
      label: 'Podcast & Shadowing',
      queries: ['Korean podcast with Korean subtitles shadowing', 'Slow Korean listening practice'],
    },
    music: {
      label: 'K-Pop & Lyrics',
      queries: ['K-pop lyrics Korean romanization', 'Korean ballad lyrics hangul'],
    },
  },
  zh: {
    all: {
      label: 'All',
      queries: [
        'Chinese vlog Chinese subtitles pinyin',
        'Mandarin Corner Chinese conversation subtitles',
        'Chinese drama clips Chinese subtitles',
      ],
    },
    cdrama: {
      label: 'C-Drama & Donghua',
      queries: ['Chinese drama scene Chinese subtitles', 'Chinese donghua Chinese subtitles'],
    },
    hsk: {
      label: 'HSK 1 – 6',
      queries: ['HSK listening conversation Chinese subtitles pinyin', 'Learn Mandarin HSK'],
    },
    vlog: {
      label: 'Vlog & Street',
      queries: ['China daily vlog Chinese subtitles', 'Taiwan vlog Traditional Chinese subtitles'],
    },
    podcast: {
      label: 'Podcast & Shadowing',
      queries: ['Slow Chinese podcast subtitles', 'Mandarin shadowing listening practice'],
    },
    music: {
      label: 'C-Pop & Lyrics',
      queries: ['Mandopop Chinese lyrics pinyin', 'Chinese song lyrics hanzi pinyin'],
    },
  },
};

function extractRunsText(node: any): string {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (typeof node.content === 'string') return node.content;
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (Array.isArray(node.runs)) {
    return node.runs.map((r: any) => r?.text || '').join('');
  }
  return '';
}

function mapYtsVideoItem(v: any) {
  const safeVid = isValidYouTubeVideoId(v?.videoId) ? v.videoId.trim() : '';
  const fallback = safeVid ? `https://i.ytimg.com/vi/${safeVid}/mqdefault.jpg` : '';
  return {
    videoId: safeVid,
    title: v.title || '',
    thumbnail: isSafeHttpUrl(v.thumbnail || v.image) || fallback,
    duration: v.timestamp || v.duration?.timestamp || '',
    seconds: v.seconds || v.duration?.seconds || 0,
    views: v.views || 0,
    ago: v.ago || '',
    author: v.author?.name || '',
  };
}

function mapYtsPlaylistItem(pl: any) {
  return {
    listId: pl.listId,
    title: pl.title || '',
    thumbnail: isSafeHttpUrl(pl.thumbnail || pl.image),
    videoCount: pl.videoCount || 0,
    author: pl.author?.name || '',
  };
}

async function fetchYtInitialData(pageUrl: string): Promise<any> {
  const resp = await fetchWithTimeout(
    pageUrl,
    {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9,ja;q=0.8,vi;q=0.7',
      },
    },
    12_000
  );
  if (!resp.ok) {
    throw new Error(`YouTube HTTP ${resp.status}`);
  }
  const html = await resp.text();
  const match = html.match(/var ytInitialData = (\{.+?\});\s*<\/script>/s);
  if (!match) {
    throw new Error('Không tìm thấy dữ liệu ytInitialData từ YouTube');
  }
  return JSON.parse(match[1]);
}

function parseDurationToSeconds(ts: string): number {
  const parts = ts.trim().split(':').map((n) => parseInt(n, 10) || 0);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function parseCountNumber(raw: string): number {
  const digits = (raw || '').replace(/[^\d]/g, '');
  return digits ? parseInt(digits, 10) || 0 : 0;
}

function pickThumbnailUrl(thumbs: any[], fallbackVideoId?: string): string {
  if (Array.isArray(thumbs) && thumbs.length > 0) {
    const safeUrl = isSafeHttpUrl(thumbs[thumbs.length - 1]?.url || thumbs[0]?.url);
    if (safeUrl) return safeUrl;
  }
  return fallbackVideoId && isValidYouTubeVideoId(fallbackVideoId)
    ? `https://i.ytimg.com/vi/${fallbackVideoId}/mqdefault.jpg`
    : '';
}

function extractOverlayBadgeText(overlays: any[]): string {
  for (const ov of overlays || []) {
    const badge =
      ov?.thumbnailOverlayBadgeViewModel?.thumbnailBadges?.[0]?.thumbnailBadgeViewModel?.text;
    if (typeof badge === 'string' && badge.trim()) {
      return badge.trim();
    }
  }
  return '';
}

async function searchYouTubeNative(q: string) {
  const [videoPageSettled, playlistPageSettled] = await Promise.allSettled([
    fetchYtInitialData(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=en`
    ),
    fetchYtInitialData(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAw%253D%253D&hl=en`
    ),
  ]);

  const seenVid = new Set<string>();
  const seenList = new Set<string>();
  const videos: any[] = [];
  const playlists: any[] = [];

  const walk = (node: any) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }

    const vr = node.videoRenderer;
    if (vr && typeof vr.videoId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(vr.videoId)) {
      const vid = vr.videoId;
      if (!seenVid.has(vid)) {
        seenVid.add(vid);
        const duration = extractRunsText(vr.lengthText);
        videos.push({
          videoId: vid,
          title: extractRunsText(vr.title) || `Video (${vid})`,
          thumbnail: pickThumbnailUrl(vr.thumbnail?.thumbnails, vid),
          duration,
          seconds: duration ? parseDurationToSeconds(duration) : 0,
          views: parseCountNumber(extractRunsText(vr.viewCountText)),
          ago: extractRunsText(vr.publishedTimeText),
          author: extractRunsText(vr.ownerText || vr.shortBylineText || vr.longBylineText),
        });
      }
      return;
    }

    const pr = node.playlistRenderer;
    if (pr && typeof pr.playlistId === 'string') {
      const listId = pr.playlistId;
      if (!seenList.has(listId)) {
        seenList.add(listId);
        playlists.push({
          listId,
          title: extractRunsText(pr.title) || `Playlist (${listId})`,
          thumbnail: pickThumbnailUrl(pr.thumbnails?.[0]?.thumbnails || pr.thumbnail?.thumbnails),
          videoCount: parseCountNumber(extractRunsText(pr.videoCountText)) || pr.videoCount || 0,
          author: extractRunsText(pr.shortBylineText || pr.longBylineText),
        });
      }
      return;
    }

    const lockup = node.lockupViewModel;
    if (lockup && typeof lockup.contentId === 'string') {
      const id = lockup.contentId;
      const lTitle = extractRunsText(lockup.metadata?.lockupMetadataViewModel?.title);
      const lAuthor = extractRunsText(
        lockup.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel
          ?.metadataRows?.[0]?.metadataParts?.[0]?.text
      );
      const thumbVm =
        lockup.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel ||
        lockup.contentImage?.thumbnailViewModel;
      const badge = extractOverlayBadgeText(thumbVm?.overlays || []);
      const thumbUrl = pickThumbnailUrl(
        thumbVm?.image?.sources || [],
        /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : undefined
      );

      if (
        lockup.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST' ||
        id.startsWith('PL') ||
        id.startsWith('RD')
      ) {
        if (!seenList.has(id)) {
          seenList.add(id);
          playlists.push({
            listId: id,
            title: lTitle || `Playlist (${id})`,
            thumbnail: thumbUrl,
            videoCount: parseCountNumber(badge),
            author: lAuthor,
          });
        }
      } else if (/^[a-zA-Z0-9_-]{11}$/.test(id) && !seenVid.has(id)) {
        seenVid.add(id);
        videos.push({
          videoId: id,
          title: lTitle || `Video (${id})`,
          thumbnail: thumbUrl,
          duration: badge,
          seconds: badge ? parseDurationToSeconds(badge) : 0,
          views: 0,
          ago: '',
          author: lAuthor,
        });
      }
      return;
    }

    for (const val of Object.values(node)) {
      if (val && typeof val === 'object') walk(val);
    }
  };

  if (videoPageSettled.status === 'fulfilled') {
    walk(videoPageSettled.value);
  }
  if (playlistPageSettled.status === 'fulfilled') {
    walk(playlistPageSettled.value);
  }

  // Merge yt-search results whenever native HTML returns sparse items or zero playlists
  if (videos.length < 10 || playlists.length === 0) {
    try {
      const result = await yts(q);
      for (const item of (result.videos || []).map(mapYtsVideoItem)) {
        if (item.videoId && !seenVid.has(item.videoId)) {
          seenVid.add(item.videoId);
          videos.push(item);
        }
        if (videos.length >= 24) break;
      }
      for (const pl of (result.playlists || []).map(mapYtsPlaylistItem)) {
        if (pl.listId && !seenList.has(pl.listId)) {
          seenList.add(pl.listId);
          playlists.push(pl);
        }
        if (playlists.length >= 12) break;
      }
    } catch {
      // Best-effort supplement from yt-search
    }
  }

  return {
    videos: videos.slice(0, 24),
    playlists: playlists.slice(0, 12),
  };
}

async function fetchPlaylistNative(listId: string) {
  const data = await fetchYtInitialData(
    `https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}&hl=en`
  );

  const title =
    extractRunsText(data?.metadata?.playlistMetadataRenderer?.title) ||
    extractRunsText(data?.header?.playlistHeaderRenderer?.title) ||
    extractRunsText(data?.header?.pageHeaderRenderer?.pageTitle) ||
    `Playlist (${listId})`;

  const author =
    extractRunsText(data?.header?.playlistHeaderRenderer?.ownerText) ||
    extractRunsText(
      data?.header?.pageHeaderRenderer?.content?.pageHeaderViewModel?.metadata
        ?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts?.[0]?.text
    ) ||
    '';

  const seen = new Set<string>();
  const videos: Array<{
    ep_number: number;
    videoId: string;
    title: string;
    thumbnail: string;
    duration: string;
    author: string;
  }> = [];

  const walk = (node: any) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }

    // Modern YouTube playlist renderer (lockupViewModel)
    const lockup = node.lockupViewModel;
    if (lockup && lockup.contentId && typeof lockup.contentId === 'string') {
      const vid = lockup.contentId;
      if (!seen.has(vid) && /^[a-zA-Z0-9_-]{11}$/.test(vid)) {
        seen.add(vid);
        const lTitle =
          extractRunsText(lockup.metadata?.lockupMetadataViewModel?.title) ||
          `Video ${videos.length + 1}`;
        const lAuthor = extractRunsText(
          lockup.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel
            ?.metadataRows?.[0]?.metadataParts?.[0]?.text
        );
        const overlays = lockup.contentImage?.thumbnailViewModel?.overlays || [];
        let lDuration = '';
        for (const ov of overlays) {
          const badge =
            ov?.thumbnailOverlayBadgeViewModel?.thumbnailBadges?.[0]?.thumbnailBadgeViewModel
              ?.text;
          if (typeof badge === 'string' && badge.trim()) {
            lDuration = badge.trim();
            break;
          }
        }
        const thumbSources = lockup.contentImage?.thumbnailViewModel?.image?.sources;
        const lThumb = pickThumbnailUrl(thumbSources || [], vid);

        videos.push({
          ep_number: videos.length + 1,
          videoId: vid,
          title: lTitle,
          thumbnail: lThumb,
          duration: lDuration,
          author: lAuthor || author,
        });
      }
      return;
    }

    // Classic playlistVideoRenderer / playlistPanelVideoRenderer
    const pvr = node.playlistVideoRenderer || node.playlistPanelVideoRenderer;
    if (pvr && pvr.videoId && typeof pvr.videoId === 'string') {
      const vid = pvr.videoId;
      if (!seen.has(vid) && isValidYouTubeVideoId(vid)) {
        seen.add(vid);
        const thumbs = pvr.thumbnail?.thumbnails;
        const thumb = pickThumbnailUrl(thumbs || [], vid);
        videos.push({
          ep_number: videos.length + 1,
          videoId: vid,
          title: extractRunsText(pvr.title) || `Video ${videos.length + 1}`,
          thumbnail: thumb,
          duration: extractRunsText(pvr.lengthText),
          author: extractRunsText(pvr.shortBylineText) || author,
        });
      }
      return;
    }

    for (const val of Object.values(node)) {
      if (val && typeof val === 'object') walk(val);
    }
  };

  walk(data);

  return {
    listId,
    title,
    author,
    thumbnail: videos[0]?.thumbnail || '',
    videos,
  };
}

export async function translateBatch(
  texts: string[],
  sl: string = 'auto',
  tl: string = 'vi'
): Promise<string[]> {
  if (!texts.length) return [];
  const safeSl = toGoogleTranslateLang(sl || 'auto');
  const safeTl = toGoogleTranslateLang(tl || 'vi');
  if (safeSl !== 'auto' && safeSl === safeTl) {
    return texts.map(() => '');
  }
  const boundedTexts = texts.slice(0, 200).map((t) => sanitizeText(t, 500));
  const chunkSize = 35;
  const chunks: string[][] = [];
  for (let i = 0; i < boundedTexts.length; i += chunkSize) {
    chunks.push(boundedTexts.slice(i, i + chunkSize));
  }

  const results: string[][] = new Array(chunks.length);
  const maxConcurrency = 4;
  let nextIdx = 0;

  async function worker(): Promise<void> {
    while (nextIdx < chunks.length) {
      const currentIdx = nextIdx++;
      const chunk = chunks[currentIdx];
      const combined = chunk.join('\n|||\n');
      try {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
          safeSl
        )}&tl=${encodeURIComponent(safeTl)}&dt=t&q=${encodeURIComponent(combined)}`;
        const res = await fetchWithTimeout(url, {}, 10_000);
        const data = await res.json();
        const fullTranslated = (data[0] || []).map((item: any) => item[0]).join('');
        const parts = fullTranslated.split(/\s*\|\|\|\s*/);
        const resChunk: string[] = [];
        for (let j = 0; j < chunk.length; j++) {
          resChunk.push(sanitizeText(parts[j] || '', 800));
        }
        results[currentIdx] = resChunk;
      } catch {
        results[currentIdx] = chunk.map(() => '');
      }
    }
  }

  const workers = Array.from({ length: Math.min(maxConcurrency, chunks.length) }, () => worker());
  await Promise.all(workers);
  return results.flat();
}

interface InnerTubeCaptionTrack {
  baseUrl?: string;
  languageCode?: string;
  kind?: string;
}

function isSafeYouTubeCaptionUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'https:' && u.hostname.endsWith('.youtube.com');
  } catch {
    return false;
  }
}

function matchesCandidateLang(trackCode: string | undefined, target: string): boolean {
  const lc = String(trackCode || '').trim().toLowerCase();
  const tg = target.toLowerCase();
  if (!lc || !tg) return false;
  return lc === tg || lc.startsWith(`${tg}-`) || lc.startsWith(`${tg}_`);
}

async function fetchInnerTubeCaptionWords(
  videoId: string,
  candidateLangCodes: Array<string | undefined>
): Promise<{ words: TimedWord[]; trackLangCode?: string } | null> {
  try {
    const playerRes = await fetchWithTimeout(
      'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 14)',
        },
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
      },
      7500
    );
    if (!playerRes.ok) return null;
    const playerData = (await playerRes.json()) as any;
    const tracks: InnerTubeCaptionTrack[] =
      playerData?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (!Array.isArray(tracks) || tracks.length === 0) return null;

    let selected: InnerTubeCaptionTrack | undefined;
    for (const code of candidateLangCodes) {
      if (!code) continue;
      selected =
        tracks.find((t) => matchesCandidateLang(t.languageCode, code) && t.kind !== 'asr') ||
        tracks.find((t) => matchesCandidateLang(t.languageCode, code));
      if (selected) break;
    }
    if (!selected) {
      selected = tracks.find((t) => t.kind !== 'asr') || tracks[0];
    }
    if (!selected?.baseUrl || !isSafeYouTubeCaptionUrl(selected.baseUrl)) return null;

    const hintLang: LearnLang = normalizeYouTubeLangCode(selected.languageCode) || 'ja';

    // 1. Prefer fmt=json3 for word-level tOffsetMs timings
    try {
      const json3Url = new URL(selected.baseUrl);
      json3Url.searchParams.set('fmt', 'json3');
      const jRes = await fetchWithTimeout(json3Url.toString(), {}, 8000);
      if (jRes.ok) {
        const jData = await jRes.json();
        const parsed = parseJson3TimedWords(jData, hintLang);
        if (parsed.words.length > 0) {
          return { words: parsed.words, trackLangCode: selected.languageCode };
        }
      }
    } catch {
      // Fall through to XML/srv3
    }

    // 2. Fallback: XML / srv3 (<s t="...">)
    const xRes = await fetchWithTimeout(selected.baseUrl, {}, 8000);
    if (!xRes.ok) return null;
    const xml = await xRes.text();
    const parsedXml = parseSrv3XmlTimedWords(xml, hintLang);
    if (parsedXml.words.length > 0) {
      return { words: parsedXml.words, trackLangCode: selected.languageCode };
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchYouTubeSubtitlesWithReason(
  videoId: string,
  sl: string = 'auto',
  tl: string = 'vi',
  hint?: string
): Promise<{
  cues: any[];
  detectedLang: LearnLang;
  targetLang: UiLang;
  reason: TranscriptMissingReason | null;
}> {
  const safeTargetLang: UiLang = isValidUiLang(tl) ? tl : 'vi';
  const requestedLearnLang: LearnLang | null = isValidLearnLang(sl) ? sl : null;
  const preferredAutoLang: LearnLang | null = isValidLearnLang(hint) ? hint : null;
  if (!isValidYouTubeVideoId(videoId)) {
    return { cues: [], detectedLang: requestedLearnLang || 'ja', targetLang: safeTargetLang, reason: 'unavailable' };
  }

  const cacheKey = `${videoId}:${requestedLearnLang || `auto:${preferredAutoLang || 'ja'}`}:${safeTargetLang}`;
  const cached = subCache.get(cacheKey);
  if (cached) {
    return { ...cached, reason: null };
  }
  const missingReason = missingSubCache.get(cacheKey);
  if (missingReason) {
    return { cues: [], detectedLang: requestedLearnLang || 'ja', targetLang: safeTargetLang, reason: missingReason };
  }

  const candidateLangCodes: Array<string | undefined> = [];
  if (requestedLearnLang === 'zh') {
    candidateLangCodes.push('zh-Hans', 'zh-Hant', 'zh-CN', 'zh-TW', 'zh');
  } else if (requestedLearnLang) {
    candidateLangCodes.push(requestedLearnLang);
  } else {
    const ordered: LearnLang[] = preferredAutoLang
      ? [preferredAutoLang, ...(['ja', 'en', 'ko', 'zh'] as LearnLang[]).filter((l) => l !== preferredAutoLang)]
      : ['ja', 'en', 'ko', 'zh'];
    for (const l of ordered) {
      if (l === 'zh') {
        candidateLangCodes.push('zh-Hans', 'zh-Hant', 'zh-CN', 'zh-TW');
      } else {
        candidateLangCodes.push(l);
      }
    }
    candidateLangCodes.push(undefined);
  }

  // 1. Try InnerTube word-level json3/srv3 + acoustic/linguistic resegmentation first
  const innerTube = await fetchInnerTubeCaptionWords(videoId, candidateLangCodes);
  if (innerTube && innerTube.words.length > 0) {
    const sampleText = innerTube.words
      .slice(0, 45)
      .map((w) => w.text)
      .join(' ');
    const detectedLang: LearnLang =
      requestedLearnLang ||
      normalizeYouTubeLangCode(innerTube.trackLangCode) ||
      detectLanguageFromText(sampleText);

    const resegmented = resegmentTimedWords(innerTube.words, detectedLang);
    if (resegmented.length > 0) {
      const sourceTexts = resegmented.map((c) => sanitizeText(c.text, 500));
      const translatedTexts =
        detectedLang === safeTargetLang
          ? sourceTexts.map(() => '')
          : await translateBatch(sourceTexts, detectedLang, safeTargetLang);

      const cues = resegmented.map((c, idx) => ({
        id: `ytw-${Math.round(c.start * 1000)}-${idx}`,
        start: c.start,
        end: c.end,
        ja: sourceTexts[idx],
        vi: translatedTexts[idx] || undefined,
        lang: detectedLang,
        targetLang: safeTargetLang,
        words: c.words,
      }));
      const normalizedCues = normalizeSubtitleCueTimings(cues);
      const result = { cues: normalizedCues, detectedLang, targetLang: safeTargetLang };
      subCache.set(cacheKey, result);
      return { ...result, reason: null };
    }
  }

  // 2. Fallback: youtube-transcript flat lines -> heuristic flat resegmentation
  let list: any[] = [];
  let failureReason: TranscriptMissingReason | null = null;
  for (const langCode of candidateLangCodes) {
    try {
      const fetched = langCode
        ? await YoutubeTranscript.fetchTranscript(videoId, { lang: langCode })
        : await YoutubeTranscript.fetchTranscript(videoId);
      if (fetched && fetched.length > 0) {
        list = fetched;
        failureReason = null;
        break;
      }
    } catch (err: unknown) {
      const classified = classifyTranscriptError(err);
      failureReason = classified.reason;
      if (!classified.retryWithoutLang && (classified.reason === 'disabled' || classified.reason === 'unavailable' || classified.reason === 'rate_limited')) {
        break;
      }
    }
  }

  if (!list || !list.length) {
    const resolvedReason = failureReason || 'empty';
    missingSubCache.set(cacheKey, resolvedReason);
    return { cues: [], detectedLang: requestedLearnLang || 'ja', targetLang: safeTargetLang, reason: resolvedReason };
  }

  const validItems = list
    .filter((item) => item.text && item.text.trim().length > 0)
    .sort((a, b) => Number(a.offset || 0) - Number(b.offset || 0));

  const hasNonInt = validItems.some(
    (it) => !Number.isInteger(Number(it.offset)) || !Number.isInteger(Number(it.duration))
  );
  const durs = validItems
    .map((it) => Number(it.duration) || 0)
    .filter((d) => d > 0)
    .sort((a, b) => a - b);
  const medianDur = durs.length > 0 ? durs[Math.floor(durs.length / 2)] : 0;
  const isMilliseconds = !hasNonInt && medianDur >= 100;
  const unitScale = isMilliseconds ? 1000 : 1;

  const rawFlat = validItems.map((item) => {
    const start = Math.max(0, Number(item.offset) / unitScale);
    const rawEnd = Math.max(start, (Number(item.offset) + Number(item.duration)) / unitScale);
    return {
      start,
      end: rawEnd,
      text: sanitizeText(String(item.text).replace(/\n/g, ' '), 500),
    };
  });
  const sampleText = rawFlat
    .slice(0, 25)
    .map((c) => c.text)
    .join(' ');
  const detectedLang: LearnLang = requestedLearnLang || detectLanguageFromText(sampleText);

  const resegmentedFlat = resegmentFlatCues(rawFlat, detectedLang);
  const sourceTexts = resegmentedFlat.map((c) => sanitizeText(c.text, 500));

  const translatedTexts =
    detectedLang === safeTargetLang
      ? sourceTexts.map(() => '')
      : await translateBatch(sourceTexts, detectedLang, safeTargetLang);

  const cues = resegmentedFlat.map((item, idx) => ({
    id: `ytf-${Math.round(item.start * 1000)}-${idx}`,
    start: item.start,
    end: item.end,
    ja: sourceTexts[idx],
    vi: translatedTexts[idx] || undefined,
    lang: detectedLang,
    targetLang: safeTargetLang,
    words: item.words,
  }));

  const normalizedCues = normalizeSubtitleCueTimings(cues);
  const result = { cues: normalizedCues, detectedLang, targetLang: safeTargetLang };
  subCache.set(cacheKey, result);
  return { ...result, reason: null };
}

export async function fetchFullYouTubeSubtitles(
  videoId: string,
  sl: string = 'auto',
  tl: string = 'vi'
): Promise<{ cues: any[]; detectedLang: LearnLang; targetLang: UiLang }> {
  const { cues, detectedLang, targetLang } = await fetchYouTubeSubtitlesWithReason(videoId, sl, tl);
  return { cues, detectedLang, targetLang };
}

export async function fetchAkaiwaSeries(slug: string, ep: number = 1) {
  if (!isValidAkaiwaSlug(slug)) {
    throw new HttpError(400, 'Slug Anime không hợp lệ.');
  }
  const safeEp = Number.isFinite(ep) ? Math.max(1, Math.min(2000, Math.floor(ep))) : 1;
  const epStr = String(safeEp).padStart(2, '0');
  const url = `https://akaiwa.tv/xem/${encodeURIComponent(slug.trim())}/ep${epStr}`;
  const res = await fetchWithTimeout(
    url,
    {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
    },
    12_000
  );

  if (!res.ok) {
    throw new HttpError(404, `Akaiwa series not found (${res.status})`);
  }

  const html = await res.text();
  const titleMatch = html.match(/seriesTitleVi\\*":\\*"([^"\\]+)/);
  const epMatch = html.match(/episodes\\*":\\*(\[.+?\])[,\}]/);

  let episodes: Array<{ ep_number: number; youtube_video_id: string; title: string | null }> = [];
  if (epMatch) {
    try {
      const parsedEps = JSON.parse(epMatch[1].replace(/\\"/g, '"'));
      if (Array.isArray(parsedEps)) {
        episodes = parsedEps.filter(
          (item: any) => item && typeof item === 'object' && isValidYouTubeVideoId(item.youtube_video_id)
        );
      }
    } catch (e) {
      console.warn('Failed parsing episodes json:', e);
    }
  }

  const currentEp = episodes.find((e) => e.ep_number === safeEp) || episodes[0];
  const videoId = currentEp && isValidYouTubeVideoId(currentEp.youtube_video_id) ? currentEp.youtube_video_id : '';

  let cues: any[] = [];
  if (videoId) {
    cues = (await fetchFullYouTubeSubtitles(videoId, 'ja', 'vi')).cues;
  }

  return {
    title: titleMatch ? sanitizeText(titleMatch[1], 200) : slug,
    slug: slug.trim(),
    currentEp: currentEp?.ep_number || safeEp,
    videoId,
    episodes,
    cues,
  };
}

async function getStoredMnemonic(kanji: string) {
  if (!getDatabaseUrl() && process.env.VERCEL === '1') {
    return undefined;
  }
  try {
    const db = await getDb();
    return db.queryOne<{ kanji: string; han_viet: string; decomposition: string; mnemonic: string }>(
      `SELECT kanji, han_viet, decomposition, mnemonic FROM ${db.table('kanji_mnemonics')} WHERE kanji = ?`,
      [kanji]
    );
  } catch {
    return undefined;
  }
}

export async function handleMediaRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  const method = (req.method || 'GET').toUpperCase();
  const url = getRequestUrl(req);
  const clientIp = getClientIp(req);

  // 1. Akaiwa series & episodes proxy
  if (pathname === '/api/akaiwa' && method === 'GET') {
    if (!enforceRateLimit(mediaFetchLimiter, `media:${clientIp}`, res)) return true;
    const slug = (url.searchParams.get('slug') || 'that-nghiep-chuyen-sinh').trim();
    if (!isValidAkaiwaSlug(slug)) {
      sendJson(res, 400, { error: 'Slug Anime không hợp lệ.' });
      return true;
    }
    const rawEp = Number(url.searchParams.get('ep') || '1');
    const ep = Number.isFinite(rawEp) ? Math.max(1, Math.min(2000, Math.floor(rawEp))) : 1;
    const data = await fetchAkaiwaSeries(slug, ep);
    sendJson(res, 200, data);
    return true;
  }

  // 2. YouTube original CC subtitles + parallel target-language translation
  if (pathname === '/api/yt-subtitles' && method === 'GET') {
    if (!enforceRateLimit(mediaFetchLimiter, `media:${clientIp}`, res)) return true;
    const videoId = (url.searchParams.get('v') || '').trim();
    const sl = (url.searchParams.get('sl') || 'auto').trim();
    const tl = (url.searchParams.get('tl') || 'vi').trim();
    const hint = (url.searchParams.get('hint') || '').trim();
    if (!isValidYouTubeVideoId(videoId)) {
      sendJson(res, 400, { error: 'videoId không hợp lệ.', cues: [] });
      return true;
    }
    const { cues, detectedLang, targetLang, reason } = await fetchYouTubeSubtitlesWithReason(videoId, sl, tl, hint);
    if (!cues || !cues.length) {
      const requestedLangName = isValidLearnLang(sl) ? sl.toUpperCase() : '';
      const errorMsg =
        reason === 'rate_limited'
          ? 'YouTube tạm thời giới hạn lấy phụ đề tự động từ máy chủ. Hãy nạp file .SRT/.VTT hoặc chọn phụ đề cộng đồng.'
          : reason === 'unavailable'
          ? 'Video YouTube này hiện không khả dụng hoặc không cho phép đọc phụ đề. Hãy nạp file .SRT/.VTT hoặc chọn video khác.'
          : requestedLangName
          ? `Video này không có phụ đề CC tiếng ${requestedLangName} trên YouTube. Hãy chọn ngôn ngữ khác hoặc nạp file .SRT/.VTT.`
          : process.env.VERCEL === '1'
          ? 'Không lấy được phụ đề CC tự động từ YouTube (video không có CC hoặc YouTube chặn IP server cloud Vercel). Hãy nạp file .SRT/.VTT hoặc chọn phụ đề cộng đồng.'
          : 'Video YouTube này không có phụ đề (CC). Hãy nạp file .SRT/.VTT hoặc chọn video khác.';
      sendJson(res, 200, {
        cues: [],
        detectedLang,
        targetLang,
        error: errorMsg,
      });
      return true;
    }
    sendJson(res, 200, { cues, detectedLang, targetLang });
    return true;
  }

  // 3. Batch multi-language translation for AI merged / uploaded subtitles
  if (pathname === '/api/translate-batch' && method === 'POST') {
    if (!enforceRateLimit(translateRateLimiter, `tr:${clientIp}`, res)) return true;
    const body = await readJsonBody<{ texts?: unknown[]; sl?: unknown; tl?: unknown }>(req, 256 * 1024);
    if (!Array.isArray(body.texts)) {
      sendJson(res, 400, { error: 'Trường texts phải là một mảng.' });
      return true;
    }
    if (body.texts.length > 200) {
      sendJson(res, 400, { error: 'Mỗi lượt dịch tối đa 200 câu.' });
      return true;
    }
    const sl = typeof body.sl === 'string' && body.sl.trim() ? body.sl.trim() : 'auto';
    const tl = typeof body.tl === 'string' && body.tl.trim() ? body.tl.trim() : 'vi';
    const texts = body.texts.map((t) => sanitizeText(t, 500));
    const translations = await translateBatch(texts, sl, tl);
    sendJson(res, 200, { translations, sl, tl });
    return true;
  }

  // 4. YouTube in-app search (Videos + Playlists)
  if (pathname === '/api/yt-search' && method === 'GET') {
    if (!enforceRateLimit(mediaFetchLimiter, `media:${clientIp}`, res)) return true;
    const q = sanitizeText(url.searchParams.get('q') || '', 120);
    if (!q) {
      sendJson(res, 400, { error: 'Vui lòng nhập từ khóa tìm kiếm hợp lệ.', videos: [], playlists: [] });
      return true;
    }

    const cacheKey = q.toLowerCase();
    const cached = searchCache.get(cacheKey);
    if (cached) {
      sendJson(res, 200, cached);
      return true;
    }

    const result = await searchYouTubeNative(q);
    const payload = {
      query: q,
      videos: result.videos,
      playlists: result.playlists,
    };
    searchCache.set(cacheKey, payload);
    sendJson(res, 200, payload);
    return true;
  }

  // 5. YouTube Playlist fetcher (supports modern lockupViewModel + classic playlistVideoRenderer)
  if (pathname === '/api/yt-playlist' && method === 'GET') {
    if (!enforceRateLimit(mediaFetchLimiter, `media:${clientIp}`, res)) return true;
    const listId = (url.searchParams.get('list') || '').trim();
    if (!isValidYouTubePlaylistId(listId)) {
      sendJson(res, 400, { error: 'listId không hợp lệ.' });
      return true;
    }

    const cached = playlistCache.get(listId);
    if (cached) {
      sendJson(res, 200, cached);
      return true;
    }

    let payload: any = null;
    try {
      const nativePl = await fetchPlaylistNative(listId);
      if (nativePl.videos.length > 0) {
        payload = nativePl;
      }
    } catch {
      // Fallback below
    }

    if (!payload) {
      try {
        const pl = await yts({ listId });
        const videos = (pl.videos || [])
          .filter((v: any) => isValidYouTubeVideoId(v?.videoId))
          .map((v: any, idx: number) => ({
            ep_number: idx + 1,
            videoId: v.videoId,
            title: v.title || `Video ${idx + 1}`,
            thumbnail:
              isSafeHttpUrl(v.thumbnail) ||
              `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
            duration: v.duration?.timestamp || '',
            author: v.author?.name || '',
          }));
        payload = {
          listId: pl.listId || listId,
          title: pl.title || `Playlist (${listId})`,
          author: (pl as any).author?.name || '',
          thumbnail:
            isSafeHttpUrl(pl.thumbnail || pl.image) || videos[0]?.thumbnail || '',
          videos,
        };
      } catch (err: any) {
        console.warn(`[PlaylistFallback] Failed loading ${listId}:`, err?.message);
        sendJson(res, 502, {
          error: 'Không tải được playlist từ YouTube.',
          videos: [],
        });
        return true;
      }
    }

    playlistCache.set(listId, payload);
    sendJson(res, 200, payload);
    return true;
  }

  // 5b. YouTube-style Home Feed by language & category topic (cached 15 min)
  if (pathname === '/api/yt-home' && method === 'GET') {
    if (!enforceRateLimit(mediaFetchLimiter, `media:${clientIp}`, res)) return true;
    const rawLang = (url.searchParams.get('lang') || 'ja').trim();
    const lang: LearnLang = isValidLearnLang(rawLang) ? rawLang : 'ja';
    const langTopics = HOME_TOPICS_BY_LANG[lang] || HOME_TOPICS_BY_LANG.ja;
    const topicParam = (url.searchParams.get('topic') || 'all').trim();
    const topicKey = langTopics[topicParam] ? topicParam : 'all';

    const cacheKey = `${lang}:${topicKey}`;
    const cached = homeFeedCache.get(cacheKey);
    if (cached) {
      sendJson(res, 200, cached);
      return true;
    }

    const topicCfg = langTopics[topicKey];
    const results = await Promise.all(
      topicCfg.queries.map((q) => searchYouTubeNative(q).catch(() => ({ videos: [], playlists: [] })))
    );

    const seenVid = new Set<string>();
    const seenList = new Set<string>();
    const videos: any[] = [];
    const playlists: any[] = [];

    for (const r of results) {
      for (const v of r.videos || []) {
        if (!v?.videoId || seenVid.has(v.videoId)) continue;
        seenVid.add(v.videoId);
        videos.push(v);
        if (videos.length >= 24) break;
      }
      for (const pl of r.playlists || []) {
        if (!pl?.listId || seenList.has(pl.listId)) continue;
        seenList.add(pl.listId);
        playlists.push(pl);
        if (playlists.length >= 8) break;
      }
    }

    const payload = {
      lang,
      topic: topicKey,
      label: topicCfg.label,
      categories: Object.entries(langTopics).map(([id, cfg]) => ({
        id,
        label: cfg.label,
      })),
      videos: videos.slice(0, 24),
      playlists: playlists.slice(0, 8),
    };
    homeFeedCache.set(cacheKey, payload);
    sendJson(res, 200, payload);
    return true;
  }

  // 6. Single YouTube Video Metadata fetcher
  if (pathname === '/api/yt-video' && method === 'GET') {
    if (!enforceRateLimit(mediaFetchLimiter, `media:${clientIp}`, res)) return true;
    const videoId = (url.searchParams.get('v') || '').trim();
    if (!isValidYouTubeVideoId(videoId)) {
      sendJson(res, 400, { error: 'videoId không hợp lệ.' });
      return true;
    }
    const [ytsRes, oembedRes] = await Promise.allSettled([
      yts({ videoId }),
      fetchWithTimeout(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(
          `https://www.youtube.com/watch?v=${videoId}`
        )}&format=json`,
        {},
        8_000
      ).then((r) => (r.ok ? r.json() : null)),
    ]);

    const v = ytsRes.status === 'fulfilled' ? ytsRes.value : null;
    const oe = oembedRes.status === 'fulfilled' ? (oembedRes.value as any) : null;

    sendJson(res, 200, {
      videoId: isValidYouTubeVideoId(v?.videoId) ? v.videoId : videoId,
      title: v?.title || sanitizeText(oe?.title || '', 200) || `Video (${videoId})`,
      thumbnail:
        isSafeHttpUrl(v?.thumbnail || v?.image) ||
        isSafeHttpUrl(oe?.thumbnail_url) ||
        `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
      duration: v?.timestamp || '',
      author: v?.author?.name || sanitizeText(oe?.author_name || '', 120) || '',
    });
    return true;
  }

  // 7. Multi-language Dictionary & Character Lookup API (`/api/lookup`, with `/api/kanji` backward-compatible alias)
  if ((pathname === '/api/lookup' || pathname === '/api/kanji') && method === 'GET') {
    if (!enforceRateLimit(mediaFetchLimiter, `media:${clientIp}`, res)) return true;
    const q = sanitizeText(url.searchParams.get('q') || '', 64);
    const rawLang = (url.searchParams.get('lang') || 'ja').trim();
    const lang: LearnLang = pathname === '/api/kanji' ? 'ja' : isValidLearnLang(rawLang) ? rawLang : 'ja';
    const rawTl = (url.searchParams.get('tl') || 'vi').trim();
    const tl: UiLang = isValidUiLang(rawTl) ? rawTl : 'vi';
    const rawType = (url.searchParams.get('type') || (pathname === '/api/kanji' ? 'kanji' : 'word')).trim();
    const type: 'word' | 'char' = rawType === 'kanji' || rawType === 'char' ? 'char' : 'word';

    if (!q) {
      sendJson(res, 400, { error: 'Tham số tra cứu q không hợp lệ.' });
      return true;
    }
    if (type === 'char' && !isSingleKanji(q)) {
      sendJson(res, 400, { error: 'Tra cứu ký tự Hán yêu cầu đúng 1 chữ Hán.' });
      return true;
    }

    const cacheKey = `${lang}:${tl}:${type}:${q}`;
    const cached = kanjiCache.get(cacheKey);
    if (cached) {
      if (type === 'char') {
        const mn = await getStoredMnemonic(cached.kanji || q);
        sendJson(res, 200, mn ? { ...cached, decomposition: mn.decomposition, mnemonic: mn.mnemonic } : cached);
      } else {
        sendJson(res, 200, cached);
      }
      return true;
    }

    const gSl = toGoogleTranslateLang(lang);
    const gTl = toGoogleTranslateLang(tl);

    // Helper: Google Translate dictionary lookup (returns main translation + POS dictionary entries + romanization)
    const fetchGoogleDict = async (queryText: string) => {
      const gUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
        gSl
      )}&tl=${encodeURIComponent(gTl)}&dt=t&dt=bd&dt=rm&q=${encodeURIComponent(queryText)}`;
      const gRes = await fetchWithTimeout(gUrl, {}, 10_000);
      const gData = gRes.ok ? await gRes.json() : null;
      const mainTranslation = (gData?.[0] || [])
        .map((item: any) => (typeof item?.[0] === 'string' ? item[0] : ''))
        .join('')
        .trim();
      const romanization =
        (gData?.[0] || [])
          .map((item: any) => (typeof item?.[3] === 'string' ? item[3] : ''))
          .find((s: string) => Boolean(s)) || '';

      const meanings: Array<{ kind: string; mean: string; examples?: any[] }> = [];
      if (Array.isArray(gData?.[1])) {
        for (const group of gData[1]) {
          const kind = typeof group?.[0] === 'string' ? group[0] : '';
          const terms = Array.isArray(group?.[1]) ? group[1].slice(0, 5).join('; ') : '';
          if (terms) {
            meanings.push({ kind, mean: terms });
          }
        }
      }
      if (meanings.length === 0 && mainTranslation) {
        meanings.push({ kind: '', mean: mainTranslation });
      }
      return { mainTranslation, romanization, meanings };
    };

    // === ENGLISH WORD LOOKUP (Free Dictionary API + Google Translate to targetLang, LexiLens-style) ===
    if (lang === 'en') {
      let ipa = '';
      let audioUrl = '';
      let pos = '';
      let definition = '';
      const examples: Array<{ content: string; mean?: string }> = [];
      const dictMeanings: Array<{ kind: string; mean: string; examples?: any[] }> = [];
      try {
        const cleanEn = q.toLowerCase().replace(/[^a-z'-]/g, '');
        if (cleanEn) {
          const dRes = await fetchWithTimeout(
            `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanEn)}`,
            {},
            8_000
          );
          if (dRes.ok) {
            const entries = await dRes.json();
            const first = Array.isArray(entries) ? entries[0] : null;
            if (first) {
              const phonetics = Array.isArray(first.phonetics) ? first.phonetics : [];
              ipa = first.phonetic || '';
              for (const p of phonetics) {
                if (!ipa && typeof p?.text === 'string' && p.text.trim()) {
                  ipa = p.text.trim();
                }
                if (typeof p?.audio === 'string' && p.audio.trim()) {
                  const candidate = p.audio.startsWith('//') ? `https:${p.audio}` : p.audio.trim();
                  if (isSafeHttpUrl(candidate)) {
                    if (!audioUrl) audioUrl = candidate;
                    if (candidate.includes('-us.mp3') || candidate.includes('-uk.mp3')) {
                      audioUrl = candidate;
                      break;
                    }
                  }
                }
              }
              for (const m of (first.meanings || []).slice(0, 3)) {
                if (!pos && m.partOfSpeech) pos = m.partOfSpeech;
                const defs = (m.definitions || []).slice(0, 2);
                for (const def of defs) {
                  if (def?.definition) {
                    if (!definition) definition = def.definition;
                    if (def.example && examples.length < 2) {
                      examples.push({ content: def.example });
                    }
                    dictMeanings.push({
                      kind: m.partOfSpeech || '',
                      mean: def.definition,
                      examples: def.example ? [{ content: def.example, mean: '' }] : undefined,
                    });
                  }
                }
              }
            }
          }
        }
      } catch {
        // Fallback to Google Translate below
      }

      const combinedMeanings: Array<{ kind: string; mean: string; examples?: any[] }> = [];
      if (tl !== 'en') {
        try {
          const gDict = await fetchGoogleDict(q);
          for (const m of gDict.meanings.slice(0, 4)) {
            if (!pos && m.kind) pos = m.kind;
            combinedMeanings.push(m);
          }
        } catch {
          // ignore
        }
      }
      if (tl === 'en') {
        for (const m of dictMeanings.slice(0, 5)) {
          combinedMeanings.push(m);
        }
      } else if (combinedMeanings.length === 0) {
        for (const m of dictMeanings.slice(0, 3)) {
          combinedMeanings.push(m);
        }
      }

      if (combinedMeanings.length > 0 || ipa || definition) {
        const result = {
          type: 'word',
          lang: 'en',
          word: q,
          pos: pos || undefined,
          reading: ipa,
          ipa,
          audioUrl: audioUrl || undefined,
          definition: definition || undefined,
          examples: examples.length > 0 ? examples : undefined,
          meanings: combinedMeanings,
        };
        kanjiCache.set(cacheKey, result);
        sendJson(res, 200, result);
        return true;
      }
      sendJson(res, 200, { query: q, lang: 'en', notFound: true });
      return true;
    }

    // === KOREAN WORD LOOKUP (Google Translate Dict + Revised Romanization) ===
    if (lang === 'ko') {
      const localRoman = romanizeKorean(q);
      try {
        const gDict = await fetchGoogleDict(q);
        if (gDict.meanings.length > 0) {
          const result = {
            type: 'word',
            lang: 'ko',
            word: q,
            pos: gDict.meanings[0]?.kind || undefined,
            reading: gDict.romanization || localRoman,
            romanization: gDict.romanization || localRoman,
            meanings: gDict.meanings,
          };
          kanjiCache.set(cacheKey, result);
          sendJson(res, 200, result);
          return true;
        }
      } catch {
        // ignore
      }
      sendJson(res, 200, {
        type: 'word',
        lang: 'ko',
        word: q,
        reading: localRoman,
        romanization: localRoman,
        meanings: [],
        notFound: true,
      });
      return true;
    }

    // === CHINESE WORD & HANZI CHAR LOOKUP (pinyin-pro + Google Translate + shared kanji_mnemonics) ===
    if (lang === 'zh') {
      const py = pinyin(q, { toneType: 'symbol', nonZh: 'consecutive' }).trim();
      if (type === 'char') {
        const storedMn = await getStoredMnemonic(q);
        let hanViet = '';
        let strokes: number | string = '';
        let compDetail: any[] = [];
        let meaning = '';
        try {
          const mRes = await fetchWithTimeout(
            'https://mazii.net/api/search',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ dict: 'javi', type: 'kanji', query: q, page: 1 }),
            },
            6_000
          );
          if (mRes.ok) {
            const mData = await mRes.json();
            const k = mData?.results?.[0];
            if (k) {
              hanViet = (k.mean || '').toUpperCase();
              strokes = k.stroke_count || '';
              compDetail = k.compDetail || [];
              if (tl === 'vi') {
                meaning = (k.detail || '').split('\n')[0].replace(/^VD:.*/, '').trim();
              }
            }
          }
        } catch {
          // Optional enrichment
        }
        if (!meaning && tl !== 'zh') {
          try {
            const gDict = await fetchGoogleDict(q);
            meaning = gDict.mainTranslation;
          } catch {
            // ignore
          }
        }
        const result = {
          type: 'kanji',
          lang: 'zh',
          kanji: q,
          pinyin: py,
          hanViet: tl === 'vi' ? hanViet : '',
          meaning: meaning || py,
          fullDetail: '',
          on: py,
          kun: '',
          jlpt: '',
          strokes,
          compDetail,
          decomposition: storedMn?.decomposition || undefined,
          mnemonic: storedMn?.mnemonic || undefined,
        };
        kanjiCache.set(cacheKey, result);
        sendJson(res, 200, result);
        return true;
      }

      try {
        const gDict = await fetchGoogleDict(q);
        if (gDict.meanings.length > 0 || py) {
          const result = {
            type: 'word',
            lang: 'zh',
            word: q,
            pos: gDict.meanings[0]?.kind || undefined,
            reading: py,
            pinyin: py,
            meanings: gDict.meanings,
          };
          kanjiCache.set(cacheKey, result);
          sendJson(res, 200, result);
          return true;
        }
      } catch {
        // ignore
      }
      sendJson(res, 200, { query: q, lang: 'zh', reading: py, notFound: true });
      return true;
    }

    // === JAPANESE WORD & KANJI LOOKUP (Mazii + Google Translate to targetLang + kanji_mnemonics) ===
    if (type === 'word') {
      const maziiDict = tl === 'en' ? 'jaen' : 'javi';
      if (tl === 'vi' || tl === 'en') {
        try {
          const mRes = await fetchWithTimeout(
            'https://mazii.net/api/search',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ dict: maziiDict, type: 'word', query: q, page: 1 }),
            },
            10_000
          );
          const data = mRes.ok ? await mRes.json() : null;
          const w = data?.data?.[0];
          if (w && w.means?.length) {
            const mappedMeanings = (w.means || []).map((m: any) => ({
              kind: m.kind || '',
              mean: m.mean || '',
              examples: (m.examples || []).slice(0, 2),
            }));
            const topExamples = mappedMeanings
              .flatMap((m: any) => m.examples || [])
              .filter((ex: any) => ex && ex.content)
              .slice(0, 2);
            const result = {
              type: 'word',
              lang: 'ja',
              word: w.word || q,
              pos: mappedMeanings[0]?.kind || undefined,
              reading: w.phonetic || '',
              examples: topExamples.length > 0 ? topExamples : undefined,
              meanings: mappedMeanings,
            };
            kanjiCache.set(cacheKey, result);
            sendJson(res, 200, result);
            return true;
          }
        } catch {
          // Fallback to Google Translate below
        }
      }

      try {
        const gDict = await fetchGoogleDict(q);
        if (gDict.meanings.length > 0) {
          const result = {
            type: 'word',
            lang: 'ja',
            word: q,
            reading: gDict.romanization || '',
            meanings: gDict.meanings,
          };
          kanjiCache.set(cacheKey, result);
          sendJson(res, 200, result);
          return true;
        }
      } catch {
        // ignore
      }

      sendJson(res, 200, { query: q, lang: 'ja', notFound: true });
      return true;
    }

    // Japanese single Kanji lookup
    const maziiKanjiDict = tl === 'en' ? 'jaen' : 'javi';
    const mRes = await fetchWithTimeout(
      'https://mazii.net/api/search',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dict: maziiKanjiDict, type: 'kanji', query: q, page: 1 }),
      },
      10_000
    );

    if (!mRes.ok) {
      throw new HttpError(502, 'Mazii API tạm thời không phản hồi.');
    }

    const data = await mRes.json();
    const k = data?.results?.[0];
    if (!k) {
      sendJson(res, 200, { kanji: q, notFound: true });
      return true;
    }

    const storedMn = await getStoredMnemonic(k.kanji || q);
    let localizedMeaning = (k.detail || '').split('\n')[0].replace(/^VD:.*/, '').trim();
    if (tl !== 'vi' && tl !== 'en') {
      try {
        const gDict = await fetchGoogleDict(q);
        if (gDict.mainTranslation) localizedMeaning = gDict.mainTranslation;
      } catch {
        // keep default
      }
    }
    const result = {
      type: 'kanji',
      lang: 'ja',
      kanji: k.kanji || q,
      hanViet: tl === 'vi' ? (k.mean || '').toUpperCase() : '',
      meaning: localizedMeaning,
      fullDetail: k.detail || '',
      on: k.on || '',
      kun: k.kun || '',
      jlpt: k.level?.[0] || '',
      strokes: k.stroke_count || '',
      compDetail: k.compDetail || [],
      decomposition: storedMn?.decomposition || undefined,
      mnemonic: storedMn?.mnemonic || undefined,
    };

    kanjiCache.set(cacheKey, result);
    sendJson(res, 200, result);
    return true;
  }

  // 8. Kanji Mnemonic Shared Cache (stores AI breakdown & mnemonic for instant reuse)
  if (pathname === '/api/kanji-mnemonic' && method === 'GET') {
    const kanji = (url.searchParams.get('kanji') || '').trim();
    if (!isSingleKanji(kanji)) {
      sendJson(res, 400, { error: 'Tham số kanji phải là đúng 1 chữ Hán hợp lệ.' });
      return true;
    }
    const row = await getStoredMnemonic(kanji);
    sendJson(res, 200, { mnemonicData: row || null });
    return true;
  }

  if (pathname === '/api/kanji-mnemonic' && method === 'POST') {
    const user = await getAuthUser(req);
    if (!user) {
      sendJson(res, 401, { error: 'Vui lòng đăng nhập để đóng góp bộ nhớ Kanji.' });
      return true;
    }
    if (!enforceRateLimit(mnemonicWriteLimiter, `mn:${clientIp}:${user.id}`, res)) {
      return true;
    }

    const body = await readJsonBody<{
      items?: Array<{
        kanji?: unknown;
        hanViet?: unknown;
        decomposition?: unknown;
        mnemonic?: unknown;
      }>;
    }>(req, 32 * 1024);

    if (!Array.isArray(body.items) || body.items.length === 0) {
      sendJson(res, 400, { error: 'Danh sách items không hợp lệ.' });
      return true;
    }
    if (body.items.length > 24) {
      sendJson(res, 400, { error: 'Tối đa 24 chữ Kanji mỗi lần lưu.' });
      return true;
    }

    const db = await getDb();
    const mnemonicsTable = db.table('kanji_mnemonics');
    const isPrivileged = canPublishCommunitySub(user);
    // Regular users may only populate missing mnemonics (prevents overwriting shared cache)
    const upsertSql = isPrivileged
      ? `INSERT INTO ${mnemonicsTable} (kanji, han_viet, decomposition, mnemonic, updated_at)
         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(kanji) DO UPDATE SET
           han_viet = CASE WHEN excluded.han_viet != '' THEN excluded.han_viet ELSE ${mnemonicsTable}.han_viet END,
           decomposition = excluded.decomposition,
           mnemonic = excluded.mnemonic,
           updated_at = CURRENT_TIMESTAMP`
      : `INSERT INTO ${mnemonicsTable} (kanji, han_viet, decomposition, mnemonic, updated_at)
         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(kanji) DO NOTHING`;

    let savedCount = 0;
    for (const item of body.items) {
      if (!item || typeof item !== 'object') continue;
      const k = typeof item.kanji === 'string' ? item.kanji.trim() : '';
      if (!isSingleKanji(k)) continue;
      const d = sanitizeText(item.decomposition || '', 400);
      const m = sanitizeText(item.mnemonic || '', 500);
      if (!d && !m) continue;
      const hv = sanitizeText(item.hanViet || '', 64).toUpperCase();
      await db.execute(upsertSql, [k, hv, d, m]);
      savedCount++;
    }

    if (savedCount === 0) {
      sendJson(res, 400, { error: 'Không có mục Kanji hợp lệ để lưu.' });
      return true;
    }

    sendJson(res, 200, { ok: true, savedCount });
    return true;
  }

  return false;
}
