import React, { useState } from 'react';
import {
  PauseCircle,
  Repeat,
  SkipBack,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import { ExtensionSettings, resolveTargetLang, SubtitleCue } from '../types';
import type { LearnLang } from '../i18n/languages';
import { TRANSLATIONS } from '../i18n/translations';
import { InteractiveTokens } from './InteractiveTokens';

interface NetflixSubtitleOverlayProps {
  cue: SubtitleCue | null;
  sourceLang: LearnLang;
  settings: ExtensionSettings;
  loopCue: boolean;
  onStepCue: (delta: -1 | 1) => void;
  onToggleLoop: () => void;
  onToggleSetting: (key: 'showFurigana' | 'showVietnamese' | 'autoPauseEndOfCue') => void;
  onCycleFontSize: () => void;
  onAnalyzeCue: (cue: SubtitleCue) => void;
  onPauseVideoForLookup: () => void;
  onResumeVideoAfterLookup: () => void;
}

export const NetflixSubtitleOverlay: React.FC<NetflixSubtitleOverlayProps> = ({
  cue,
  sourceLang,
  settings,
  loopCue,
  onStepCue,
  onToggleLoop,
  onToggleSetting,
  onCycleFontSize,
  onAnalyzeCue,
  onPauseVideoForLookup,
  onResumeVideoAfterLookup,
}) => {
  const [hoveredControls, setHoveredControls] = useState(false);
  const targetLang = resolveTargetLang(settings);
  const dict = TRANSLATIONS[settings.uiLang] || TRANSLATIONS.vi;

  if (!settings.enabled || !cue) {
    return null;
  }

  const jaFontClass =
    settings.fontSize === 'sm'
      ? 'text-[18px] sm:text-[20px]'
      : settings.fontSize === 'lg'
      ? 'text-[26px] sm:text-[30px]'
      : 'text-[22px] sm:text-[25px]';

  const viFontClass =
    settings.fontSize === 'sm'
      ? 'text-xs sm:text-sm'
      : settings.fontSize === 'lg'
      ? 'text-base sm:text-lg'
      : 'text-sm sm:text-base';

  return (
    <div
      onMouseEnter={() => setHoveredControls(true)}
      onMouseLeave={() => setHoveredControls(false)}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="pointer-events-auto relative flex flex-col items-center gap-2 max-w-[92%] mx-auto select-text"
    >
      {/* Netflix Cinema Subtitle Pill */}
      <div className="px-4 py-2 rounded-xl bg-black/80 border border-white/10 shadow-2xl text-center">
        <div className={`${jaFontClass} font-semibold text-[#f7c873] leading-relaxed kw-sub-shadow`}>
          <InteractiveTokens
            text={cue.ja}
            apiBaseUrl={settings.apiBaseUrl}
            sourceLang={sourceLang}
            targetLang={targetLang}
            uiLang={settings.uiLang}
            geminiApiKey={settings.geminiApiKey}
            geminiModel={settings.geminiModel}
            showFurigana={settings.showFurigana && sourceLang !== 'en'}
            enableHover={true}
            onHoverStateChange={(isOpen) => {
              if (!settings.autoPauseOnHover) return;
              if (isOpen) onPauseVideoForLookup();
              else onResumeVideoAfterLookup();
            }}
          />
        </div>

        {settings.showVietnamese && cue.vi && (
          <div className={`${viFontClass} font-medium text-neutral-100 mt-0.5 kw-sub-shadow`}>
            {cue.vi}
          </div>
        )}
      </div>

      {/* Compact Hover Control Dock */}
      <div
        className={`flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#141414]/90 border border-white/15 shadow-lg text-[11px] transition-opacity duration-150 ${
          hoveredControls || loopCue || settings.autoPauseEndOfCue ? 'opacity-100' : 'opacity-75'
        }`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onStepCue(-1);
          }}
          className="p-1.5 rounded-full hover:bg-white/10 text-neutral-200"
          title="Lùi 1 câu (Phím A)"
        >
          <SkipBack className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleLoop();
          }}
          className={`px-2 py-1 rounded-full flex items-center gap-1 font-medium transition-colors ${
            loopCue ? 'bg-[#e50914] text-white' : 'hover:bg-white/10 text-neutral-300'
          }`}
          title="Lặp lại câu này (Phím S)"
        >
          <Repeat className="w-3 h-3" />
          <span>{dict.btnLoopCue}</span>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onStepCue(1);
          }}
          className="p-1.5 rounded-full hover:bg-white/10 text-neutral-200"
          title="Tiến 1 câu (Phím D)"
        >
          <SkipForward className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-3.5 bg-white/15 mx-0.5" />

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSetting('autoPauseEndOfCue');
          }}
          className={`px-2 py-1 rounded-full flex items-center gap-1 font-medium transition-colors ${
            settings.autoPauseEndOfCue
              ? 'bg-[#e50914] text-white'
              : 'hover:bg-white/10 text-neutral-300'
          }`}
          title="Tự dừng cuối câu để nhại lại (Phím Q)"
        >
          <PauseCircle className="w-3 h-3" />
          <span>{dict.extToggleAutoPauseEnd}</span>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSetting('showFurigana');
          }}
          className={`px-2 py-1 rounded-full font-semibold transition-colors ${
            settings.showFurigana ? 'bg-white/20 text-[#f7c873]' : 'text-neutral-400 hover:bg-white/10'
          }`}
          title="Bật/tắt Furigana (Phím F)"
        >
          あ
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSetting('showVietnamese');
          }}
          className={`px-2 py-1 rounded-full font-semibold transition-colors ${
            settings.showVietnamese ? 'bg-white/20 text-white' : 'text-neutral-400 hover:bg-white/10'
          }`}
          title="Bật/tắt nghĩa Việt (Phím V)"
        >
          VI
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onCycleFontSize();
          }}
          className="px-2 py-1 rounded-full font-semibold text-neutral-300 hover:bg-white/10 transition-colors"
          title="Đổi cỡ chữ phụ đề (S / M / L)"
        >
          {settings.fontSize.toUpperCase()}
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAnalyzeCue(cue);
          }}
          className="px-2 py-1 rounded-full bg-white/10 hover:bg-[#e50914] text-[#f7c873] hover:text-white flex items-center gap-1 font-semibold transition-colors"
          title="AI Giải thích câu này"
        >
          <Sparkles className="w-3 h-3" />
          <span>AI</span>
        </button>
      </div>
    </div>
  );
};
