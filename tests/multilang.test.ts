import { describe, expect, test } from 'bun:test';
import {
  detectLanguageFromText,
  normalizeYouTubeLangCode,
  toGoogleTranslateLang,
  UI_LANG_OPTIONS,
} from '../src/i18n/languages';
import { TRANSLATIONS } from '../src/i18n/translations';
import { romanizeKorean } from '../src/services/koreanRomanizer';
import { tokenizeForLang } from '../src/services/multiLangTokenizer';
import {
  DEFAULT_GEMINI_MODEL,
  heuristicGroupWindow,
  isNonSpeechSubtitle,
  joinSubtitleFragments,
  normalizeAndClampGroups,
  resolveActiveGeminiModel,
} from '../src/services/subtitleMerger';

describe('Multi-language detection & normalization', () => {
  test('detectLanguageFromText accurately distinguishes JA, KO, ZH (Simplified & Traditional), and EN', () => {
    expect(detectLanguageFromText('今日はいい天気ですね。')).toBe('ja');
    expect(detectLanguageFromText('안녕하세요, 만나서 반갑습니다!')).toBe('ko');
    expect(detectLanguageFromText('今天天气很好，我们去学习中文吧。')).toBe('zh');
    expect(detectLanguageFromText('今天的天氣真好，我們一起學習中文吧。')).toBe('zh');
    expect(detectLanguageFromText('Hello everyone, welcome to KaiwaTube!')).toBe('en');
  });

  test('normalizeYouTubeLangCode maps YouTube caption codes cleanly', () => {
    expect(normalizeYouTubeLangCode('ja')).toBe('ja');
    expect(normalizeYouTubeLangCode('en-US')).toBe('en');
    expect(normalizeYouTubeLangCode('ko')).toBe('ko');
    expect(normalizeYouTubeLangCode('zh-Hans')).toBe('zh');
    expect(normalizeYouTubeLangCode('zh-Hant')).toBe('zh');
    expect(normalizeYouTubeLangCode('zh-TW')).toBe('zh');
    expect(normalizeYouTubeLangCode('vi')).toBeNull();
  });

  test('toGoogleTranslateLang maps internal codes safely', () => {
    expect(toGoogleTranslateLang('zh')).toBe('zh-CN');
    expect(toGoogleTranslateLang('vi')).toBe('vi');
    expect(toGoogleTranslateLang('auto')).toBe('auto');
    expect(toGoogleTranslateLang('invalid_code')).toBe('auto');
  });
});

describe('Korean Revised Romanization', () => {
  test('romanizes common Korean words accurately', () => {
    expect(romanizeKorean('안녕')).toBe('annyeong');
    expect(romanizeKorean('사랑')).toBe('sarang');
    expect(romanizeKorean('한국어')).toBe('hangugeo');
    expect(romanizeKorean('Hello')).toBe('Hello');
  });
});

describe('Multi-language tokenizer & pronunciation ruby', () => {
  test('generates tone-marked Pinyin ruby for Simplified and Traditional Chinese', () => {
    const simplified = tokenizeForLang('你好世界', 'zh');
    expect(simplified.some((t) => t.hasHanzi && Boolean(t.ruby))).toBe(true);
    const joinedSimpRuby = simplified.map((t) => t.ruby || '').join(' ');
    expect(joinedSimpRuby).toContain('nǐ');

    const traditional = tokenizeForLang('學習中文', 'zh');
    expect(traditional.some((t) => t.hasHanzi && Boolean(t.ruby))).toBe(true);
    const joinedTradRuby = traditional.map((t) => t.ruby || '').join(' ');
    expect(joinedTradRuby).toContain('xué');
  });

  test('generates Revised Romanization ruby for Korean', () => {
    const tokens = tokenizeForLang('안녕하세요', 'ko');
    const koreanToken = tokens.find((t) => !t.isPunct);
    expect(koreanToken?.ruby).toBeTruthy();
    expect(koreanToken?.ruby).toContain('annyeong');
  });

  test('tokenizes English words without inline ruby', () => {
    const tokens = tokenizeForLang("Don't give up!", 'en');
    const words = tokens.filter((t) => !t.isPunct).map((t) => t.text);
    expect(words).toEqual(["Don't", 'give', 'up']);
    expect(tokens.every((t) => !t.ruby)).toBe(true);
  });
});

describe('UI i18n dictionary completeness', () => {
  test('all 5 UI languages contain identical translation keys', () => {
    const baseKeys = Object.keys(TRANSLATIONS.vi).sort();
    for (const opt of UI_LANG_OPTIONS) {
      const keys = Object.keys(TRANSLATIONS[opt.code]).sort();
      expect(keys).toEqual(baseKeys);
    }
  });
});

describe('Multi-language Subtitle Merger & Model Migration', () => {
  test('migrates deprecated gemini-2.5-flash to new default model', () => {
    expect(resolveActiveGeminiModel('gemini-2.5-flash')).toBe(DEFAULT_GEMINI_MODEL);
    expect(resolveActiveGeminiModel('')).toBe(DEFAULT_GEMINI_MODEL);
    expect(resolveActiveGeminiModel('gemini-3.8-flash')).toBe('gemini-3.8-flash');
  });

  test('joins fragments cleanly for JA, ZH, EN, and KO', () => {
    expect(joinSubtitleFragments(['今日は', 'いい天気', 'ですね。'], 'ja')).toBe('今日はいい天気ですね。');
    expect(joinSubtitleFragments(['今天天气', '非常好', '！'], 'zh')).toBe('今天天气非常好！');
    expect(joinSubtitleFragments(['This is an inter-', 'national', 'event', '!'], 'en')).toBe(
      'This is an international event!'
    );
    expect(joinSubtitleFragments(['안녕하세요', '반갑습니다'], 'ko')).toBe('안녕하세요 반갑습니다');
  });

  test('detects non-speech tags and never merges across long silences or drops lines', () => {
    expect(isNonSpeechSubtitle('[♪]')).toBe(true);
    expect(isNonSpeechSubtitle('[Music]')).toBe(true);
    expect(isNonSpeechSubtitle('Hello')).toBe(false);

    const cues = [
      { id: '0', start: 0, end: 1.5, ja: 'Hello' },
      { id: '1', start: 1.6, end: 3.0, ja: 'world.' },
      { id: '2', start: 6.0, end: 7.5, ja: '[Music]' },
      { id: '3', start: 8.0, end: 9.5, ja: 'Next scene' },
      { id: '4', start: 9.6, end: 11.0, ja: 'starts now.' },
    ];

    // Even if AI returns one giant illegal group [0, 4], clamp splits across silence (3.0s) & [Music]
    const clamped = normalizeAndClampGroups([[0, 4]], cues, 0, 4, 'en');
    expect(clamped).toEqual([
      [0, 1],
      [2, 2],
      [3, 4],
    ]);

    // Even if AI drops index 2 and returns [[0, 1], [3, 4]], index 2 is automatically repaired
    const repaired = normalizeAndClampGroups([[0, 1], [3, 4]], cues, 0, 4, 'en');
    expect(repaired).toEqual([
      [0, 1],
      [2, 2],
      [3, 4],
    ]);

    // Heuristic fallback groups cleanly for Korean too
    const koCues = [
      { id: '0', start: 0, end: 1.2, ja: '오늘 날씨가' },
      { id: '1', start: 1.3, end: 2.5, ja: '정말 좋네요.' },
      { id: '2', start: 2.7, end: 4.0, ja: '같이 산책할까요?' },
    ];
    expect(heuristicGroupWindow(koCues, 0, 2, 'ko')).toEqual([
      [0, 1],
      [2, 2],
    ]);
  });
});
