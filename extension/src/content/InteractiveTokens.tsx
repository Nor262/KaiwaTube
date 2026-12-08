import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TokenizedWord } from '../types';
import { containsKanji } from '../services/kuromojiEngine';
import { tokenizeMultiLang } from '../services/multiLangTokenizer';
import type { LearnLang, UiLang } from '../i18n/languages';
import { WordPopover } from './WordPopover';

interface InteractiveTokensProps {
  text: string;
  apiBaseUrl: string;
  sourceLang?: LearnLang;
  targetLang?: UiLang;
  uiLang?: UiLang;
  geminiApiKey?: string;
  geminiModel?: string;
  showFurigana?: boolean;
  className?: string;
  enableHover?: boolean;
  onHoverStateChange?: (isOpen: boolean) => void;
}

const POPOVER_HOST_ID = 'kaiwatube-watch-popover-host';

function getOrCreatePopoverMount(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  let host = document.getElementById(POPOVER_HOST_ID);
  if (!host) {
    host = document.createElement('div');
    host.id = POPOVER_HOST_ID;
    host.style.position = 'fixed';
    host.style.inset = '0';
    host.style.zIndex = '2147483647';
    host.style.pointerEvents = 'none';
    const shadow = host.attachShadow({ mode: 'open' });
    const cssLink = document.createElement('link');
    cssLink.rel = 'stylesheet';
    cssLink.href = chrome.runtime.getURL('content.css');
    shadow.appendChild(cssLink);
    const mount = document.createElement('div');
    mount.id = 'kw-popover-portal-mount';
    shadow.appendChild(mount);
    const parent = document.fullscreenElement || document.documentElement;
    parent.appendChild(host);
  } else {
    const targetParent = document.fullscreenElement || document.documentElement;
    if (host.parentElement !== targetParent) {
      targetParent.appendChild(host);
    }
  }
  return host.shadowRoot?.getElementById('kw-popover-portal-mount') || null;
}

function makeFallbackToken(text: string): TokenizedWord[] {
  if (!text) return [];
  return [
    {
      surface: text,
      baseForm: text,
      reading: '',
      pos: '',
      hasKanji: containsKanji(text),
      furiganaParts: [{ text }],
    },
  ];
}

export const InteractiveTokens: React.FC<InteractiveTokensProps> = React.memo(
  ({
    text,
    apiBaseUrl,
    sourceLang = 'ja',
    targetLang = 'vi',
    uiLang = 'vi',
    geminiApiKey = '',
    geminiModel = 'gemini-3.5-flash-lite',
    showFurigana = false,
    className = '',
    enableHover = true,
    onHoverStateChange,
  }) => {
    const [tokens, setTokens] = useState<TokenizedWord[]>(() => makeFallbackToken(text));
    const [activeToken, setActiveToken] = useState<TokenizedWord | null>(null);
    const [isPinned, setIsPinned] = useState(false);
    const [popupPos, setPopupPos] = useState<{ x: number; y: number; placeBelow: boolean } | null>(
      null
    );

    const hoverTimerRef = useRef<number | null>(null);
    const leaveTimerRef = useRef<number | null>(null);
    const isPinnedRef = useRef(false);
    isPinnedRef.current = isPinned;

    useEffect(() => {
      setTokens(makeFallbackToken(text));
      setActiveToken(null);
      setIsPinned(false);
      setPopupPos(null);
      if (!text?.trim()) return;

      let cancelled = false;
      void tokenizeMultiLang(text, sourceLang)
        .then((res) => {
          if (!cancelled && res.length > 0) {
            setTokens(res);
          }
        })
        .catch(() => {});

      return () => {
        cancelled = true;
      };
    }, [text, sourceLang]);

    const clearTimers = () => {
      if (hoverTimerRef.current) {
        window.clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
      if (leaveTimerRef.current) {
        window.clearTimeout(leaveTimerRef.current);
        leaveTimerRef.current = null;
      }
    };

    const closePopover = () => {
      clearTimers();
      setActiveToken(null);
      setIsPinned(false);
      setPopupPos(null);
      onHoverStateChange?.(false);
    };

    const openForElement = (tok: TokenizedWord, el: HTMLElement, pin: boolean) => {
      const rect = el.getBoundingClientRect();
      const tooltipW = 360;
      const padding = 12;
      let x = rect.left + rect.width / 2;
      if (x + tooltipW / 2 > window.innerWidth - padding) {
        x = window.innerWidth - tooltipW / 2 - padding;
      }
      if (x - tooltipW / 2 < padding) {
        x = tooltipW / 2 + padding;
      }
      const placeBelow = rect.top < 360;
      const y = placeBelow ? rect.bottom + 8 : rect.top - 8;

      setPopupPos({ x, y, placeBelow });
      setActiveToken(tok);
      setIsPinned(pin);
      onHoverStateChange?.(true);
    };

    const scheduleClose = () => {
      if (isPinnedRef.current) return;
      clearTimers();
      leaveTimerRef.current = window.setTimeout(() => {
        if (!isPinnedRef.current) {
          closePopover();
        }
      }, 220);
    };

    useEffect(() => {
      return () => clearTimers();
    }, []);

    const portalMount = activeToken && popupPos ? getOrCreatePopoverMount() : null;

    return (
      <span className={`relative inline ${className}`}>
        {tokens.map((tok, idx) => {
          const isPunct =
            !tok.surface.trim() || /^[。、！？!?.\s()（）「」『』【】・]+$/.test(tok.surface);

          if (isPunct) {
            return <span key={`${tok.surface}-${idx}`}>{tok.surface}</span>;
          }

          return (
            <span
              key={`${tok.surface}-${idx}`}
              onMouseEnter={(e) => {
                if (!enableHover || isPinnedRef.current) return;
                const el = e.currentTarget;
                clearTimers();
                hoverTimerRef.current = window.setTimeout(() => {
                  openForElement(tok, el, false);
                }, 180);
              }}
              onMouseLeave={() => {
                if (!enableHover) return;
                scheduleClose();
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                clearTimers();
                openForElement(tok, e.currentTarget, true);
              }}
              className={`inline-block rounded px-0.5 cursor-pointer transition-colors ${
                tok.hasKanji
                  ? 'border-b border-dashed border-[#f7c873]/55 hover:bg-[#e50914]/35 hover:text-white'
                  : 'hover:bg-white/15 hover:text-white'
              }`}
            >
              {showFurigana
                ? tok.furiganaParts.map((part, pIdx) =>
                    part.ruby ? (
                      <ruby key={pIdx}>
                        {part.text}
                        <rt>{part.ruby}</rt>
                      </ruby>
                    ) : (
                      <React.Fragment key={pIdx}>{part.text}</React.Fragment>
                    )
                  )
                : tok.surface}
            </span>
          );
        })}

        {activeToken &&
          popupPos &&
          portalMount &&
          createPortal(
            <div
              style={{
                position: 'fixed',
                left: `${popupPos.x}px`,
                top: `${popupPos.y}px`,
                transform: popupPos.placeBelow ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
                pointerEvents: 'auto',
                zIndex: 2147483647,
              }}
            >
              <WordPopover
                token={activeToken}
                apiBaseUrl={apiBaseUrl}
                sourceLang={sourceLang}
                targetLang={targetLang}
                uiLang={uiLang}
                geminiApiKey={geminiApiKey}
                geminiModel={geminiModel}
                isPinned={isPinned}
                onTogglePin={() => setIsPinned((v) => !v)}
                onMouseEnter={() => {
                  if (leaveTimerRef.current) {
                    window.clearTimeout(leaveTimerRef.current);
                    leaveTimerRef.current = null;
                  }
                }}
                onMouseLeave={scheduleClose}
                onClose={closePopover}
              />
            </div>,
            portalMount
          )}
      </span>
    );
  }
);
