import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ExternalLink,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type { LearnLang, UiLang } from '../i18n/languages';
import type { ReviewRating, StudyItem } from '../types';
import { isItemDue, previewNextIntervals } from '../services/srsEngine';
import {
  buildInstantClozeQuestion,
  buildParticleDrillQuestion,
  buildQuizQuestion,
  buildScrambleQuestion,
  evaluateTranslationMatch,
} from '../services/studyExerciseEngine';
import {
  evaluateTranslationWithGemini,
  generateClozePassageWithGemini,
  type AiClozePassageResult,
  type AiTranslationEvalResult,
} from '../services/gemini';
import { isSpeechRecognitionSupported, startSpeechCapture } from '../services/speechInput';

export function playStudyAudio(text: string, lang: LearnLang, audioUrl?: string, rate = 1) {
  if (audioUrl && rate === 1) {
    try {
      const a = new Audio(audioUrl);
      void a.play().catch(() => speakStudyTts(text, lang, rate));
      return;
    } catch {}
  }
  speakStudyTts(text, lang, rate);
}

function speakStudyTts(text: string, lang: LearnLang, rate = 1) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'en' ? 'en-US' : lang === 'ko' ? 'ko-KR' : lang === 'zh' ? 'zh-CN' : 'ja-JP';
    u.rate = rate;
    window.speechSynthesis.speak(u);
  } catch {}
}

interface PracticeSharedProps {
  items: StudyItem[];
  allItems: StudyItem[];
  apiKey: string;
  geminiModel: string;
  targetLang: UiLang;
  onReview: (item: StudyItem, rating: ReviewRating) => void;
  onOpenVideoAt: (videoId: string, timestampSec?: number) => void;
  onOpenSettings: () => void;
}

// === 1. FLASHCARD FSRS ===
export const FlashcardPractice: React.FC<PracticeSharedProps> = ({
  items,
  onReview,
  onOpenVideoAt,
}) => {
  const [practiceAll, setPracticeAll] = useState(false);
  const queue = useMemo(() => {
    const due = items.filter((it) => isItemDue(it));
    return practiceAll || due.length === 0 ? items : due;
  }, [items, practiceAll]);

  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const current = queue[idx % Math.max(1, queue.length)];

  useEffect(() => {
    setFlipped(false);
  }, [current?.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || !current) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (flipped && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        onReview(current, Number(e.key) as ReviewRating);
        setFlipped(false);
        setIdx((i) => i + 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, flipped, onReview]);

  if (!current) {
    return (
      <div className="kt-empty py-12">
        <p className="m-0 text-[14px] text-[var(--muted)]">Chưa có thẻ nào trong bộ lọc này.</p>
      </div>
    );
  }

  const intervals = previewNextIntervals(current.fsrs);
  const dueCount = items.filter((it) => isItemDue(it)).length;

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--muted)]">
        <span>
          Thẻ {(idx % queue.length) + 1} / {queue.length} · Đến hạn: {dueCount}
        </span>
        <button
          type="button"
          onClick={() => {
            setPracticeAll((v) => !v);
            setIdx(0);
          }}
          className="kt-btn kt-btn--sm"
        >
          {practiceAll ? 'Chỉ ôn thẻ đến hạn' : 'Ôn tất cả thẻ'}
        </button>
      </div>

      <div
        onClick={() => setFlipped((v) => !v)}
        className="p-6 sm:p-8 rounded-[16px] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-strong)] min-h-[260px] flex flex-col justify-between cursor-pointer transition-colors"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="kt-badge font-mono uppercase">{current.sourceLang}</span>
            <span className="kt-badge">{current.itemType}</span>
            {current.pos && <span className="kt-badge font-mono">{current.pos}</span>}
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              playStudyAudio(current.front, current.sourceLang, current.audioUrl);
            }}
            className="kt-icon-btn w-8 h-8"
            title="Nghe phát âm"
          >
            <Volume2 className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>

        <div className="py-6 text-center space-y-2">
          <div lang={current.sourceLang} className="kt-jp text-[26px] sm:text-[32px] font-semibold text-[var(--text)]">
            {current.front}
          </div>
          {current.reading && (
            <div className="text-[14px] font-mono text-[var(--grammar)]">{current.reading}</div>
          )}
          {!flipped ? (
            <div className="text-[12px] text-[var(--muted)] pt-3">
              Bấm thẻ hoặc nhấn Space để xem nghĩa
            </div>
          ) : (
            <div className="pt-4 mt-4 border-t border-[var(--border)] space-y-2 text-left">
              <div className="text-[16px] font-medium text-[var(--text)]">{current.meaning}</div>
              {current.contextSentence && (
                <div className="p-3 rounded-[10px] bg-[var(--bg)] border border-[var(--border)] space-y-1 text-[13px]">
                  <div className="text-[var(--text)]">{current.contextSentence}</div>
                  {current.contextTranslation && (
                    <div className="text-[var(--muted)]">{current.contextTranslation}</div>
                  )}
                </div>
              )}
              {current.note && (
                <div className="text-[12.5px] text-[var(--text-secondary)]">{current.note}</div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between text-[11.5px] text-[var(--muted)]">
          <span>Số lần ôn: {current.fsrs.reps}</span>
          {current.videoId && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenVideoAt(current.videoId!, current.timestampSec);
              }}
              className="inline-flex items-center gap-1 text-[var(--text)] hover:underline"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Mở lại đoạn video gốc
            </button>
          )}
        </div>
      </div>

      {flipped && (
        <div className="grid grid-cols-4 gap-2">
          {([
            { r: 1 as ReviewRating, label: 'Quên (1)', cls: 'kt-btn--danger' },
            { r: 2 as ReviewRating, label: 'Khó (2)', cls: '' },
            { r: 3 as ReviewRating, label: 'Tốt (3)', cls: 'kt-btn--primary' },
            { r: 4 as ReviewRating, label: 'Dễ (4)', cls: '' },
          ]).map((btn) => (
            <button
              key={btn.r}
              type="button"
              onClick={() => {
                onReview(current, btn.r);
                setFlipped(false);
                setIdx((i) => i + 1);
              }}
              className={`kt-btn flex-col py-2.5 h-auto ${btn.cls}`}
            >
              <span className="text-[13px] font-medium">{btn.label}</span>
              <span className="text-[11px] opacity-75 font-mono">{intervals[btn.r]}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// === 2. CLOZE & PARTICLE DRILL ===
export const ClozePractice: React.FC<PracticeSharedProps> = ({
  items,
  allItems,
  apiKey,
  geminiModel,
  targetLang,
  onReview,
  onOpenSettings,
}) => {
  const [subMode, setSubMode] = useState<'instant' | 'particle' | 'ai_passage'>('instant');
  const [idx, setIdx] = useState(0);
  const [userInput, setUserInput] = useState('');
  const [checked, setChecked] = useState<boolean | null>(null);

  const [passageLoading, setPassageLoading] = useState(false);
  const [passageError, setPassageError] = useState<string | null>(null);
  const [passageData, setPassageData] = useState<AiClozePassageResult | null>(null);
  const [blankAnswers, setBlankAnswers] = useState<Record<number, string>>({});
  const [passageChecked, setPassageChecked] = useState(false);

  const particleItems = useMemo(
    () => items.filter((it) => Boolean(buildParticleDrillQuestion(it))),
    [items]
  );

  const activePool = subMode === 'particle' ? particleItems : items;
  const current = activePool[idx % Math.max(1, activePool.length)];

  const instantQ = useMemo(
    () => (current && subMode === 'instant' ? buildInstantClozeQuestion(current, allItems) : null),
    [current, subMode, allItems]
  );
  const particleQ = useMemo(
    () => (current && subMode === 'particle' ? buildParticleDrillQuestion(current) : null),
    [current, subMode]
  );

  const resetQuestion = () => {
    setUserInput('');
    setChecked(null);
  };

  const handleCheckSingle = (val: string) => {
    const q = subMode === 'particle' ? particleQ : instantQ;
    if (!q || !current) return;
    setUserInput(val);
    const ok =
      val.trim().toLowerCase() === q.answer.trim().toLowerCase();
    setChecked(ok);
    onReview(current, ok ? 3 : 1);
  };

  const handleGeneratePassage = async () => {
    if (!apiKey.trim()) {
      onOpenSettings();
      return;
    }
    setPassageLoading(true);
    setPassageError(null);
    setPassageChecked(false);
    setBlankAnswers({});
    try {
      const lang = items[0]?.sourceLang || 'ja';
      const sameLang = items.filter((it) => it.sourceLang === lang);
      const res = await generateClozePassageWithGemini(apiKey, sameLang, lang, targetLang, geminiModel);
      setPassageData(res);
    } catch (e: any) {
      setPassageError(e?.message || 'Không thể tạo đoạn văn AI.');
    } finally {
      setPassageLoading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="flex flex-wrap gap-2">
        {([
          { id: 'instant', label: 'Đục lỗ câu gốc (0 token)' },
          { id: 'particle', label: `Điền trợ từ / giới từ (${particleItems.length})` },
          { id: 'ai_passage', label: 'AI Tạo đoạn văn ngắn' },
        ] as const).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => {
              setSubMode(m.id);
              setIdx(0);
              resetQuestion();
            }}
            className={`px-3 py-1.5 rounded-[8px] border text-[12.5px] font-medium transition-colors cursor-pointer ${
              subMode === m.id
                ? 'bg-[var(--surface-2)] border-[var(--border-strong)] text-[var(--text)]'
                : 'bg-transparent border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {subMode === 'ai_passage' ? (
        <div className="p-5 rounded-[14px] bg-[var(--surface)] border border-[var(--border)] space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <div className="text-[14px] font-medium text-[var(--text)]">
                Đoạn văn điền từ thông minh (AI)
              </div>
              <div className="text-[12px] text-[var(--muted)]">
                Ghép 3–6 từ vựng/ngữ pháp bạn đã lưu thành đoạn hội thoại thực tế.
              </div>
            </div>
            <button
              type="button"
              onClick={handleGeneratePassage}
              disabled={passageLoading || items.length === 0}
              className="kt-btn kt-btn--primary kt-btn--sm"
            >
              {passageLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {passageData ? 'Tạo đoạn mới' : 'Tạo đoạn văn'}
            </button>
          </div>

          {passageError && <div className="kt-notice kt-notice--danger text-[13px]">{passageError}</div>}

          {passageData && (
            <div className="space-y-4 pt-2 border-t border-[var(--border)]">
              <div className="text-[15px] font-semibold text-[var(--text)]">{passageData.title}</div>
              <div className="p-4 rounded-[12px] bg-[var(--bg)] border border-[var(--border)] text-[15px] leading-[1.85] text-[var(--text)]">
                {passageData.passageWithBlanks.split(/(\{\{\d+\}\})/g).map((part, i) => {
                  const m = part.match(/^\{\{(\d+)\}\}$/);
                  if (!m) return <span key={i}>{part}</span>;
                  const bIdx = Number(m[1]);
                  const blank = passageData.blanks.find((b) => b.index === bIdx);
                  const val = blankAnswers[bIdx] || '';
                  const isOk =
                    passageChecked &&
                    blank &&
                    val.trim().toLowerCase() === blank.answer.trim().toLowerCase();
                  return (
                    <input
                      key={i}
                      type="text"
                      value={val}
                      placeholder={`(${bIdx})`}
                      onChange={(e) => setBlankAnswers((p) => ({ ...p, [bIdx]: e.target.value }))}
                      className={`inline-block w-28 mx-1 px-2 py-0.5 rounded-[6px] border text-center text-[14px] bg-[var(--surface)] focus:outline-none ${
                        passageChecked
                          ? isOk
                            ? 'border-emerald-500 text-emerald-400'
                            : 'border-[var(--danger)] text-[var(--danger)]'
                          : 'border-[var(--border-strong)] text-[var(--text)]'
                      }`}
                    />
                  );
                })}
              </div>

              {passageData.blanks.length > 0 && (
                <div className="flex flex-wrap gap-1.5 items-center text-[12px]">
                  <span className="text-[var(--muted)]">Gợi ý từ:</span>
                  {passageData.blanks.map((b) => (
                    <span key={b.index} className="kt-badge font-mono">
                      {b.answer} ({b.hint})
                    </span>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPassageChecked(true)}
                  className="kt-btn kt-btn--primary kt-btn--sm"
                >
                  <Check className="w-3.5 h-3.5" /> Kiểm tra đáp án
                </button>
              </div>

              {passageChecked && (
                <div className="space-y-2 pt-2 border-t border-[var(--border)] text-[13px]">
                  <div className="p-3 rounded-[10px] bg-[var(--bg)] border border-[var(--border)] text-[var(--text-secondary)]">
                    <span className="font-medium text-[var(--text)]">Dịch nghĩa: </span>
                    {passageData.translation}
                  </div>
                  {passageData.blanks.map((b) => (
                    <div key={b.index} className="text-[12.5px] text-[var(--text-secondary)]">
                      <span className="font-mono font-medium text-[var(--text)]">({b.index}) {b.answer}: </span>
                      {b.explanation}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : !(subMode === 'particle' ? particleQ : instantQ) ? (
        <div className="kt-empty py-10">
          <p className="m-0 text-[13px] text-[var(--muted)]">
            {subMode === 'particle'
              ? 'Chưa có câu nào chứa trợ từ/giới từ phù hợp trong bộ lọc hiện tại.'
              : 'Chưa có thẻ nào để luyện tập.'}
          </p>
        </div>
      ) : (
        (() => {
          const q = (subMode === 'particle' ? particleQ : instantQ)!;
          return (
            <div className="p-5 rounded-[14px] bg-[var(--surface)] border border-[var(--border)] space-y-4">
              <div className="flex items-center justify-between text-[12px] text-[var(--muted)]">
                <span>
                  Câu {(idx % activePool.length) + 1} / {activePool.length}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    playStudyAudio(current.contextSentence || current.front, current.sourceLang, current.audioUrl)
                  }
                  className="kt-icon-btn w-8 h-8"
                  title="Nghe câu"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 rounded-[12px] bg-[var(--bg)] border border-[var(--border)] space-y-2">
                <div className="text-[18px] leading-relaxed text-[var(--text)]">
                  {q.promptBefore}
                  <span className="inline-block min-w-[64px] px-2 mx-1 rounded-[6px] border border-dashed border-[var(--accent)] text-center font-mono text-[var(--accent)]">
                    {checked !== null ? q.answer : userInput || '____'}
                  </span>
                  {q.promptAfter}
                </div>
                {q.translation && (
                  <div className="text-[13px] text-[var(--muted)]">{q.translation}</div>
                )}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={userInput}
                  onChange={(e) => setUserInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && userInput.trim()) handleCheckSingle(userInput);
                  }}
                  placeholder="Gõ từ còn thiếu hoặc chọn bên dưới..."
                  className="kt-input flex-1"
                />
                <button
                  type="button"
                  onClick={() => handleCheckSingle(userInput)}
                  className="kt-btn kt-btn--primary"
                >
                  Kiểm tra
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {q.choices.map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => handleCheckSingle(ch)}
                    className={`kt-btn text-[13px] ${
                      checked !== null && ch.toLowerCase() === q.answer.toLowerCase()
                        ? 'border-emerald-500 text-emerald-400'
                        : ''
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>

              {checked !== null && (
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
                  <span
                    className={`text-[13px] font-medium ${
                      checked ? 'text-emerald-400' : 'text-[var(--danger)]'
                    }`}
                  >
                    {checked ? 'Chính xác!' : `Chưa đúng — Đáp án: ${q.answer}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIdx((i) => i + 1);
                      resetQuestion();
                    }}
                    className="kt-btn kt-btn--primary kt-btn--sm"
                  >
                    Câu tiếp theo
                  </button>
                </div>
              )}
            </div>
          );
        })()
      )}
    </div>
  );
};

// === 3. TRANSLATE & SPEAK (ACTIVE OUTPUT) ===
export const TranslateSpeakPractice: React.FC<PracticeSharedProps> = ({
  items,
  apiKey,
  geminiModel,
  targetLang,
  onReview,
  onOpenSettings,
}) => {
  const [direction, setDirection] = useState<'to_learn' | 'to_native'>('to_learn');
  const [idx, setIdx] = useState(0);
  const [answer, setAnswer] = useState('');
  const [quickResult, setQuickResult] = useState<{ score: number; exact: boolean } | null>(null);
  const [aiEval, setAiEval] = useState<AiTranslationEvalResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const stopMicRef = useRef<(() => void) | null>(null);

  const current = items[idx % Math.max(1, items.length)];
  const speechOk = isSpeechRecognitionSupported();

  useEffect(() => {
    return () => stopMicRef.current?.();
  }, []);

  if (!current) {
    return (
      <div className="kt-empty py-12">
        <p className="m-0 text-[14px] text-[var(--muted)]">Chưa có thẻ nào để luyện dịch/nói.</p>
      </div>
    );
  }

  const promptSentence = direction === 'to_learn' ? current.meaning : current.front;
  const referenceAnswer = direction === 'to_learn' ? current.front : current.meaning;

  const reset = () => {
    stopMicRef.current?.();
    setRecording(false);
    setAnswer('');
    setQuickResult(null);
    setAiEval(null);
    setAiError(null);
  };

  const toggleMic = () => {
    if (recording) {
      stopMicRef.current?.();
      setRecording(false);
      return;
    }
    setRecording(true);
    setAiError(null);
    stopMicRef.current = startSpeechCapture(current.sourceLang, {
      onInterim: (txt) => setAnswer(txt),
      onFinal: (txt) => setAnswer(txt),
      onError: (msg) => setAiError(msg),
      onEnd: () => setRecording(false),
    });
  };

  const handleQuickCheck = () => {
    const res = evaluateTranslationMatch(answer, referenceAnswer, current.sourceLang);
    setQuickResult(res);
    onReview(current, res.score >= 70 ? 3 : 1);
  };

  const handleAiEvaluate = async () => {
    if (!apiKey.trim()) {
      onOpenSettings();
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await evaluateTranslationWithGemini(
        apiKey,
        {
          promptSentence,
          userAnswer: answer,
          referenceAnswer,
          direction,
          sourceLang: current.sourceLang,
          targetLang,
        },
        geminiModel
      );
      setAiEval(res);
      onReview(current, res.score >= 75 ? 3 : res.score >= 50 ? 2 : 1);
    } catch (e: any) {
      setAiError(e?.message || 'Không thể chấm bài bằng AI.');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="flex flex-wrap gap-2">
        {([
          { id: 'to_learn', label: 'Dịch ngược: Viết / Nói bằng ngôn ngữ đang học' },
          { id: 'to_native', label: 'Dịch xuôi: Dịch sang ngôn ngữ của bạn' },
        ] as const).map((d) => (
          <button
            key={d.id}
            type="button"
            onClick={() => {
              setDirection(d.id);
              reset();
            }}
            className={`px-3 py-1.5 rounded-[8px] border text-[12.5px] font-medium transition-colors cursor-pointer ${
              direction === d.id
                ? 'bg-[var(--surface-2)] border-[var(--border-strong)] text-[var(--text)]'
                : 'bg-transparent border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {d.label}
          </button>
        ))}
      </div>

      <div className="p-5 rounded-[14px] bg-[var(--surface)] border border-[var(--border)] space-y-4">
        <div className="flex items-center justify-between text-[12px] text-[var(--muted)]">
          <span>
            Câu {(idx % items.length) + 1} / {items.length} · {current.sourceLang.toUpperCase()}
          </span>
          {direction === 'to_native' && (
            <button
              type="button"
              onClick={() => playStudyAudio(current.front, current.sourceLang, current.audioUrl)}
              className="kt-icon-btn w-8 h-8"
              title="Nghe câu gốc"
            >
              <Volume2 className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-4 rounded-[12px] bg-[var(--bg)] border border-[var(--border)] space-y-1">
          <div className="text-[11px] uppercase tracking-wider text-[var(--muted)]">
            {direction === 'to_learn' ? 'Hãy viết lại hoặc nói câu sau:' : 'Hãy dịch câu sau:'}
          </div>
          <div className="text-[18px] font-medium text-[var(--text)]">{promptSentence}</div>
        </div>

        <div className="space-y-2">
          <textarea
            rows={3}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder={
              direction === 'to_learn'
                ? `Nhập hoặc bấm Micro nói bằng ${current.sourceLang.toUpperCase()}...`
                : 'Nhập bản dịch của bạn...'
            }
            className="kt-input w-full"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {direction === 'to_learn' && speechOk && (
                <button
                  type="button"
                  onClick={toggleMic}
                  className={`kt-btn kt-btn--sm ${recording ? 'kt-btn--danger' : ''}`}
                >
                  {recording ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  {recording ? 'Dừng nói' : 'Nói bằng Mic'}
                </button>
              )}
              <button
                type="button"
                onClick={handleQuickCheck}
                disabled={!answer.trim()}
                className="kt-btn kt-btn--sm"
              >
                So khớp nhanh
              </button>
              <button
                type="button"
                onClick={handleAiEvaluate}
                disabled={!answer.trim() || aiLoading}
                className="kt-btn kt-btn--primary kt-btn--sm"
              >
                {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                AI chấm & gợi ý tự nhiên
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setIdx((i) => i + 1);
                reset();
              }}
              className="kt-btn kt-btn--sm"
            >
              Câu tiếp
            </button>
          </div>
        </div>

        {aiError && <div className="kt-notice kt-notice--danger text-[12.5px]">{aiError}</div>}

        {quickResult && (
          <div className="p-3 rounded-[10px] bg-[var(--bg)] border border-[var(--border)] space-y-1 text-[13px]">
            <div className="flex items-center justify-between">
              <span className="font-medium text-[var(--text)]">
                Độ khớp nhanh: {quickResult.score}%
              </span>
              <button
                type="button"
                onClick={() => playStudyAudio(referenceAnswer, current.sourceLang, current.audioUrl)}
                className="kt-btn kt-btn--sm"
              >
                <Volume2 className="w-3.5 h-3.5" /> Nghe mẫu
              </button>
            </div>
            <div className="text-[var(--text-secondary)]">
              Đáp án mẫu: <span className="font-medium text-[var(--text)]">{referenceAnswer}</span>
            </div>
          </div>
        )}

        {aiEval && (
          <div className="p-4 rounded-[12px] bg-[var(--bg)] border border-[var(--border)] space-y-2.5 text-[13px]">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--text)]">{aiEval.verdict}</span>
              <span className="kt-badge font-mono">{aiEval.score}/100</span>
            </div>
            <p className="m-0 text-[var(--text-secondary)]">{aiEval.feedback}</p>
            {aiEval.alternatives.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-[var(--border)]">
                <div className="text-[11.5px] font-medium text-[var(--muted)]">Cách diễn đạt gợi ý:</div>
                {aiEval.alternatives.map((alt, i) => (
                  <div key={i} className="p-2 rounded-[8px] bg-[var(--surface)] border border-[var(--border)]">
                    <span className="kt-badge mr-2">{alt.style}</span>
                    <span className="font-medium text-[var(--text)]">{alt.text}</span>
                    {alt.note && <div className="text-[11.5px] text-[var(--muted)] mt-0.5">{alt.note}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// === 4. SENTENCE BUILDER & DICTATION ===
export const BuilderDictationPractice: React.FC<PracticeSharedProps> = ({
  items,
  allItems,
  onReview,
}) => {
  const [subMode, setSubMode] = useState<'scramble' | 'dictation'>('scramble');
  const [useDistractors, setUseDistractors] = useState(false);
  const [idx, setIdx] = useState(0);
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [dictInput, setDictInput] = useState('');
  const [checked, setChecked] = useState<{ ok: boolean; score?: number } | null>(null);

  const current = items[idx % Math.max(1, items.length)];
  const scrambleQ = useMemo(
    () => (current ? buildScrambleQuestion(current, allItems, useDistractors) : null),
    [current, allItems, useDistractors]
  );

  if (!current || !scrambleQ) {
    return (
      <div className="kt-empty py-12">
        <p className="m-0 text-[14px] text-[var(--muted)]">Chưa có thẻ nào để luyện tập.</p>
      </div>
    );
  }

  const pickedTokens = pickedIds
    .map((id) => scrambleQ.shuffledTokens.find((t) => t.id === id))
    .filter(Boolean) as Array<{ id: string; text: string }>;

  const reset = () => {
    setPickedIds([]);
    setDictInput('');
    setChecked(null);
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          {([
            { id: 'scramble', label: 'Hoàn thiện câu từ các từ cho sẵn' },
            { id: 'dictation', label: 'Nghe chép chính tả' },
          ] as const).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setSubMode(m.id);
                reset();
              }}
              className={`px-3 py-1.5 rounded-[8px] border text-[12.5px] font-medium transition-colors cursor-pointer ${
                subMode === m.id
                  ? 'bg-[var(--surface-2)] border-[var(--border-strong)] text-[var(--text)]'
                  : 'bg-transparent border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        {subMode === 'scramble' && (
          <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--muted)] cursor-pointer">
            <input
              type="checkbox"
              checked={useDistractors}
              onChange={(e) => {
                setUseDistractors(e.target.checked);
                reset();
              }}
            />
            Thêm từ nhiễu
          </label>
        )}
      </div>

      <div className="p-5 rounded-[14px] bg-[var(--surface)] border border-[var(--border)] space-y-4">
        <div className="flex items-center justify-between text-[12px] text-[var(--muted)]">
          <span>Câu {(idx % items.length) + 1} / {items.length}</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => playStudyAudio(scrambleQ.sentence, current.sourceLang, current.audioUrl, 0.8)}
              className="kt-btn kt-btn--sm"
            >
              <Volume2 className="w-3.5 h-3.5" /> 0.8x
            </button>
            <button
              type="button"
              onClick={() => playStudyAudio(scrambleQ.sentence, current.sourceLang, current.audioUrl, 1)}
              className="kt-btn kt-btn--sm"
            >
              <Volume2 className="w-3.5 h-3.5" /> 1.0x
            </button>
          </div>
        </div>

        {subMode === 'scramble' ? (
          <>
            <div className="text-[14px] text-[var(--text-secondary)]">
              Nghĩa: <span className="text-[var(--text)] font-medium">{scrambleQ.translation}</span>
            </div>

            <div className="min-h-[60px] p-3 rounded-[12px] bg-[var(--bg)] border border-[var(--border)] flex flex-wrap gap-2 items-center">
              {pickedTokens.length === 0 ? (
                <span className="text-[12.5px] text-[var(--muted)]">Bấm các mảnh từ bên dưới để ghép câu...</span>
              ) : (
                pickedTokens.map((tok) => (
                  <button
                    key={tok.id}
                    type="button"
                    onClick={() => setPickedIds((prev) => prev.filter((id) => id !== tok.id))}
                    className="px-2.5 py-1 rounded-[8px] bg-[var(--surface-2)] border border-[var(--border-strong)] text-[14px] text-[var(--text)] cursor-pointer"
                  >
                    {tok.text}
                  </button>
                ))
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {scrambleQ.shuffledTokens.map((tok) => {
                const used = pickedIds.includes(tok.id);
                return (
                  <button
                    key={tok.id}
                    type="button"
                    disabled={used}
                    onClick={() => setPickedIds((prev) => [...prev, tok.id])}
                    className={`px-3 py-1.5 rounded-[8px] border text-[14px] transition-colors ${
                      used
                        ? 'opacity-30 border-[var(--border)] cursor-default'
                        : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--border-strong)] text-[var(--text)] cursor-pointer'
                    }`}
                  >
                    {tok.text}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const ok =
                    pickedTokens.map((t) => t.text).join('') === scrambleQ.expectedTokens.join('');
                  setChecked({ ok });
                  onReview(current, ok ? 3 : 1);
                }}
                disabled={pickedTokens.length === 0}
                className="kt-btn kt-btn--primary kt-btn--sm"
              >
                Kiểm tra
              </button>
              <button type="button" onClick={reset} className="kt-btn kt-btn--sm">
                <RotateCcw className="w-3.5 h-3.5" /> Làm lại
              </button>
            </div>
          </>
        ) : (
          <>
            <input
              type="text"
              value={dictInput}
              onChange={(e) => setDictInput(e.target.value)}
              placeholder="Nghe câu và gõ lại những gì bạn nghe được..."
              className="kt-input w-full"
            />
            <button
              type="button"
              onClick={() => {
                const res = evaluateTranslationMatch(dictInput, scrambleQ.sentence, current.sourceLang);
                const ok = res.score >= 85;
                setChecked({ ok, score: res.score });
                onReview(current, ok ? 3 : 1);
              }}
              disabled={!dictInput.trim()}
              className="kt-btn kt-btn--primary kt-btn--sm"
            >
              Kiểm tra
            </button>
          </>
        )}

        {checked && (
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
            <div className="text-[13px]">
              <span className={checked.ok ? 'text-emerald-400 font-medium' : 'text-[var(--danger)] font-medium'}>
                {checked.ok ? 'Chính xác!' : 'Chưa khớp hoàn toàn.'}
              </span>{' '}
              <span className="text-[var(--text-secondary)]">Mẫu: {scrambleQ.sentence}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setIdx((i) => i + 1);
                reset();
              }}
              className="kt-btn kt-btn--primary kt-btn--sm shrink-0"
            >
              Tiếp theo
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

// === 5. 4-CHOICE QUIZ ===
export const QuizPractice: React.FC<PracticeSharedProps> = ({
  items,
  allItems,
  onReview,
}) => {
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState({ right: 0, total: 0 });

  const current = items[idx % Math.max(1, items.length)];
  const q = useMemo(
    () => (current ? buildQuizQuestion(current, allItems) : null),
    [current, allItems]
  );

  if (!current || !q) {
    return (
      <div className="kt-empty py-12">
        <p className="m-0 text-[14px] text-[var(--muted)]">Cần ít nhất 1 thẻ học để làm trắc nghiệm.</p>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto p-5 rounded-[14px] bg-[var(--surface)] border border-[var(--border)] space-y-4">
      <div className="flex items-center justify-between text-[12px] text-[var(--muted)]">
        <span>Câu {(idx % items.length) + 1} / {items.length}</span>
        <span>Đúng: {score.right}/{score.total}</span>
      </div>

      <div className="p-4 rounded-[12px] bg-[var(--bg)] border border-[var(--border)] text-center space-y-1">
        <div className="text-[22px] font-semibold text-[var(--text)]">{q.prompt}</div>
        {q.reading && <div className="text-[13px] font-mono text-[var(--grammar)]">{q.reading}</div>}
      </div>

      <div className="space-y-2">
        {q.options.map((opt) => {
          const isPicked = picked === opt;
          const isRight = opt === q.correctAnswer;
          return (
            <button
              key={opt}
              type="button"
              disabled={picked !== null}
              onClick={() => {
                setPicked(opt);
                const ok = opt === q.correctAnswer;
                setScore((s) => ({ right: s.right + (ok ? 1 : 0), total: s.total + 1 }));
                onReview(current, ok ? 3 : 1);
              }}
              className={`w-full text-left px-4 py-2.5 rounded-[10px] border text-[13.5px] flex items-center justify-between transition-colors cursor-pointer ${
                picked !== null
                  ? isRight
                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-400'
                    : isPicked
                    ? 'border-[var(--danger)] bg-[var(--danger)]/10 text-[var(--danger)]'
                    : 'border-[var(--border)] text-[var(--muted)]'
                  : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--border-strong)] text-[var(--text)]'
              }`}
            >
              <span>{opt}</span>
              {picked !== null && isRight && <Check className="w-4 h-4" />}
              {picked !== null && isPicked && !isRight && <X className="w-4 h-4" />}
            </button>
          );
        })}
      </div>

      {picked !== null && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => {
              setPicked(null);
              setIdx((i) => i + 1);
            }}
            className="kt-btn kt-btn--primary kt-btn--sm"
          >
            Câu tiếp theo
          </button>
        </div>
      )}
    </div>
  );
};
