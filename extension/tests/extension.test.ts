import { describe, expect, it } from 'bun:test';
import path from 'node:path';
import {
  alignFuriganaParts,
  extractUniqueKanjiChars,
  katakanaToHiragana,
  tokenizeJapaneseWithFurigana,
} from '../src/services/kuromojiEngine';
import {
  findActiveSubtitleCue,
  normalizeSubtitleCueTimings,
  parseSrtOrVtt,
} from '../src/services/subtitleTiming';
import {
  extractVideoIdFromUrl,
  parseYouTubeTranscriptXml,
  selectBestSourceTrack,
} from '../src/adapters/youtubeAdapter';
import { tokenizeMultiLang } from '../src/services/multiLangTokenizer';
import { romanizeKorean } from '../src/services/koreanRomanizer';

describe('Kuromoji offline engine', () => {
  it('converts katakana to hiragana and aligns okurigana furigana cleanly', () => {
    expect(katakanaToHiragana('タベル')).toBe('たべる');
    expect(alignFuriganaParts('食べる', 'たべる')).toEqual([
      { text: '食', ruby: 'た' },
      { text: 'べる' },
    ]);
    expect(alignFuriganaParts('安心', 'あんしん')).toEqual([
      { text: '安心', ruby: 'あんしん' },
    ]);
    expect(alignFuriganaParts('です', 'です')).toEqual([{ text: 'です' }]);
    expect(extractUniqueKanjiChars('明日から日本語を勉強します')).toEqual([
      '明',
      '日',
      '本',
      '語',
      '勉',
      '強',
    ]);
  });

  it('tokenizes Japanese sentence using local IPADIC dictionary', async () => {
    const dicPath = path.resolve(import.meta.dir, '../public/dict/') + '/';
    const tokens = await tokenizeJapaneseWithFurigana('日本語を勉強しています', dicPath);
    expect(tokens.length).toBeGreaterThan(2);
    const nihongo = tokens.find((t) => t.surface === '日本語');
    expect(nihongo).toBeDefined();
    expect(nihongo?.reading).toBe('にほんご');
    expect(nihongo?.hasKanji).toBe(true);
    expect(nihongo?.furiganaParts).toEqual([{ text: '日本語', ruby: 'にほんご' }]);
  });
});

describe('Subtitle timing & parsers', () => {
  it('normalizes overlapping timings and binary-searches active cues', () => {
    const cues = normalizeSubtitleCueTimings([
      { id: '2', start: 5.0, end: 8.0, ja: 'おかえり。' },
      { id: '1', start: 1.0, end: 6.0, ja: 'ただいま。' },
    ]);
    expect(cues[0].ja).toBe('ただいま。');
    expect(cues[0].end).toBeLessThan(cues[1].start);
    expect(findActiveSubtitleCue(cues, 2.5)?.id).toBe('1');
    expect(findActiveSubtitleCue(cues, 6.5)?.id).toBe('2');
    expect(findActiveSubtitleCue(cues, 0.2)).toBeNull();
  });

  it('parses SRT and VTT bilingual files cleanly', () => {
    const srt = `1
00:00:01,000 --> 00:00:03,500
ただいま。
Tôi đã về rồi đây.`;
    const parsed = parseSrtOrVtt(srt);
    expect(parsed.length).toBe(1);
    expect(parsed[0].ja).toBe('ただいま。');
    expect(parsed[0].vi).toBe('Tôi đã về rồi đây.');
    expect(parsed[0].start).toBe(1);
    expect(parsed[0].end).toBe(3.5);
  });

  it('extracts YouTube watch videoId and parses srv3 & classic XML transcripts', () => {
    expect(extractVideoIdFromUrl('https://www.youtube.com/watch?v=7yG1rfe_6bA&t=24s')).toBe(
      '7yG1rfe_6bA'
    );
    expect(extractVideoIdFromUrl('https://www.youtube.com/results?search_query=anime')).toBeNull();

    const srv3 = '<timedtext><body><p t="1200" d="2500">おはよう&amp;ございます</p></body></timedtext>';
    const pCues = parseYouTubeTranscriptXml(srv3);
    expect(pCues).toEqual([{ start: 1.2, end: 3.7, text: 'おはよう&ございます' }]);

    const classic = '<transcript><text start="4.5" dur="1.5">大丈夫？</text></transcript>';
    const tCues = parseYouTubeTranscriptXml(classic);
    expect(tCues).toEqual([{ start: 4.5, end: 6, text: '大丈夫？' }]);
  });

  it('selects best YouTube track for manual & auto multi-language preferences', () => {
    const tracks = [
      { languageCode: 'en', kind: 'asr', baseUrl: 'https://www.youtube.com/api/timedtext?lang=en' },
      { languageCode: 'ko', baseUrl: 'https://www.youtube.com/api/timedtext?lang=ko' },
      { languageCode: 'zh-Hant', baseUrl: 'https://www.youtube.com/api/timedtext?lang=zh-Hant' },
    ];
    expect(selectBestSourceTrack(tracks, 'auto')?.languageCode).toBe('ko');
    expect(selectBestSourceTrack(tracks, 'zh')?.languageCode).toBe('zh-Hant');
    expect(selectBestSourceTrack(tracks, 'en')?.languageCode).toBe('en');
  });

  it('tokenizes Chinese (Pinyin), Korean (Romanization), and English cleanly', async () => {
    const zhTokens = await tokenizeMultiLang('你好世界', 'zh');
    expect(zhTokens.some((t) => t.furiganaParts.some((p) => Boolean(p.ruby)))).toBe(true);

    expect(romanizeKorean('한국어')).toBe('hangugeo');
    const koTokens = await tokenizeMultiLang('안녕하세요', 'ko');
    expect(koTokens.some((t) => t.reading.includes('annyeong'))).toBe(true);

    const enTokens = await tokenizeMultiLang('Hello world', 'en');
    expect(enTokens.filter((t) => t.pos === 'word').map((t) => t.surface)).toEqual(['Hello', 'world']);
    expect(enTokens.every((t) => t.furiganaParts.every((p) => !p.ruby))).toBe(true);
  });
});
