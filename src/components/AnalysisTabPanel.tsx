import React, { useState } from 'react';
import {
  GraduationCap,
  Sparkles,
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
} from 'lucide-react';
import { JapaneseAnalysisResult } from '../types';
import { InteractiveJapaneseText } from './InteractiveJapaneseText';

interface AnalysisTabPanelProps {
  geminiModel: string;
  apiKey: string;
  analyzing: boolean;
  analysisError: string | null;
  analysis: JapaneseAnalysisResult | null;
  onOpenSettings: () => void;
  onRetry?: () => void;
}

export const AnalysisTabPanel: React.FC<AnalysisTabPanelProps> = ({
  geminiModel,
  apiKey,
  analyzing,
  analysisError,
  analysis,
  onOpenSettings,
  onRetry,
}) => {
  const [collapsedKanji, setCollapsedKanji] = useState<Record<string, boolean>>({});

  const toggleKanjiExpand = (kanji: string) => {
    setCollapsedKanji((prev) => ({ ...prev, [kanji]: !prev[kanji] }));
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border)] flex-wrap">
        <div className="flex items-center gap-2">
          <GraduationCap className="w-4 h-4 text-[var(--text)]" strokeWidth={1.5} />
          <span className="osd text-[var(--text)]">Phân tích ngữ pháp & bộ thủ</span>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="btn min-h-[36px] py-1 px-2.5 text-sm"
          title="Bấm để đổi model Gemini trong Cài đặt"
        >
          <Sparkles className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>{geminiModel}</span>
        </button>
      </div>

      {analyzing ? (
        <div className="empty py-12">
          <Loader2 className="w-6 h-6 animate-spin text-[var(--text)]" strokeWidth={1.5} />
          <p className="osd" role="status">
            Đang phân tích…
          </p>
          <p className="text-xs text-[var(--muted)]">
            Gemini đang phân tích ngữ pháp, chia thể, chiết tự bộ thủ và mẹo nhớ Kanji.
          </p>
        </div>
      ) : analysisError ? (
        <div className="notice notice--danger space-y-3" role="alert">
          <div className="font-medium flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>Chưa thể hoàn tất phân tích</span>
          </div>
          <div className="text-sm">{analysisError}</div>
          <div className="row pt-1">
            {onRetry && (
              <button type="button" onClick={onRetry} className="btn">
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                Thử phân tích lại
              </button>
            )}
            <button type="button" onClick={onOpenSettings} className="btn btn--primary">
              Mở Cài đặt API Key
            </button>
          </div>
        </div>
      ) : analysis ? (
        <div className="space-y-6">
          {/* Sentence Overview */}
          <section className="p-4 bg-[var(--surface)] border border-[var(--border-strong)] space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs text-[var(--muted)] font-mono">{analysis.reading}</span>
              {analysis.jlptLevel && <span className="tag">{analysis.jlptLevel}</span>}
            </div>

            <div className="text-lg font-medium text-[var(--text)] leading-snug">
              <InteractiveJapaneseText
                text={analysis.text}
                apiKey={apiKey}
                geminiModel={geminiModel}
              />
            </div>

            <div className="pt-2.5 border-t border-[var(--border)] text-sm font-medium text-[var(--text)]">
              {analysis.translation}
            </div>

            {analysis.ellipsis && analysis.ellipsis.trim() !== '' && (
              <div className="pt-2.5 border-t border-[var(--border)] flex items-start gap-2 text-xs text-[var(--muted)]">
                <EyeOff className="w-4 h-4 text-[var(--text)] shrink-0 mt-0.5" strokeWidth={1.5} />
                <div className="leading-relaxed">
                  <strong className="text-[var(--text)] mr-1">Thành phần tỉnh lược:</strong>
                  {analysis.ellipsis}
                </div>
              </div>
            )}
          </section>

          {/* 1. Conjugations & Morphology */}
          {analysis.conjugations && analysis.conjugations.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <GitFork className="w-4 h-4 text-[var(--text)]" strokeWidth={1.5} />
                <span className="osd text-[var(--text)]">
                  Biến đổi & cách chia từ ({analysis.conjugations.length})
                </span>
              </div>

              <div className="border-t border-[var(--border-strong)] divide-y divide-[var(--border)]">
                {analysis.conjugations.map((conj, i) => (
                  <div key={i} className="py-3.5 space-y-2 bg-[var(--bg)]">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-base font-medium text-[var(--text)]">
                        {conj.surface}
                      </span>
                      <span className="tag">{conj.formName}</span>
                    </div>

                    <div className="text-xs text-[var(--text)] flex items-center gap-2 flex-wrap">
                      <span className="text-[var(--muted)]">Từ gốc:</span>
                      <span className="font-medium px-2 py-0.5 bg-[var(--surface)] border border-[var(--border)]">
                        {conj.baseForm}
                      </span>
                    </div>

                    {conj.chain && (
                      <div className="text-xs font-mono text-[var(--text)] bg-[var(--surface)] px-2.5 py-1.5 border border-[var(--border)] flex items-center gap-2 flex-wrap">
                        <span className="osd text-sm">Chuỗi chia:</span>
                        <span>{conj.chain}</span>
                      </div>
                    )}

                    <div className="text-xs text-[var(--muted)] leading-relaxed">
                      <strong className="text-[var(--text)] mr-1">Lý do chia:</strong>
                      {conj.reason}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 2. Grammar Points & Particles */}
          {analysis.grammarPoints?.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-[var(--text)]" strokeWidth={1.5} />
                <span className="osd text-[var(--text)]">
                  Cấu trúc ngữ pháp & trợ từ ({analysis.grammarPoints.length})
                </span>
              </div>

              <div className="border-t border-[var(--border-strong)] divide-y divide-[var(--border)]">
                {analysis.grammarPoints.map((g, i) => (
                  <div key={i} className="py-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-sm font-medium text-[var(--text)]">{g.pattern}</span>
                      {g.jlpt && <span className="tag">{g.jlpt}</span>}
                    </div>

                    {g.formula && (
                      <div className="text-xs font-mono text-[var(--text)] bg-[var(--surface)] px-2.5 py-1.5 border border-[var(--border)]">
                        <span className="text-[var(--muted)] font-sans mr-1">Công thức:</span>
                        {g.formula}
                      </div>
                    )}

                    <div className="text-xs font-medium text-[var(--text)]">{g.meaning}</div>
                    <div className="text-xs text-[var(--muted)] leading-relaxed">
                      {g.explanation}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 3. Kanji & Radicals + 1-line Mnemonic */}
          {analysis.kanjiList?.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[var(--text)]" strokeWidth={1.5} />
                <span className="osd text-[var(--text)]">
                  Chữ Hán, chiết tự & mẹo nhớ ({analysis.kanjiList.length})
                </span>
              </div>

              <div className="space-y-3">
                {analysis.kanjiList.map((k, i) => {
                  const isCollapsed = collapsedKanji[`${k.kanji}-${i}`] === true;
                  const kanjiText = String(k.kanji || '').trim();
                  const kanjiCount = Array.from(kanjiText).length;
                  const glyphClass =
                    kanjiCount <= 1 ? 'text-[26px]' : kanjiCount === 2 ? 'text-lg' : 'text-sm';

                  return (
                    <div
                      key={i}
                      className="p-3.5 bg-[var(--surface)] border border-[var(--border)] space-y-3"
                    >
                      <button
                        type="button"
                        onClick={() => toggleKanjiExpand(`${k.kanji}-${i}`)}
                        aria-expanded={!isCollapsed}
                        className="w-full flex items-start gap-3 text-left bg-transparent border-0 p-0 cursor-pointer"
                        title="Chạm để thu gọn hoặc mở rộng chiết tự và mẹo nhớ"
                      >
                        <div className="min-w-12 min-h-12 max-w-[96px] px-2 py-1 bg-[var(--bg)] border border-[var(--border-strong)] flex flex-col items-center justify-center shrink-0 overflow-hidden">
                          <span
                            className={`${glyphClass} leading-tight whitespace-nowrap text-[var(--text)]`}
                            style={{ fontFamily: 'var(--font-serif)', fontWeight: 300 }}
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
                            <span className="text-sm font-medium text-[var(--text)] tracking-wide uppercase">
                              {k.hanViet}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              {k.jlpt && <span className="tag">{k.jlpt}</span>}
                              {isCollapsed ? (
                                <ChevronDown className="w-4 h-4 text-[var(--muted)]" strokeWidth={1.5} />
                              ) : (
                                <ChevronUp className="w-4 h-4 text-[var(--muted)]" strokeWidth={1.5} />
                              )}
                            </div>
                          </div>
                          <div className="text-xs text-[var(--text)] mt-0.5">{k.meaning}</div>
                          <div className="text-xs text-[var(--muted)] flex flex-wrap gap-3 mt-1">
                            {(Array.isArray(k.onyomi) ? k.onyomi.length > 0 : Boolean(k.onyomi)) && (
                              <span>
                                <strong className="text-[var(--text)]">On:</strong>{' '}
                                {Array.isArray(k.onyomi) ? k.onyomi.join(', ') : k.onyomi}
                              </span>
                            )}
                            {(Array.isArray(k.kunyomi)
                              ? k.kunyomi.length > 0
                              : Boolean(k.kunyomi)) && (
                              <span>
                                <strong className="text-[var(--text)]">Kun:</strong>{' '}
                                {Array.isArray(k.kunyomi) ? k.kunyomi.join(', ') : k.kunyomi}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      {!isCollapsed && (
                        <div className="space-y-2.5 pt-3 border-t border-[var(--border)]">
                          {k.decomposition && (
                            <div className="text-xs text-[var(--text)] flex items-start gap-2 leading-relaxed">
                              <Puzzle
                                className="w-4 h-4 text-[var(--muted)] shrink-0 mt-0.5"
                                strokeWidth={1.5}
                              />
                              <div>
                                <span className="osd text-sm mr-1.5">Chiết tự:</span>
                                <span>{k.decomposition}</span>
                              </div>
                            </div>
                          )}

                          {k.mnemonic && (
                            <div className="notice notice--ok text-xs flex items-start gap-2 leading-relaxed">
                              <Lightbulb
                                className="w-4 h-4 shrink-0 mt-0.5"
                                strokeWidth={1.5}
                              />
                              <div>
                                <strong className="mr-1">Mẹo nhớ:</strong>
                                <span>{k.mnemonic}</span>
                              </div>
                            </div>
                          )}

                          {k.radicals?.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {k.radicals.map((r, ri) => (
                                <div
                                  key={ri}
                                  className="px-2 py-1 bg-[var(--bg)] border border-[var(--border)] flex items-center gap-1.5 text-xs"
                                >
                                  <span
                                    className="text-sm text-[var(--text)]"
                                    style={{ fontFamily: 'var(--font-serif)' }}
                                  >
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
            <section className="space-y-3 pt-2 border-t border-[var(--border)]">
              <div className="osd text-[var(--muted)]">
                Tách từ vựng ({analysis.tokens.length}) · Chạm chữ Hán để tra chiết tự
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {analysis.tokens.map((tok, i) => (
                  <div
                    key={i}
                    className="p-2.5 bg-[var(--surface)] border border-[var(--border)] text-left space-y-1"
                  >
                    <div className="text-[11px] text-[var(--muted)] font-mono">{tok.reading}</div>
                    <div className="text-sm font-medium text-[var(--text)]">
                      <InteractiveJapaneseText
                        text={tok.surface}
                        apiKey={apiKey}
                        geminiModel={geminiModel}
                      />
                    </div>
                    <div className="osd text-xs text-[var(--muted)]">{tok.pos}</div>
                    <div className="text-xs text-[var(--text)] leading-snug">{tok.meaning}</div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        <div className="empty py-12">
          <GraduationCap className="w-7 h-7 text-[var(--muted)]" strokeWidth={1.5} />
          <p className="text-sm">
            Chọn một câu thoại hoặc bấm <strong>AI Giải thích</strong> để phân tích ngữ pháp,
            chiết tự bộ thủ và mẹo nhớ Kanji.
          </p>
        </div>
      )}
    </div>
  );
};
