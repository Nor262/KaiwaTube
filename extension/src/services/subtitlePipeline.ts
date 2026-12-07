import { SubtitleCue, SubtitleSourceOption } from '../types';
import { fetchYouTubeBilingualSubtitles } from '../adapters/youtubeAdapter';
import { fetchCommunitySubtitles } from './kaiwatubeApi';
import { normalizeSubtitleCueTimings } from './subtitleTiming';
import {
  LEARN_LANGUAGES,
  type LearnLang,
  type SourceLangPreference,
  type UiLang,
} from '../i18n/languages';

export async function loadSubtitleSourcesForVideo(
  videoId: string,
  apiBaseUrl: string,
  sourceLangPref: SourceLangPreference = 'auto',
  targetLang: UiLang = 'vi'
): Promise<{
  sources: SubtitleSourceOption[];
  activeSourceId: string | null;
  detectedLang: LearnLang;
}> {
  const [ytRes, communityTracks] = await Promise.all([
    fetchYouTubeBilingualSubtitles(videoId, sourceLangPref, targetLang),
    fetchCommunitySubtitles(videoId, apiBaseUrl),
  ]);

  const sources: SubtitleSourceOption[] = [];

  if (ytRes.cues.length > 0) {
    const langShort = LEARN_LANGUAGES[ytRes.detectedLang].shortLabel;
    sources.push({
      id: 'youtube_cc',
      label: `YouTube CC · ${langShort}→${targetLang.toUpperCase()} (${ytRes.cues.length})`,
      kind: 'youtube_cc',
      cues: ytRes.cues,
    });
  }

  for (const track of communityTracks) {
    const normalized: SubtitleCue[] = normalizeSubtitleCueTimings(track.cues || []);
    if (normalized.length > 0) {
      sources.push({
        id: `community_${track.id}`,
        label: `👑 ${track.title} (${normalized.length})`,
        kind: 'community',
        cues: normalized,
      });
    }
  }

  return {
    sources,
    activeSourceId: sources[0]?.id || null,
    detectedLang: ytRes.detectedLang,
  };
}
