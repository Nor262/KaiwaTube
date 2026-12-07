import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  ComprehensiveHoverData,
  KanjiInfo,
  lookupComprehensive,
} from '../services/kanji';
import { generateKanjiMnemonicWithGemini } from '../services/gemini';
import { tokenizeForLang, type MultiLangToken } from '../services/multiLangTokenizer';
import type { LearnLang, UiLang } from '../i18n/languages';
import { useI18n } from '../i18n/I18nContext';
import { Loader2, X, Pin, Lightbulb, Puzzle, Volume2 } from 'lucide-react';

interface InteractiveJapaneseTextProps {
  text: string;
  className?: string;
  onSentenceClick?: () => void;
  onHoverChange?: (isHovered: boolean) => void;
  apiKey?: string;
  geminiModel?: string;
  sourceLang?: LearnLang;
  targetLang?: UiLang;
  showPronunciation?: boolean;
}

function playWordAudio(text: string, lang: LearnLang, audioUrl?: string) {
  if (audioUrl) {
    try {
      const audio = new Audio(audioUrl);
      void audio.play().catch(() => {
        speakFallback(text, lang);
      });
      return;
    } catch {
      // fall through
    }
  }
  speakFallback(text, lang);
}

function speakFallback(text: string, lang: LearnLang) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'en' ? 'en-US' : lang === 'ko' ? 'ko-KR' : lang === 'zh' ? 'zh-CN' : 'ja-JP';
    window.speechSynthesis.speak(u);
  } catch {
    // ignore
  }
}

export const InteractiveJapaneseText: React.FC<InteractiveJapaneseTextProps> = React.memo(
  ({
    text,
    className = '',
    onHoverChange,
    apiKey,
    geminiModel,
    sourceLang = 'ja',
    targetLang: propTargetLang,
    showPronunciation = true,
  }) => {
    const { targetLang: ctxTargetLang, t } = useI18n();
    const targetLang = propTargetLang || ctxTargetLang;
    const [hoverData, setHoverData] = useState<ComprehensiveHoverData | null>(null);
    const [loadingToken, setLoadingToken] = useState<string | null>(null);
    const [activeToken, setActiveToken] = useState<string | null>(null);
    const [popupPos, setPopupPos] = useState<{
      x: number;
      y: number;
      placeBelow: boolean;
    } | null>(null);
    const [isPinned, setIsPinned] = useState(false);
    const [mnemonicLoadingChar, setMnemonicLoadingChar] = useState<string | null>(null);
    const [mnemonicError, setMnemonicError] = useState<string | null>(null);

    const hoverTimerRef = useRef<any>(null);
    const leaveTimerRef = useRef<any>(null);
    const isPinnedRef = useRef(false);
    isPinnedRef.current = isPinned;

    const closePopup = useCallback(() => {
      setIsPinned(false);
      isPinnedRef.current = false;
      setHoverData(null);
      setLoadingToken(null);
      setPopupPos(null);
      setActiveToken(null);
      setMnemonicLoadingChar(null);
      setMnemonicError(null);
      onHoverChange?.(false);
    }, [onHoverChange]);

    useEffect(() => {
      const handleOutsideClick = (e: MouseEvent) => {
        if (isPinnedRef.current) {
          const target = e.target as HTMLElement;
          if (
            !target.closest('.interactive-kanji-popup') &&
            !target.closest('.interactive-token-btn')
          ) {
            closePopup();
          }
        }
      };
      window.addEventListener('mousedown', handleOutsideClick);
      return () => window.removeEventListener('mousedown', handleOutsideClick);
    }, [closePopup]);

    const tokens: MultiLangToken[] = React.useMemo(() => {
      if (!text) return [];
      return tokenizeForLang(text, sourceLang);
    }, [text, sourceLang]);

    const calcPosition = (rect: DOMRect) => {
      const tooltipWidth = 340;
      const estimatedHeight = 290;
      const padding = 16;

      let x = rect.left + rect.width / 2;
      if (x + tooltipWidth / 2 > window.innerWidth - padding) {
        x = window.innerWidth - tooltipWidth / 2 - padding;
      }
      if (x - tooltipWidth / 2 < padding) {
        x = tooltipWidth / 2 + padding;
      }

      const placeBelow = rect.top < estimatedHeight + 40;
      const y = placeBelow ? rect.bottom + 8 : rect.top - 8;

      return { x, y, placeBelow };
    };

    const loadTokenData = async (rawWord: string, rect: DOMRect, pin: boolean) => {
      const clean = rawWord.trim();
      if (!clean) return;

      clearTimeout(hoverTimerRef.current);
      clearTimeout(leaveTimerRef.current);

      const pos = calcPosition(rect);
      setPopupPos(pos);
      setActiveToken(clean);
      setLoadingToken(clean);
      setMnemonicError(null);
      setIsPinned(pin);
      isPinnedRef.current = pin;
      onHoverChange?.(true);

      const data = await lookupComprehensive(clean, sourceLang, targetLang);
      setLoadingToken(null);
      setHoverData(data);
    };

    const handleLoadKanjiMnemonic = async (k: KanjiInfo) => {
      const effectiveKey = apiKey || localStorage.getItem('nihongo_gemini_key') || '';
      const effectiveModel =
        geminiModel || localStorage.getItem('nihongo_gemini_model') || 'gemini-2.5-flash';
      setMnemonicLoadingChar(k.kanji);
      setMnemonicError(null);

      try {
        const res = await generateKanjiMnemonicWithGemini(
          effectiveKey,
          k.kanji,
          {
            wordContext: hoverData?.wordInfo?.word || activeToken || undefined,
            hanViet: k.hanViet,
            meaning: k.meaning,
            compDetail: k.compDetail,
          },
          effectiveModel
        );
        setHoverData((prev) =>
          prev
            ? {
                ...prev,
                kanjiList: prev.kanjiList.map((item) =>
                  item.kanji === k.kanji
                    ? { ...item, decomposition: res.decomposition, mnemonic: res.mnemonic }
                    : item
                ),
              }
            : prev
        );
      } catch (err: any) {
        setMnemonicError(err?.message || 'Không thể tạo mẹo nhớ lúc này.');
      } finally {
        setMnemonicLoadingChar(null);
      }
    };

    const handleMouseEnter = (token: MultiLangToken, e: React.MouseEvent<HTMLSpanElement>) => {
      if (token.isPunct) return;
      if (isPinnedRef.current) return;

      clearTimeout(hoverTimerRef.current);
      clearTimeout(leaveTimerRef.current);

      const rect = e.currentTarget.getBoundingClientRect();
      onHoverChange?.(true);

      hoverTimerRef.current = setTimeout(() => {
        loadTokenData(token.text, rect, false);
      }, 70);
    };

    const handleMouseLeave = () => {
      clearTimeout(hoverTimerRef.current);
      if (isPinnedRef.current) return;

      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = setTimeout(() => {
        closePopup();
      }, 90);
    };

    const handlePopupMouseEnter = () => {
      clearTimeout(leaveTimerRef.current);
      onHoverChange?.(true);
    };

    const handlePopupMouseLeave = () => {
      if (isPinnedRef.current) return;
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = setTimeout(() => {
        closePopup();
      }, 80);
    };

    const handleClickToken = (token: MultiLangToken, e: React.MouseEvent<HTMLSpanElement>) => {
      e.stopPropagation();
      if (token.isPunct) return;

      if (isPinnedRef.current && activeToken === token.text.trim()) {
        closePopup();
        return;
      }

      const rect = e.currentTarget.getBoundingClientRect();
      loadTokenData(token.text, rect, true);
    };

    return (
      <span className={`inline relative ${className}`}>
        {tokens.map((token, idx) => {
          if (token.isPunct) {
            return (
              <span key={idx} className="text-[var(--muted)] select-none">
                {token.text}
              </span>
            );
          }

          const isTokenActive = activeToken === token.text;

          return (
            <span
              key={idx}
              onClick={(e) => handleClickToken(token, e)}
              onMouseEnter={(e) => handleMouseEnter(token, e)}
              onMouseLeave={handleMouseLeave}
              className={`interactive-token-btn nor-token ${
                isTokenActive
                  ? 'nor-token--active'
                  : token.hasHanzi
                  ? 'nor-token--kanji'
                  : ''
              }`}
              title={t('btnPin')}
            >
              {showPronunciation && token.ruby ? (
                <ruby>
                  {token.text}
                  <rt className="text-[0.6em] text-[var(--muted)] font-normal select-none">
                    {token.ruby}
                  </rt>
                </ruby>
              ) : (
                token.text
              )}
            </span>
          );
        })}

        {/* Floating Dictionary + Kanji Decomposition & Mnemonic Popup */}
        {popupPos && (hoverData || loadingToken) && (
          <div
            style={{
              position: 'fixed',
              left: `${popupPos.x}px`,
              top: `${popupPos.y}px`,
              transform: popupPos.placeBelow
                ? 'translate(-50%, 0)'
                : 'translate(-50%, -100%)',
              zIndex: 999999,
            }}
            onClick={(e) => e.stopPropagation()}
            onMouseEnter={handlePopupMouseEnter}
            onMouseLeave={handlePopupMouseLeave}
            className="interactive-kanji-popup nor-popup pointer-events-auto"
          >
            {loadingToken && !hoverData ? (
              <div className="flex items-center justify-center gap-2 py-4">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--text)]" strokeWidth={1.5} />
                <span className="osd" role="status">
                  Đang tra “{loadingToken}”…
                </span>
              </div>
            ) : hoverData ? (
              <div className="space-y-3">
                {/* Header: Word & Pin/Close Status */}
                <div className="border-b border-[var(--border)] pb-2.5 flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span
                        className="text-xl text-[var(--text)] tracking-wide"
                        style={{ fontFamily: 'var(--font-serif)', fontWeight: 400 }}
                      >
                        {hoverData.wordInfo?.word || activeToken}
                      </span>
                      {(hoverData.wordInfo?.ipa || hoverData.wordInfo?.reading) && (
                        <span className="text-xs font-mono text-[var(--muted)] bg-[var(--surface)] px-1.5 py-0.5 border border-[var(--border)]">
                          {hoverData.wordInfo.ipa || hoverData.wordInfo.reading}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          playWordAudio(
                            hoverData.wordInfo?.word || activeToken || '',
                            sourceLang,
                            hoverData.wordInfo?.audioUrl
                          )
                        }
                        className="nor-icon-btn w-6 h-6"
                        title={t('btnListenPronunciation')}
                        aria-label={t('btnListenPronunciation')}
                      >
                        <Volume2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>

                    {hoverData.wordInfo?.meanings?.[0] ? (
                      <div className="text-xs text-[var(--text)] font-medium leading-snug mt-1.5">
                        {hoverData.wordInfo.meanings[0].kind && (
                          <span className="osd text-xs text-[var(--muted)] mr-1.5">
                            ({hoverData.wordInfo.meanings[0].kind})
                          </span>
                        )}
                        {hoverData.wordInfo.meanings[0].mean}
                      </div>
                    ) : (
                      <div className="text-xs text-[var(--muted)] italic mt-1">
                        Nghĩa từ ghép được suy luận qua các chữ Hán bên dưới.
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isPinned ? (
                      <>
                        <span className="tag">
                          <Pin className="w-3 h-3" strokeWidth={1.5} /> Đã ghim
                        </span>
                        <button
                          type="button"
                          onClick={closePopup}
                          aria-label="Đóng bảng tra từ"
                          title="Đóng (Bỏ ghim)"
                          className="nor-icon-btn min-w-[36px] min-h-[36px]"
                        >
                          <X className="w-4 h-4" strokeWidth={1.5} />
                        </button>
                      </>
                    ) : (
                      <span className="osd text-xs flex items-center gap-1">
                        <Pin className="w-3 h-3" strokeWidth={1.5} /> Bấm ghim
                      </span>
                    )}
                  </div>
                </div>

                {hoverData.wordInfo?.meanings && hoverData.wordInfo.meanings.length > 1 && (
                  <div className="space-y-1 max-h-20 overflow-y-auto text-xs text-[var(--muted)] bg-[var(--surface)] p-2 border border-[var(--border)]">
                    {hoverData.wordInfo.meanings.slice(1, 3).map((m, mIdx) => (
                      <div key={mIdx} className="leading-snug">
                        <strong className="text-[var(--text)]">{mIdx + 2}. </strong>
                        {m.mean}
                      </div>
                    ))}
                  </div>
                )}

                {/* Individual Kanji Breakdown */}
                {hoverData.kanjiList.length > 0 && (
                  <div className="space-y-2 pt-1 border-t border-[var(--border)]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="osd text-sm text-[var(--text)]">
                        Từng chữ Hán ({hoverData.kanjiList.length})
                      </span>
                      <span className="text-[11px] text-[var(--muted)]">Chiết tự & mẹo nhớ</span>
                    </div>

                    {mnemonicError && (
                      <div className="notice notice--warn text-xs py-1.5 px-2" role="alert">
                        {mnemonicError}
                      </div>
                    )}

                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {hoverData.kanjiList.map((k, kIdx) => {
                        const freeRadicals = (k.compDetail || [])
                          .map((c) => `${c.w}${c.h ? ` (${c.h})` : ''}`)
                          .join(' + ');

                        return (
                          <div
                            key={kIdx}
                            className="p-2.5 bg-[var(--surface)] border border-[var(--border)] space-y-2"
                          >
                            <div className="flex items-start gap-2.5">
                              <div className="min-w-10 min-h-10 px-1.5 py-0.5 bg-[var(--bg)] border border-[var(--border-strong)] flex flex-col items-center justify-center shrink-0 overflow-hidden">
                                <span
                                  className="text-lg text-[var(--text)] leading-tight whitespace-nowrap"
                                  style={{ fontFamily: 'var(--font-serif)', fontWeight: 400 }}
                                >
                                  {k.kanji}
                                </span>
                                {k.strokes && (
                                  <span className="text-[9px] text-[var(--muted)] leading-none mt-0.5 whitespace-nowrap">
                                    {k.strokes} nét
                                  </span>
                                )}
                              </div>

                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-medium text-[var(--text)] uppercase tracking-wide">
                                    {k.hanViet}
                                  </span>
                                  {k.jlpt && <span className="tag text-xs">{k.jlpt}</span>}
                                </div>
                                <div className="text-xs text-[var(--text)] leading-snug mt-0.5 line-clamp-2">
                                  {k.meaning}
                                </div>
                                <div className="text-[11px] text-[var(--muted)] flex flex-wrap gap-2 mt-0.5">
                                  {k.on && (
                                    <span>
                                      <strong className="text-[var(--text)]">On:</strong> {k.on}
                                    </span>
                                  )}
                                  {k.kun && (
                                    <span>
                                      <strong className="text-[var(--text)]">Kun:</strong> {k.kun}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {(k.decomposition || freeRadicals) && (
                              <div className="text-[11px] text-[var(--text)] bg-[var(--bg)] px-2 py-1.5 border border-[var(--border)] flex items-start gap-1.5">
                                <Puzzle
                                  className="w-3.5 h-3.5 text-[var(--muted)] shrink-0 mt-0.5"
                                  strokeWidth={1.5}
                                />
                                <span>
                                  <strong>Chiết tự:</strong> {k.decomposition || freeRadicals}
                                </span>
                              </div>
                            )}

                            {k.mnemonic ? (
                              <div className="notice notice--ok text-[11px] py-1.5 px-2 flex items-start gap-1.5 leading-snug">
                                <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={1.5} />
                                <span>{k.mnemonic}</span>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleLoadKanjiMnemonic(k)}
                                disabled={mnemonicLoadingChar === k.kanji}
                                className="btn w-full min-h-[36px] py-1 px-2 text-sm"
                              >
                                {mnemonicLoadingChar === k.kanji ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                                    Đang tạo mẹo nhớ...
                                  </>
                                ) : (
                                  <>
                                    <Lightbulb className="w-3.5 h-3.5" strokeWidth={1.5} />
                                    Tạo mẹo nhớ 1 dòng
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {!hoverData.wordInfo && hoverData.kanjiList.length === 0 && (
                  <div className="text-xs text-[var(--muted)] text-center py-2">
                    Không tìm thấy từ này trong từ điển.
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}
      </span>
    );
  }
);
