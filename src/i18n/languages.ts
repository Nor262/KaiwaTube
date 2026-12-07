export type LearnLang = 'ja' | 'en' | 'ko' | 'zh';
export type UiLang = 'vi' | 'en' | 'ja' | 'ko' | 'zh';
export type SourceLangPreference = 'auto' | LearnLang;

export interface LearnLangMeta {
  code: LearnLang;
  shortLabel: string;
  nativeName: string;
  englishName: string;
  bcp47: string;
  googleTranslateCode: string;
  hasRubyPronunciation: boolean;
  hasCharacterBreakdown: boolean;
}

export const LEARN_LANGUAGES: Record<LearnLang, LearnLangMeta> = {
  ja: {
    code: 'ja',
    shortLabel: 'JA',
    nativeName: '日本語',
    englishName: 'Japanese',
    bcp47: 'ja-JP',
    googleTranslateCode: 'ja',
    hasRubyPronunciation: true,
    hasCharacterBreakdown: true,
  },
  en: {
    code: 'en',
    shortLabel: 'EN',
    nativeName: 'English',
    englishName: 'English',
    bcp47: 'en-US',
    googleTranslateCode: 'en',
    hasRubyPronunciation: false,
    hasCharacterBreakdown: false,
  },
  ko: {
    code: 'ko',
    shortLabel: 'KO',
    nativeName: '한국어',
    englishName: 'Korean',
    bcp47: 'ko-KR',
    googleTranslateCode: 'ko',
    hasRubyPronunciation: true,
    hasCharacterBreakdown: false,
  },
  zh: {
    code: 'zh',
    shortLabel: 'ZH',
    nativeName: '中文',
    englishName: 'Chinese',
    bcp47: 'zh-CN',
    googleTranslateCode: 'zh-CN',
    hasRubyPronunciation: true,
    hasCharacterBreakdown: true,
  },
};

export const LEARN_LANG_LIST: LearnLang[] = ['ja', 'en', 'ko', 'zh'];

export const UI_LANG_OPTIONS: Array<{ code: UiLang; label: string; short: string }> = [
  { code: 'vi', label: 'Tiếng Việt', short: 'VI' },
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'ja', label: '日本語', short: 'JA' },
  { code: 'ko', label: '한국어', short: 'KO' },
  { code: 'zh', label: '中文', short: 'ZH' },
];

export function isValidLearnLang(val: unknown): val is LearnLang {
  return val === 'ja' || val === 'en' || val === 'ko' || val === 'zh';
}

export function isValidUiLang(val: unknown): val is UiLang {
  return val === 'vi' || val === 'en' || val === 'ja' || val === 'ko' || val === 'zh';
}

export function normalizeYouTubeLangCode(raw: string | undefined | null): LearnLang | null {
  if (!raw) return null;
  const low = raw.trim().toLowerCase();
  if (low === 'ja' || low.startsWith('ja-')) return 'ja';
  if (low === 'en' || low.startsWith('en-')) return 'en';
  if (low === 'ko' || low.startsWith('ko-')) return 'ko';
  if (
    low === 'zh' ||
    low.startsWith('zh-') ||
    low === 'cmn' ||
    low === 'yue'
  ) {
    return 'zh';
  }
  return null;
}

export function detectLanguageFromText(sample: string): LearnLang {
  const clean = (sample || '').trim();
  if (!clean) return 'ja';
  // Hiragana or Katakana uniquely identifies Japanese
  if (/[\u3040-\u309f\u30a0-\u30ff]/.test(clean)) return 'ja';
  // Hangul uniquely identifies Korean
  if (/[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/.test(clean)) return 'ko';
  // CJK Ideographs without Kana -> Chinese (Simplified or Traditional)
  if (/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(clean)) return 'zh';
  return 'en';
}

export function toGoogleTranslateLang(lang: string): string {
  const low = String(lang || '').trim().toLowerCase();
  if (low === 'auto') return 'auto';
  if (low === 'zh' || low === 'zh-cn' || low === 'zh-hans') return 'zh-CN';
  if (low === 'zh-tw' || low === 'zh-hant') return 'zh-TW';
  if (low === 'ja' || low === 'en' || low === 'ko' || low === 'vi') return low;
  return 'auto';
}

export function detectBrowserUiLang(): UiLang {
  if (typeof navigator === 'undefined') return 'vi';
  const raw = (navigator.language || 'vi').toLowerCase();
  if (raw.startsWith('vi')) return 'vi';
  if (raw.startsWith('ja')) return 'ja';
  if (raw.startsWith('ko')) return 'ko';
  if (raw.startsWith('zh')) return 'zh';
  return 'en';
}
