import React, { useEffect, useState } from 'react';
import { Check, Globe, KeyRound, Play, Server, Sparkles } from 'lucide-react';
import { DEFAULT_EXTENSION_SETTINGS, ExtensionSettings } from '../types';
import { loadExtensionSettings, saveExtensionSettings } from '../services/settingsStorage';
import {
  LEARN_LANGUAGES,
  UI_LANG_OPTIONS,
  type LearnLang,
  type SourceLangPreference,
  type UiLang,
} from '../i18n/languages';
import { TRANSLATIONS } from '../i18n/translations';

export const Popup: React.FC = () => {
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_EXTENSION_SETTINGS);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    void loadExtensionSettings().then(setSettings);
  }, []);

  const update = (partial: Partial<ExtensionSettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }));
    void saveExtensionSettings(partial).then(() => {
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 1200);
    });
  };

  const dict = TRANSLATIONS[settings.uiLang] || TRANSLATIONS.vi;

  return (
    <div className="p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#e50914] flex items-center justify-center font-black text-base shadow">
            K
          </div>
          <div>
            <div className="font-bold text-sm leading-tight">
              KaiwaTube <span className="text-[#e50914]">Watch</span>
            </div>
            <div className="text-[11px] text-neutral-400">JA · EN · KO · ZH</div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => update({ enabled: !settings.enabled })}
          className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors ${
            settings.enabled ? 'bg-[#e50914] text-white' : 'bg-[#2a2a2a] text-neutral-400'
          }`}
        >
          {settings.enabled ? dict.extEnabled : dict.extDisabled}
        </button>
      </div>

      {/* Multi-Language Settings */}
      <div className="space-y-2 text-xs pb-2 border-b border-white/10">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-400">
          <Globe className="w-3.5 h-3.5 text-[#f7c873]" />
          <span>{dict.settingsLanguageSection}</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-[10px] text-neutral-400 block">{dict.uiLangLabel}</span>
            <select
              value={settings.uiLang}
              onChange={(e) => update({ uiLang: e.target.value as UiLang })}
              className="w-full px-2 py-1.5 rounded-lg bg-[#1d1d1d] border border-white/10 text-white text-xs focus:outline-none focus:border-[#e50914]"
            >
              {UI_LANG_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.short} · {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[10px] text-neutral-400 block">{dict.targetLangLabel}</span>
            <select
              value={settings.targetLangSetting}
              onChange={(e) => update({ targetLangSetting: e.target.value as 'follow' | UiLang })}
              className="w-full px-2 py-1.5 rounded-lg bg-[#1d1d1d] border border-white/10 text-white text-xs focus:outline-none focus:border-[#e50914]"
            >
              <option value="follow">{dict.targetLangFollowUi}</option>
              {UI_LANG_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.short} · {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-[10px] text-neutral-400 block">{dict.extSourceLang}</span>
          <select
            value={settings.sourceLangPreference}
            onChange={(e) => update({ sourceLangPreference: e.target.value as SourceLangPreference })}
            className="w-full px-2 py-1.5 rounded-lg bg-[#1d1d1d] border border-white/10 text-white text-xs focus:outline-none focus:border-[#e50914]"
          >
            <option value="auto">{dict.langAuto} (JA / EN / KO / ZH)</option>
            {(['ja', 'en', 'ko', 'zh'] as LearnLang[]).map((code) => (
              <option key={code} value={code}>
                {LEARN_LANGUAGES[code].shortLabel} · {LEARN_LANGUAGES[code].nativeName}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Toggles */}
      <div className="space-y-2 text-xs">
        {[
          { key: 'showFurigana' as const, label: dict.extTogglePronunciation },
          { key: 'showVietnamese' as const, label: dict.extToggleTranslation },
          { key: 'autoPauseOnHover' as const, label: dict.extToggleAutoPauseHover },
          { key: 'autoPauseEndOfCue' as const, label: dict.extToggleAutoPauseEnd },
        ].map((item) => (
          <label
            key={item.key}
            className="flex items-center justify-between p-2.5 rounded-lg bg-[#1d1d1d] border border-white/5 cursor-pointer hover:border-white/15"
          >
            <span className="text-neutral-200">{item.label}</span>
            <input
              type="checkbox"
              checked={settings[item.key]}
              onChange={(e) => update({ [item.key]: e.target.checked })}
              className="accent-[#e50914] w-4 h-4"
            />
          </label>
        ))}
      </div>

      {/* Font Size */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold text-neutral-400">{dict.extFontSize}</div>
        <div className="grid grid-cols-3 gap-1.5 text-xs">
          {(['sm', 'md', 'lg'] as const).map((sz) => (
            <button
              key={sz}
              type="button"
              onClick={() => update({ fontSize: sz })}
              className={`py-1.5 rounded-lg font-semibold border transition-colors ${
                settings.fontSize === sz
                  ? 'bg-[#e50914] border-[#e50914] text-white'
                  : 'bg-[#1d1d1d] border-white/10 text-neutral-300 hover:border-white/25'
              }`}
            >
              {sz === 'sm' ? 'S' : sz === 'md' ? 'M' : 'L'}
            </button>
          ))}
        </div>
      </div>

      {/* Gemini API Key & Server */}
      <div className="space-y-2.5 pt-2 border-t border-white/10 text-xs">
        <label className="block space-y-1">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-400">
            <KeyRound className="w-3.5 h-3.5 text-[#f7c873]" />
            Gemini API Key
          </span>
          <input
            type="password"
            value={settings.geminiApiKey}
            onChange={(e) => update({ geminiApiKey: e.target.value })}
            placeholder="AIzaSy..."
            className="w-full px-2.5 py-1.5 rounded-lg bg-[#1d1d1d] border border-white/10 text-white placeholder-neutral-500 focus:outline-none focus:border-[#e50914]"
          />
        </label>

        <label className="block space-y-1">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-400">
            <Sparkles className="w-3.5 h-3.5 text-[#e50914]" />
            Gemini Model
          </span>
          <input
            type="text"
            value={settings.geminiModel}
            onChange={(e) => update({ geminiModel: e.target.value })}
            placeholder="gemini-3.5-flash-lite"
            className="w-full px-2.5 py-1.5 rounded-lg bg-[#1d1d1d] border border-white/10 text-white focus:outline-none focus:border-[#e50914]"
          />
        </label>

        <label className="flex items-center justify-between gap-2 pt-1 cursor-pointer">
          <span className="text-[11px] font-medium text-neutral-300">
            {dict.aiContextTranslateLabel}
          </span>
          <input
            type="checkbox"
            checked={Boolean(settings.aiContextTranslate)}
            onChange={(e) => update({ aiContextTranslate: e.target.checked })}
            className="w-4 h-4 accent-[#e50914] shrink-0 cursor-pointer"
          />
        </label>

        <label className="block space-y-1">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-400">
            <Server className="w-3.5 h-3.5 text-neutral-400" />
            KaiwaTube API Server
          </span>
          <input
            type="url"
            value={settings.apiBaseUrl}
            onChange={(e) => update({ apiBaseUrl: e.target.value })}
            placeholder="https://kaiwatube.hostbynor.id.vn"
            className="w-full px-2.5 py-1.5 rounded-lg bg-[#1d1d1d] border border-white/10 text-white focus:outline-none focus:border-[#e50914]"
          />
        </label>
      </div>

      {/* Footer / Shortcuts hint */}
      <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[11px] text-neutral-400">
        <span className="flex items-center gap-1">
          <Play className="w-3 h-3 text-[#e50914]" />
          A/S/D • Q • F • V
        </span>
        {savedNotice && (
          <span className="flex items-center gap-1 text-emerald-400 font-medium">
            <Check className="w-3 h-3" /> {dict.extSaved}
          </span>
        )}
      </div>
    </div>
  );
};
