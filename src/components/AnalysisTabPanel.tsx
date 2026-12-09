import React, { useState } from 'react';
import {
  GraduationCap,
  SlidersHorizontal,
  Loader2,
  AlertCircle,
  EyeOff,
  GitFork,
  Layers,
  Puzzle,
  Lightbulb,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Bookmark,
  BookmarkCheck,
  Sparkles,
} from 'lucide-react';
import { JapaneseAnalysisResult } from '../types';
import { InteractiveJapaneseText, type SaveStudyDraft } from './InteractiveJapaneseText';
import type { LearnLang, UiLang } from '../i18n/languages';
import { buildStudyItemKey } from '../services/studyExerciseEngine';
import {
  suggestSimilarStructuresWithGemini,
  type SimilarStructureSuggestion,
} from '../services/gemini';

interface AnalysisTabPanelProps {
  geminiModel: string;
  apiKey: string;
  sourceLang?: LearnLang;
  targetLang?: UiLang;
  videoId?: string;
  videoTitle?: string;
  timestampSec?: number;
  savedItemKeys?: Set<string>;
  onSaveStudyItem?: (draft: SaveStudyDraft) => void;
  analyzing: boolean;
  analysisError: string | null;
  analysis: JapaneseAnalysisResult | null;
  onOpenSettings: () => void;
  onRetry?: () => void;
}

const ANALYSIS_COPY_BY_LANG: Record<LearnLang, { header: string; loadingDesc: string }> = {
  ja: {
    header: 'Phân tích ngữ pháp & bộ thủ',
    loadingDesc: 'Đang tổng hợp cấu trúc ngữ pháp, chia thể, chiết tự bộ thủ và mẹo nhớ Kanji.',
  },
  en: {
    header: 'Phân tích ngữ pháp & từ vựng',
    loadingDesc: 'Đang tổng hợp cấu trúc câu, thì động từ, cụm từ (idioms) và sắc thái ngữ cảnh.',
  },
  ko: {
    header: 'Phân tích ngữ pháp & kính ngữ',
    loadingDesc: 'Đang tổng hợp cấu trúc câu, đuôi câu/kính ngữ, chuyển tự và từ vựng trọng tâm.',
  },
  zh: {
    header: 'Phân tích ngữ pháp & Hán tự',
    loadingDesc: 'Đang tổng hợp cấu trúc câu, Pinyin, chiết tự bộ thủ và mẹo nhớ chữ Hán.',
  },
};

export const AnalysisTabPanel: React.FC<AnalysisTabPanelProps> = ({
  geminiModel,
  apiKey,
  sourceLang = 'ja',
  targetLang = 'vi',
  videoId,
  videoTitle,
  timestampSec,
  savedItemKeys,
  onSaveStudyItem,
  analyzing,
  analysisError,
  analysis,
  onOpenSettings,
  onRetry,
}) => {
  const [collapsedKanji, setCollapsedKanji] = useState<Record<string, boolean>>({});
  const [similarMap, setSimilarMap] = useState<Record<number, SimilarStructureSuggestion[]>>({});
  const [similarLoadingIdx, setSimilarLoadingIdx] = useState<number | null>(null);
  const langCopy = ANALYSIS_COPY_BY_LANG[sourceLang] || ANALYSIS_COPY_BY_LANG.ja;

  const handleLoadSimilarGrammar = async (idx: number, pattern: string, meaning: string) => {
    if (!apiKey.trim()) {
      onOpenSettings();
      return;
    }
    setSimilarLoadingIdx(idx);
    try {
      const res = await suggestSimilarStructuresWithGemini(
        apiKey,
        {
          pattern,
          meaning,
          contextSentence: analysis?.text,
          sourceLang,
          targetLang,
        },
        geminiModel
      );
      setSimilarMap((prev) => ({ ...prev, [idx]: res.suggestions }));
    } catch {
      // ignore silently in panel
    } finally {
      setSimilarLoadingIdx(null);
    }
  };

  const toggleKanjiExpand = (kanji: string) => {
    setCollapsedKanji((prev) => ({ ...prev, [kanji]: !prev[kanji] }));
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border)] flex-wrap">
        <div className="flex items-center gap-2">
          <GraduationCap className="w-4 h-4 text-[var(--grammar)]" strokeWidth={1.5} />
          <span className="text-[14px] font-medium text-[var(--text)]">
            {langCopy.header}
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="kt-btn kt-btn--sm font-mono text-[12px]"
          title="Bấm để đổi model Gemini trong Cài đặt"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--muted)]" strokeWidth={1.5} />
          <span>{geminiModel}</span>
        </button>
      </div>

      {analyzing ? (
        <div className="kt-empty py-12">
          <Loader2 className="w-5 h-5 animate-spin text-[var(--muted)]" strokeWidth={1.5} />
          <p className="m-0 text-[14px] font-medium text-[var(--text)]" role="status">
            Đang phân tích câu thoại…
          </p>
          <p className="m-0 text-[12px] text-[var(--muted)] max-w-xs">
            {langCopy.loadingDesc}
          </p>
        </div>
      ) : analysisError ? (
        <div className="kt-notice kt-notice--danger space-y-3" role="alert">
          <div className="font-medium flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>Chưa thể hoàn tất phân tích</span>
          </div>
          <div className="text-[13px]">{analysisError}</div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {onRetry && (
              <button type="button" onClick={onRetry} className="kt-btn kt-btn--sm">
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                Thử lại
              </button>
            )}
            <button
              type="button"
              onClick={onOpenSettings}
              className="kt-btn kt-btn--primary kt-btn--sm"
            >
              Mở cài đặt API Key
            </button>
          </div>
        </div>
      ) : analysis ? (
        <div className="space-y-6">
          {/* Sentence Overview */}
          <section className="p-4 rounded-[12px] bg-[var(--surface)] border border-[var(--border)] space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[12px] text-[var(--grammar)] font-mono">{analysis.reading}</span>
              {analysis.jlptLevel && (
                <span className="kt-badge kt-badge--grammar font-mono">{analysis.jlptLevel}</span>
              )}
            </div>

            <div lang={sourceLang} className="kt-jp text-[18px] font-medium text-[var(--text)]">
              <InteractiveJapaneseText
                text={analysis.text}
                apiKey={apiKey}
                geminiModel={geminiModel}
                sourceLang={sourceLang}
                targetLang={targetLang}
                contextSentence={analysis.text}
                contextTranslation={analysis.translation}
                videoId={videoId}
                videoTitle={videoTitle}
                timestampSec={timestampSec}
                savedItemKeys={savedItemKeys}
                onSaveStudyItem={onSaveStudyItem}
              />
            </div>

            <div className="pt-2.5 border-t border-[var(--border)] text-[14px] text-[var(--text-secondary)]">
              {analysis.translation}
            </div>

            {analysis.ellipsis && analysis.ellipsis.trim() !== '' && (
              <div className="pt-2.5 border-t border-[var(--border)] flex items-start gap-2 text-[12px] text-[var(--muted)]">
                <EyeOff className="w-4 h-4 text-[var(--muted)] shrink-0 mt-0.5" strokeWidth={1.5} />
                <div className="leading-[1.5]">
                  <span className="font-medium text-[var(--text)] mr-1">Thành phần tỉnh lược:</span>
                  {analysis.ellipsis}
                </div>
              </div>
            )}
          </section>

          {/* 1. Conjugations & Morphology */}
          {analysis.conjugations && analysis.conjugations.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-2">
                <GitFork className="w-4 h-4 text-[var(--grammar)]" strokeWidth={1.5} />
                <h3 className="m-0 text-[14px] font-medium text-[var(--text)]">
                  Biến đổi & cách chia từ ({analysis.conjugations.length})
                </h3>
              </div>

              <div className="space-y-2.5">
                {analysis.conjugations.map((conj, i) => (
                  <div
                    key={i}
                    className="p-3.5 rounded-[12px] bg-[var(--surface)] border border-[var(--border)] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span lang="ja" className="kt-jp text-[16px] font-medium text-[var(--text)]">
                        {conj.surface}
                      </span>
                      <span className="kt-badge kt-badge--grammar">{conj.formName}</span>
                    </div>

                    <div className="text-[12px] text-[var(--text)] flex items-center gap-2 flex-wrap">
                      <span className="text-[var(--muted)]">Từ gốc:</span>
                      <span
                        lang="ja"
                        className="kt-jp font-medium px-2 py-0.5 rounded-[6px] bg-[var(--surface-raised)]"
                      >
                        {conj.baseForm}
                      </span>
                    </div>

                    {conj.chain && (
                      <div className="text-[12px] font-mono text-[var(--text)] bg-[var(--bg)] px-2.5 py-1.5 rounded-[8px] border border-[var(--border)] flex items-center gap-2 flex-wrap">
                        <span className="text-[var(--muted)] font-sans font-medium">Chuỗi chia:</span>
                        <span>{conj.chain}</span>
                      </div>
                    )}

                    <div className="text-[12px] text-[var(--text-secondary)] leading-[1.5]">
                      <span className="font-medium text-[var(--text)] mr-1">Lý do chia:</span>
                      {conj.reason}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 2. Grammar Points & Particles */}
          {analysis.grammarPoints?.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-[var(--grammar)]" strokeWidth={1.5} />
                <h3 className="m-0 text-[14px] font-medium text-[var(--text)]">
                  Cấu trúc ngữ pháp & trợ từ ({analysis.grammarPoints.length})
                </h3>
              </div>

              <div className="space-y-2.5">
                {analysis.grammarPoints.map((g, i) => (
                  <div
                    key={i}
                    className="p-3.5 rounded-[12px] bg-[var(--surface)] border border-[var(--border)] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span lang="ja" className="kt-jp text-[15px] font-medium text-[var(--text)]">
                        {g.pattern}
                      </span>
                      {g.jlpt && <span className="kt-badge kt-badge--grammar font-mono">{g.jlpt}</span>}
                    </div>

                    {g.formula && (
                      <div className="text-[12px] font-mono text-[var(--text)] bg-[var(--bg)] px-2.5 py-1.5 rounded-[8px] border border-[var(--border)]">
                        <span className="text-[var(--muted)] font-sans mr-1">Công thức:</span>
                        {g.formula}
                      </div>
                    )}

                    <div className="text-[13px] font-medium text-[var(--text)]">{g.meaning}</div>
                    <div className="text-[12px] text-[var(--text-secondary)] leading-[1.5]">
                      {g.explanation}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {onSaveStudyItem && (() => {
                        const isSaved = Boolean(
                          savedItemKeys?.has(buildStudyItemKey('grammar', sourceLang, g.pattern))
                        );
                        return (
                          <button
                            type="button"
                            onClick={() =>
                              onSaveStudyItem({
                                itemType: 'grammar',
                                sourceLang,
                                targetLang,
                                front: g.pattern,
                                reading: g.formula || undefined,
                                meaning: g.meaning,
                                note: g.explanation,
                                contextSentence: analysis.text,
                                contextTranslation: analysis.translation,
                                videoId,
                                videoTitle,
                                timestampSec,
                              })
                            }
                            className={`kt-btn kt-btn--sm text-[11.5px] ${
                              isSaved ? 'border-emerald-500 text-emerald-400' : ''
                            }`}
                          >
                            {isSaved ? (
                              <BookmarkCheck className="w-3.5 h-3.5" />
                            ) : (
                              <Bookmark className="w-3.5 h-3.5" />
                            )}
                            {isSaved ? 'Đã lưu' : 'Lưu ngữ pháp'}
                          </button>
                        );
                      })()}

                      <button
                        type="button"
                        onClick={() => void handleLoadSimilarGrammar(i, g.pattern, g.meaning)}
                        disabled={similarLoadingIdx === i}
                        className="kt-btn kt-btn--sm text-[11.5px]"
                      >
                        {similarLoadingIdx === i ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        Cấu trúc tương tự
                      </button>
                    </div>

                    {similarMap[i] && similarMap[i].length > 0 && (
                      <div className="pt-2 border-t border-[var(--border)] space-y-1.5">
                        {similarMap[i].map((sg, sIdx) => (
                          <div
                            key={sIdx}
                            className="p-2.5 rounded-[8px] bg-[var(--bg)] border border-[var(--border)] text-[12px] space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-[var(--text)]">{sg.pattern}</span>
                                {sg.register && <span className="kt-badge">{sg.register}</span>}
                              </div>
                              {onSaveStudyItem && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSaveStudyItem({
                                      itemType: 'grammar',
                                      sourceLang,
                                      targetLang,
                                      front: sg.pattern,
                                      reading: sg.formula,
                                      meaning: sg.meaning,
                                      note: sg.difference,
                                      contextSentence: sg.example,
                                      contextTranslation: sg.exampleTranslation,
                                    })
                                  }
                                  className="kt-btn kt-btn--sm text-[11px]"
                                >
                                  Lưu
                                </button>
                              )}
                            </div>
                            <div className="text-[var(--text-secondary)]">{sg.meaning}</div>
                            <div className="text-[var(--muted)]">{sg.difference}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 3. Kanji & Radicals + 1-line Mnemonic */}
          {analysis.kanjiList?.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[var(--kanji)]" strokeWidth={1.5} />
                <h3 className="m-0 text-[14px] font-medium text-[var(--text)]">
                  Chữ Hán, chiết tự & mẹo nhớ ({analysis.kanjiList.length})
                </h3>
              </div>

              <div className="space-y-2.5">
                {analysis.kanjiList.map((k, i) => {
                  const isCollapsed = collapsedKanji[`${k.kanji}-${i}`] === true;
                  const kanjiText = String(k.kanji || '').trim();
                  const kanjiCount = Array.from(kanjiText).length;
                  const glyphClass =
                    kanjiCount <= 1 ? 'text-[26px]' : kanjiCount === 2 ? 'text-[18px]' : 'text-[14px]';

                  return (
                    <div
                      key={i}
                      className="p-3.5 rounded-[12px] bg-[var(--surface)] border border-[var(--border)] space-y-3"
                    >
                      <button
                        type="button"
                        onClick={() => toggleKanjiExpand(`${k.kanji}-${i}`)}
                        aria-expanded={!isCollapsed}
                        className="w-full flex items-start gap-3 text-left bg-transparent border-0 p-0 cursor-pointer"
                        title="Chạm để thu gọn hoặc mở rộng chiết tự và mẹo nhớ"
                      >
                        <div className="min-w-12 min-h-12 max-w-[96px] px-2 py-1 rounded-[10px] bg-[var(--kanji-soft)] border border-[var(--kanji-underline)] flex flex-col items-center justify-center shrink-0 overflow-hidden">
                          <span
                            lang="ja"
                            className={`kt-jp ${glyphClass} font-medium leading-tight whitespace-nowrap text-[var(--kanji)]`}
                          >
                            {kanjiText}
                          </span>
                          {k.strokes && (
                            <span className="text-[10px] text-[var(--muted)] leading-none mt-1 whitespace-nowrap">
                              {k.strokes} nét
                            </span>
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[14px] font-medium text-[var(--kanji)]">
                              {k.hanViet}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {k.jlpt && <span className="kt-badge kt-badge--grammar font-mono">{k.jlpt}</span>}
                              {isCollapsed ? (
                                <ChevronDown className="w-4 h-4 text-[var(--muted)]" strokeWidth={1.5} />
                              ) : (
                                <ChevronUp className="w-4 h-4 text-[var(--muted)]" strokeWidth={1.5} />
                              )}
                            </div>
                          </div>
                          <div className="text-[13px] text-[var(--text-secondary)] mt-0.5">{k.meaning}</div>
                          <div className="text-[12px] text-[var(--muted)] flex flex-wrap gap-3 mt-1">
                            {(Array.isArray(k.onyomi) ? k.onyomi.length > 0 : Boolean(k.onyomi)) && (
                              <span lang="ja" className="kt-jp">
                                <span className="font-sans font-medium text-[var(--text)]">On:</span>{' '}
                                {Array.isArray(k.onyomi) ? k.onyomi.join(', ') : k.onyomi}
                              </span>
                            )}
                            {(Array.isArray(k.kunyomi)
                              ? k.kunyomi.length > 0
                              : Boolean(k.kunyomi)) && (
                              <span lang="ja" className="kt-jp">
                                <span className="font-sans font-medium text-[var(--text)]">Kun:</span>{' '}
                                {Array.isArray(k.kunyomi) ? k.kunyomi.join(', ') : k.kunyomi}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      {!isCollapsed && (
                        <div className="space-y-2.5 pt-3 border-t border-[var(--border)]">
                          {k.decomposition && (
                            <div className="text-[12px] text-[var(--text-secondary)] flex items-start gap-2 leading-[1.5]">
                              <Puzzle className="w-4 h-4 text-[var(--muted)] shrink-0 mt-0.5" strokeWidth={1.5} />
                              <div>
                                <span className="font-medium text-[var(--text)] mr-1.5">Chiết tự:</span>
                                <span>{k.decomposition}</span>
                              </div>
                            </div>
                          )}

                          {k.mnemonic && (
                            <div className="kt-notice kt-notice--ok text-[12px] flex items-start gap-2 leading-[1.5] py-2">
                              <Lightbulb className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
                              <div>
                                <span className="font-medium mr-1">Mẹo nhớ:</span>
                                <span>{k.mnemonic}</span>
                              </div>
                            </div>
                          )}

                          {k.radicals?.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {k.radicals.map((r, ri) => (
                                <div
                                  key={ri}
                                  className="px-2.5 py-1 rounded-[8px] bg-[var(--bg)] border border-[var(--border)] flex items-center gap-1.5 text-[12px]"
                                >
                                  <span lang="ja" className="kt-jp text-[14px] font-medium text-[var(--kanji)]">
                                    {r.radical}
                                  </span>
                                  <span className="text-[var(--text)] font-medium">{r.name}</span>
                                  <span className="text-[var(--muted)]">({r.meaning})</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 4. Vocabulary Breakdown */}
          {analysis.tokens?.length > 0 && (
            <section className="space-y-2.5 pt-3 border-t border-[var(--border)]">
              <div className="text-[13px] font-medium text-[var(--text-secondary)]">
                Tách từ vựng ({analysis.tokens.length}) · Chạm chữ Hán để tra chiết tự
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {analysis.tokens.map((tok, i) => (
                  <div
                    key={i}
                    className="p-2.5 rounded-[10px] bg-[var(--surface)] border border-[var(--border)] text-left space-y-1"
                  >
                    <div className="text-[11px] text-[var(--muted)] font-mono">{tok.reading}</div>
                    <div lang="ja" className="kt-jp text-[14px] font-medium text-[var(--text)]">
                      <InteractiveJapaneseText
                        text={tok.surface}
                        apiKey={apiKey}
                        geminiModel={geminiModel}
                      />
                    </div>
                    <div className="text-[11px] text-[var(--muted)]">{tok.pos}</div>
                    <div className="text-[12px] text-[var(--text-secondary)] leading-[1.4]">{tok.meaning}</div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        <div className="kt-empty py-12">
          <GraduationCap className="w-6 h-6 text-[var(--muted)]" strokeWidth={1.5} />
          <p className="m-0 text-[13px] text-[var(--muted)] max-w-xs">
            Chọn một câu thoại hoặc bấm <span className="font-medium text-[var(--text)]">Giải thích câu này</span> để phân tích ngữ pháp,
            chiết tự bộ thủ và mẹo nhớ Kanji.
          </p>
        </div>
      )}
    </div>
  );
};
