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
import { Loader2, X, Pin, Lightbulb, Puzzle, Volume2, ChevronDown, Bookmark, BookmarkCheck } from 'lucide-react';
import type { StudyItem, StudyItemType } from '../types';
import { buildStudyItemKey } from '../services/studyExerciseEngine';

export type SaveStudyDraft = Omit<
  StudyItem,
  'id' | 'itemKey' | 'fsrs' | 'createdAt' | 'updatedAt'
>;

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
  contextSentence?: string;
  contextTranslation?: string;
  videoId?: string;
  videoTitle?: string;
  timestampSec?: number;
  savedItemKeys?: Set<string>;
  onSaveStudyItem?: (draft: SaveStudyDraft) => void;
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
    contextSentence,
    contextTranslation,
    videoId,
    videoTitle,
    timestampSec,
    savedItemKeys,
    onSaveStudyItem,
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
      maxHeight: number;
    } | null>(null);
    const [isPinned, setIsPinned] = useState(false);
    const [showOtherMeanings, setShowOtherMeanings] = useState(false);
    const [mnemonicLoadingChar, setMnemonicLoadingChar] = useState<string | null>(null);
    const [mnemonicError, setMnemonicError] = useState<string | null>(null);

    const instanceIdRef = useRef(`kt-popup-${Math.random().toString(36).slice(2, 10)}`);
    const hoverTimerRef = useRef<any>(null);
    const leaveTimerRef = useRef<any>(null);
    const isPinnedRef = useRef(false);
    isPinnedRef.current = isPinned;
    const isSelfHoveredRef = useRef(false);
    const onHoverChangeRef = useRef(onHoverChange);
    onHoverChangeRef.current = onHoverChange;

    const notifyHover = useCallback((hovered: boolean) => {
      if (hovered) {
        isSelfHoveredRef.current = true;
        onHoverChangeRef.current?.(true);
      } else if (isSelfHoveredRef.current) {
        isSelfHoveredRef.current = false;
        onHoverChangeRef.current?.(false);
      }
    }, []);

    const closePopup = useCallback(
      (shouldNotifyHover: boolean = true) => {
        setIsPinned(false);
        isPinnedRef.current = false;
        setHoverData(null);
        setLoadingToken(null);
        setPopupPos(null);
        setActiveToken(null);
        setMnemonicLoadingChar(null);
        setMnemonicError(null);
        if (shouldNotifyHover) {
          notifyHover(false);
        } else {
          isSelfHoveredRef.current = false;
        }
      },
      [notifyHover]
    );

    useEffect(() => {
      return () => {
        clearTimeout(hoverTimerRef.current);
        clearTimeout(leaveTimerRef.current);
        notifyHover(false);
      };
    }, [notifyHover]);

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
      const handleOtherPopupOpen = (e: Event) => {
        const custom = e as CustomEvent<{ id?: string }>;
        if (custom.detail?.id && custom.detail.id !== instanceIdRef.current) {
          closePopup(false);
        }
      };
      window.addEventListener('mousedown', handleOutsideClick);
      window.addEventListener('kaiwatube:kanji-popup-open', handleOtherPopupOpen);
      return () => {
        window.removeEventListener('mousedown', handleOutsideClick);
        window.removeEventListener('kaiwatube:kanji-popup-open', handleOtherPopupOpen);
      };
    }, [closePopup]);

    const tokens: MultiLangToken[] = React.useMemo(() => {
      if (!text) return [];
      return tokenizeForLang(text, sourceLang);
    }, [text, sourceLang]);

    const calcPosition = (rect: DOMRect) => {
      const tooltipWidth = 352;
      const padding = 16;
      const headerSafeTop = 68;
      const preferredHeight = 420;

      let x = rect.left + rect.width / 2;
      if (x + tooltipWidth / 2 > window.innerWidth - padding) {
        x = window.innerWidth - tooltipWidth / 2 - padding;
      }
      if (x - tooltipWidth / 2 < padding) {
        x = tooltipWidth / 2 + padding;
      }

      const spaceAbove = Math.max(0, rect.top - headerSafeTop - 8);
      const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - padding - 8);
      const placeBelow = spaceAbove < preferredHeight && spaceBelow > spaceAbove;
      const availableHeight = placeBelow ? spaceBelow : spaceAbove;
      const maxHeight = Math.max(200, Math.min(480, Math.floor(availableHeight)));
      const y = placeBelow ? rect.bottom + 8 : rect.top - 8;

      return { x, y, placeBelow, maxHeight };
    };

    const loadTokenData = async (rawWord: string, rect: DOMRect, pin: boolean) => {
      const clean = rawWord.trim();
      if (!clean) return;

      clearTimeout(hoverTimerRef.current);
      clearTimeout(leaveTimerRef.current);

      window.dispatchEvent(
        new CustomEvent('kaiwatube:kanji-popup-open', {
          detail: { id: instanceIdRef.current },
        })
      );

      const pos = calcPosition(rect);
      setPopupPos(pos);
      setActiveToken(clean);
      setLoadingToken(clean);
      setShowOtherMeanings(false);
      setMnemonicError(null);
      setIsPinned(pin);
      isPinnedRef.current = pin;
      notifyHover(true);

      const data = await lookupComprehensive(clean, sourceLang, targetLang);
      setLoadingToken(null);
      setHoverData(data);
    };

    const handleLoadKanjiMnemonic = async (k: KanjiInfo) => {
      const effectiveKey = apiKey || localStorage.getItem('nihongo_gemini_key') || '';
      const effectiveModel =
        geminiModel || localStorage.getItem('nihongo_gemini_model') || 'gemini-3.5-flash-lite';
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
      notifyHover(true);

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
      notifyHover(true);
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
      <span lang="ja" className={`inline relative ${className}`}>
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
              className={`interactive-token-btn kt-token ${
                isTokenActive
                  ? 'kt-token--active'
                  : token.hasHanzi
                  ? 'kt-token--kanji'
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
            lang="vi"
            style={{
              position: 'fixed',
              left: `${popupPos.x}px`,
              top: `${popupPos.y}px`,
              maxHeight: `${popupPos.maxHeight}px`,
              overflowY: 'auto',
              transform: popupPos.placeBelow
                ? 'translate(-50%, 0)'
                : 'translate(-50%, -100%)',
              zIndex: 999999,
            }}
            onClick={(e) => e.stopPropagation()}
            onMouseEnter={handlePopupMouseEnter}
            onMouseLeave={handlePopupMouseLeave}
            className="interactive-kanji-popup kt-popup pointer-events-auto"
          >
            {loadingToken && !hoverData ? (
              <div className="flex items-center justify-center gap-2 py-4">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--muted)]" strokeWidth={1.5} />
                <span className="text-[12px] text-[var(--muted)]" role="status">
                  Đang tra “{loadingToken}”…
                </span>
              </div>
            ) : hoverData ? (
              <div className="space-y-3">
                {/* Header: Word, POS, Pronunciation, Audio & Pin/Close (LexiLens-style) */}
                <div className="border-b border-[var(--border)] pb-2.5 flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span lang={sourceLang} className="kt-jp text-[20px] font-semibold text-[var(--text)] leading-tight">
                        {hoverData.wordInfo?.word || activeToken}
                      </span>
                      {(hoverData.wordInfo?.pos || hoverData.wordInfo?.meanings?.[0]?.kind) && (
                        <span className="text-[10.5px] font-mono uppercase px-1.5 py-0.5 rounded-[6px] bg-[var(--surface-2)] text-[var(--muted)] border border-[var(--border)]">
                          {hoverData.wordInfo?.pos || hoverData.wordInfo?.meanings?.[0]?.kind}
                        </span>
                      )}
                      {(hoverData.wordInfo?.ipa || hoverData.wordInfo?.reading) && (
                        <span className="text-[12px] font-mono text-[var(--grammar)] bg-[var(--grammar-soft)] px-2 py-0.5 rounded-[6px]">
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
                        className="kt-icon-btn w-7 h-7"
                        title={
                          hoverData.wordInfo?.audioUrl
                            ? `${t('btnListenPronunciation')} (Audio)`
                            : `${t('btnListenPronunciation')} (TTS)`
                        }
                        aria-label={t('btnListenPronunciation')}
                      >
                        <Volume2 className="w-3.5 h-3.5 text-[var(--accent)]" strokeWidth={1.75} />
                      </button>
                      {onSaveStudyItem && (() => {
                        const wordStr = (hoverData.wordInfo?.word || activeToken || '').trim();
                        const key = buildStudyItemKey('vocab' as StudyItemType, sourceLang, wordStr);
                        const isSaved = Boolean(savedItemKeys?.has(key));
                        const meaningStr =
                          hoverData.wordInfo?.meanings?.[0]?.mean ||
                          hoverData.kanjiList.map((k) => k.meaning).filter(Boolean).join('; ') ||
                          wordStr;
                        return (
                          <button
                            type="button"
                            onClick={() =>
                              onSaveStudyItem({
                                itemType: 'vocab',
                                sourceLang,
                                targetLang,
                                front: wordStr,
                                reading: hoverData.wordInfo?.ipa || hoverData.wordInfo?.reading || undefined,
                                pos: hoverData.wordInfo?.pos || hoverData.wordInfo?.meanings?.[0]?.kind || undefined,
                                meaning: meaningStr,
                                note: hoverData.wordInfo?.definition || undefined,
                                contextSentence: contextSentence || text,
                                contextTranslation,
                                audioUrl: hoverData.wordInfo?.audioUrl,
                                videoId,
                                videoTitle,
                                timestampSec,
                              })
                            }
                            className={`kt-btn kt-btn--sm h-7 px-2 text-[11px] ${
                              isSaved ? 'border-emerald-500 text-emerald-400' : ''
                            }`}
                            title={isSaved ? t('studySaved') : t('studySaveCard')}
                          >
                            {isSaved ? (
                              <BookmarkCheck className="w-3.5 h-3.5" strokeWidth={1.75} />
                            ) : (
                              <Bookmark className="w-3.5 h-3.5" strokeWidth={1.75} />
                            )}
                            <span>{isSaved ? t('studySaved') : t('studySaveCard')}</span>
                          </button>
                        );
                      })()}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isPinned ? (
                      <>
                        <span className="kt-badge kt-badge--kanji">
                          <Pin className="w-3 h-3" strokeWidth={1.5} /> {t('btnPinned')}
                        </span>
                        <button
                          type="button"
                          onClick={() => closePopup(true)}
                          aria-label="Đóng bảng tra từ"
                          title="Đóng (Bỏ ghim)"
                          className="kt-icon-btn kt-icon-btn--ghost w-7 h-7"
                        >
                          <X className="w-4 h-4" strokeWidth={1.5} />
                        </button>
                      </>
                    ) : (
                      <span className="text-[11px] text-[var(--muted)] flex items-center gap-1">
                        <Pin className="w-3 h-3" strokeWidth={1.5} /> {t('btnPin')}
                      </span>
                    )}
                  </div>
                </div>

                {/* Meaning, Description & Example Card (LexiLens-style) */}
                <div className="p-3 rounded-[10px] bg-[var(--bg)] border border-[var(--border)] space-y-2">
                  {hoverData.wordInfo?.meanings?.[0] ? (
                    <div className="text-[13.5px] font-semibold text-[var(--text)] leading-[1.45]">
                      {hoverData.wordInfo.meanings[0].mean}
                    </div>
                  ) : (
                    <div className="text-[12px] text-[var(--muted)] italic">
                      {hoverData.kanjiList.length > 0
                        ? 'Nghĩa từ ghép được suy luận qua các chữ Hán bên dưới.'
                        : t('popoverNoMeaning')}
                    </div>
                  )}

                  {hoverData.wordInfo?.definition &&
                    hoverData.wordInfo.definition !== hoverData.wordInfo?.meanings?.[0]?.mean && (
                      <p className="m-0 text-[12px] text-[var(--muted)] italic leading-[1.45]">
                        “{hoverData.wordInfo.definition}”
                      </p>
                    )}

                  {(() => {
                    const ex =
                      hoverData.wordInfo?.examples?.[0] ||
                      hoverData.wordInfo?.meanings?.[0]?.examples?.[0];
                    if (!ex?.content) return null;
                    return (
                      <div className="pt-2 border-t border-[var(--border)] text-[12px] space-y-0.5">
                        <div className="text-[var(--text-secondary)] leading-[1.4]">
                          “{ex.content}”
                        </div>
                        {ex.mean && (
                          <div className="text-[11.5px] text-[var(--muted)]">{ex.mean}</div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Collapsible Other Meanings Accordion */}
                {hoverData.wordInfo?.meanings && hoverData.wordInfo.meanings.length > 1 && (
                  <div className="rounded-[10px] border border-[var(--border)] overflow-hidden bg-[var(--bg)]">
                    <button
                      type="button"
                      onClick={() => setShowOtherMeanings((v) => !v)}
                      className="w-full flex items-center justify-between px-3 py-2 text-[12px] text-[var(--muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
                    >
                      <span>Các nghĩa khác ({hoverData.wordInfo.meanings.length - 1})</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-150 ${
                          showOtherMeanings ? 'rotate-180' : ''
                        }`}
                        strokeWidth={1.75}
                      />
                    </button>
                    {showOtherMeanings && (
                      <div className="px-3 pb-2.5 pt-1 border-t border-[var(--border)] space-y-1.5 text-[12px] text-[var(--text-secondary)]">
                        {hoverData.wordInfo.meanings.slice(1, 5).map((m, mIdx) => (
                          <div key={mIdx} className="leading-[1.4]">
                            {m.kind && (
                              <span className="text-[10.5px] font-mono text-[var(--muted)] mr-1.5">
                                ({m.kind})
                              </span>
                            )}
                            {m.mean}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Individual Kanji Breakdown */}
                {hoverData.kanjiList.length > 0 && (
                  <div className="space-y-2 pt-1 border-t border-[var(--border)]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-medium text-[var(--text)]">
                        Từng chữ Hán ({hoverData.kanjiList.length})
                      </span>
                      <span className="text-[11px] text-[var(--muted)]">Chiết tự & mẹo nhớ</span>
                    </div>

                    {mnemonicError && (
                      <div className="kt-notice kt-notice--warn text-[12px] py-1.5 px-2.5" role="alert">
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
                            className="p-2.5 rounded-[10px] bg-[var(--bg)] border border-[var(--border)] space-y-2"
                          >
                            <div className="flex items-start gap-2.5">
                              <div className="min-w-10 min-h-10 px-1.5 py-0.5 rounded-[8px] bg-[var(--kanji-soft)] border border-[var(--kanji-underline)] flex flex-col items-center justify-center shrink-0 overflow-hidden">
                                <span
                                  lang="ja"
                                  className="kt-jp text-[18px] font-medium text-[var(--kanji)] leading-tight whitespace-nowrap"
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
                                  <span className="text-[13px] font-medium text-[var(--kanji)]">
                                    {k.hanViet}
                                  </span>
                                  {k.jlpt && <span className="kt-badge kt-badge--grammar font-mono text-[11px]">{k.jlpt}</span>}
                                </div>
                                <div className="text-[12px] text-[var(--text-secondary)] leading-[1.4] mt-0.5 line-clamp-2">
                                  {k.meaning}
                                </div>
                                <div className="text-[11px] text-[var(--muted)] flex flex-wrap gap-2 mt-0.5">
                                  {k.on && (
                                    <span lang="ja" className="kt-jp">
                                      <span className="font-sans font-medium text-[var(--text)]">On:</span> {k.on}
                                    </span>
                                  )}
                                  {k.kun && (
                                    <span lang="ja" className="kt-jp">
                                      <span className="font-sans font-medium text-[var(--text)]">Kun:</span> {k.kun}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {(k.decomposition || freeRadicals) && (
                              <div className="text-[11px] text-[var(--text-secondary)] bg-[var(--surface)] px-2.5 py-1.5 rounded-[8px] border border-[var(--border)] flex items-start gap-1.5">
                                <Puzzle className="w-3.5 h-3.5 text-[var(--muted)] shrink-0 mt-0.5" strokeWidth={1.5} />
                                <span>
                                  <span className="font-medium text-[var(--text)]">Chiết tự:</span>{' '}
                                  {k.decomposition || freeRadicals}
                                </span>
                              </div>
                            )}

                            {k.mnemonic ? (
                              <div className="kt-notice kt-notice--ok text-[11px] py-1.5 px-2.5 flex items-start gap-1.5 leading-[1.45]">
                                <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={1.5} />
                                <span>{k.mnemonic}</span>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleLoadKanjiMnemonic(k)}
                                disabled={mnemonicLoadingChar === k.kanji}
                                className="kt-btn kt-btn--sm w-full"
                              >
                                {mnemonicLoadingChar === k.kanji ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                                    Đang tạo mẹo nhớ…
                                  </>
                                ) : (
                                  <>
                                    <Lightbulb className="w-3.5 h-3.5 text-[var(--kanji)]" strokeWidth={1.5} />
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
                  <div className="text-[12px] text-[var(--muted)] text-center py-2">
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
