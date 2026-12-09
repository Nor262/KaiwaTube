import type { LearnLang, SourceLangPreference, UiLang } from './i18n/languages';

export interface TimedWord {
  text: string;
  start: number;
  end: number;
}

export interface SubtitleCue {
  id: string;
  start: number;
  end: number;
  ja: string;
  vi?: string;
  lang?: LearnLang;
  targetLang?: UiLang;
  words?: TimedWord[];
}

export interface FuriganaPart {
  text: string;
  ruby?: string;
}

export interface TokenizedWord {
  surface: string;
  baseForm: string;
  reading: string;
  pos: string;
  hasKanji: boolean;
  furiganaParts: FuriganaPart[];
}

export interface ExtensionSettings {
  enabled: boolean;
  showFurigana: boolean;
  showVietnamese: boolean;
  autoPauseOnHover: boolean;
  autoPauseEndOfCue: boolean;
  fontSize: 'sm' | 'md' | 'lg';
  uiLang: UiLang;
  targetLangSetting: 'follow' | UiLang;
  sourceLangPreference: SourceLangPreference;
  apiBaseUrl: string;
  geminiApiKey: string;
  geminiModel: string;
  aiContextTranslate: boolean;
}

export const DEFAULT_EXTENSION_SETTINGS: ExtensionSettings = {
  enabled: true,
  showFurigana: true,
  showVietnamese: true,
  autoPauseOnHover: true,
  autoPauseEndOfCue: false,
  fontSize: 'md',
  uiLang: 'vi',
  targetLangSetting: 'follow',
  sourceLangPreference: 'auto',
  apiBaseUrl: 'https://kaiwatube.hostbynor.id.vn',
  geminiApiKey: '',
  geminiModel: 'gemini-3.5-flash-lite',
  aiContextTranslate: false,
};

export function resolveTargetLang(settings: Pick<ExtensionSettings, 'uiLang' | 'targetLangSetting'>): UiLang {
  return settings.targetLangSetting === 'follow' ? settings.uiLang : settings.targetLangSetting;
}

export interface KanjiInfo {
  type: 'kanji';
  lang?: LearnLang;
  kanji: string;
  hanViet: string;
  pinyin?: string;
  meaning: string;
  fullDetail?: string;
  on?: string;
  kun?: string;
  jlpt?: string;
  strokes?: string | number;
  compDetail?: Array<{ w: string; h: string | null }>;
  decomposition?: string;
  mnemonic?: string;
}

export interface WordInfo {
  type: 'word';
  lang?: LearnLang;
  word: string;
  pos?: string;
  reading: string;
  ipa?: string;
  audioUrl?: string;
  pinyin?: string;
  romanization?: string;
  definition?: string;
  examples?: Array<{ content?: string; mean?: string; transcription?: string }>;
  meanings: Array<{
    kind: string;
    mean: string;
    examples?: Array<{ content?: string; mean?: string; transcription?: string }>;
  }>;
}

export interface SavedSubtitleTrack {
  id: number;
  videoId: string;
  title: string;
  authorName?: string;
  cueCount?: number;
  cues: SubtitleCue[];
}

export interface SubtitleSourceOption {
  id: string;
  label: string;
  kind: 'youtube_cc' | 'community' | 'uploaded' | 'ai_merged';
  cues: SubtitleCue[];
}

export interface JapaneseAnalysisResult {
  text: string;
  reading: string;
  translation: string;
  jlptLevel: string;
  ellipsis?: string;
  conjugations?: Array<{
    surface: string;
    baseForm: string;
    formName: string;
    chain: string;
    reason: string;
  }>;
  tokens?: Array<{
    surface: string;
    reading: string;
    pos: string;
    meaning: string;
  }>;
  kanjiList?: Array<{
    kanji: string;
    hanViet: string;
    meaning: string;
    onyomi?: string[];
    kunyomi?: string[];
    strokes?: number;
    jlpt?: string;
    decomposition?: string;
    mnemonic?: string;
    radicals?: Array<{ radical: string; name: string; meaning: string }>;
  }>;
  grammarPoints?: Array<{
    pattern: string;
    formula: string;
    meaning: string;
    explanation: string;
    jlpt?: string;
  }>;
}
