import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  LearnLang,
  UiLang,
  detectBrowserUiLang,
  isValidLearnLang,
  isValidUiLang,
} from './languages';
import { TRANSLATIONS, TranslationDict } from './translations';

const UI_LANG_KEY = 'kaiwatube_ui_lang';
const TARGET_LANG_KEY = 'kaiwatube_target_lang';
const LEARN_LANG_KEY = 'kaiwatube_learn_lang';

interface I18nContextValue {
  uiLang: UiLang;
  setUiLang: (lang: UiLang) => void;
  /** 'follow' means automatically follow uiLang */
  targetLangSetting: 'follow' | UiLang;
  setTargetLangSetting: (val: 'follow' | UiLang) => void;
  /** Resolved concrete target language for translations & AI explanations */
  targetLang: UiLang;
  learnLang: LearnLang;
  setLearnLang: (lang: LearnLang) => void;
  t: (key: keyof TranslationDict) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [uiLang, setUiLangState] = useState<UiLang>(() => {
    if (typeof window === 'undefined') return 'vi';
    const saved = localStorage.getItem(UI_LANG_KEY);
    return isValidUiLang(saved) ? saved : detectBrowserUiLang();
  });

  const [targetLangSetting, setTargetLangSettingState] = useState<'follow' | UiLang>(() => {
    if (typeof window === 'undefined') return 'follow';
    const saved = localStorage.getItem(TARGET_LANG_KEY);
    if (saved === 'follow') return 'follow';
    return isValidUiLang(saved) ? saved : 'follow';
  });

  const [learnLang, setLearnLangState] = useState<LearnLang>(() => {
    if (typeof window === 'undefined') return 'ja';
    const saved = localStorage.getItem(LEARN_LANG_KEY);
    return isValidLearnLang(saved) ? saved : 'ja';
  });

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = uiLang;
    }
  }, [uiLang]);

  const setUiLang = useCallback((lang: UiLang) => {
    setUiLangState(lang);
    try {
      localStorage.setItem(UI_LANG_KEY, lang);
    } catch {}
  }, []);

  const setTargetLangSetting = useCallback((val: 'follow' | UiLang) => {
    setTargetLangSettingState(val);
    try {
      localStorage.setItem(TARGET_LANG_KEY, val);
    } catch {}
  }, []);

  const setLearnLang = useCallback((lang: LearnLang) => {
    setLearnLangState(lang);
    try {
      localStorage.setItem(LEARN_LANG_KEY, lang);
    } catch {}
  }, []);

  const targetLang: UiLang = targetLangSetting === 'follow' ? uiLang : targetLangSetting;

  const t = useCallback(
    (key: keyof TranslationDict): string => {
      return TRANSLATIONS[uiLang]?.[key] || TRANSLATIONS.vi[key] || key;
    },
    [uiLang]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      uiLang,
      setUiLang,
      targetLangSetting,
      setTargetLangSetting,
      targetLang,
      learnLang,
      setLearnLang,
      t,
    }),
    [uiLang, setUiLang, targetLangSetting, setTargetLangSetting, targetLang, learnLang, setLearnLang, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}
