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
