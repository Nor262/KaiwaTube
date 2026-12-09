import React, { useEffect, useState } from 'react';
import { Bookmark, BookmarkCheck, ChevronDown, Lightbulb, Loader2, Pin, Puzzle, Volume2, X } from 'lucide-react';
import { KanjiInfo, TokenizedWord, WordInfo } from '../types';
import { generateKanjiMnemonicWithGemini } from '../services/geminiClient';
import { lookupKanji, lookupWord, saveStudyItemToKaiwaTube } from '../services/kaiwatubeApi';
import { extractUniqueKanjiChars } from '../services/kuromojiEngine';
import type { LearnLang, UiLang } from '../i18n/languages';
import { TRANSLATIONS } from '../i18n/translations';

interface WordPopoverProps {
  token: TokenizedWord;
  apiBaseUrl: string;
  sourceLang?: LearnLang;
  targetLang?: UiLang;
  uiLang?: UiLang;
  geminiApiKey?: string;
  geminiModel?: string;
  isPinned?: boolean;
  onTogglePin?: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  onClose: () => void;
}

function playAudioOrSpeak(text: string, lang: LearnLang, audioUrl?: string) {
  if (audioUrl) {
    try {
      const a = new Audio(audioUrl);
      void a.play().catch(() => speakTts(text, lang));
      return;
    } catch {
      // fall through
    }
  }
  speakTts(text, lang);
}

function speakTts(text: string, lang: LearnLang) {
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

const wordCache = new Map<string, WordInfo | null>();
const kanjiCache = new Map<string, KanjiInfo | null>();

function formatCompDetail(compDetail?: Array<{ w: string; h: string | null }>): string {
  if (!Array.isArray(compDetail) || compDetail.length === 0) return '';
  return compDetail
    .map((c) => (c.h ? `${c.w} (${c.h.toUpperCase()})` : c.w))
    .join(' + ');
}

export const WordPopover: React.FC<WordPopoverProps> = ({
  token,
  apiBaseUrl,
  sourceLang = 'ja',
  targetLang = 'vi',
  uiLang = 'vi',
  geminiApiKey = '',
  geminiModel = 'gemini-3.5-flash-lite',
  isPinned = false,
  onTogglePin,
  onMouseEnter,
  onMouseLeave,
  onClose,
}) => {
  const dict = TRANSLATIONS[uiLang] || TRANSLATIONS.vi;
  const [loading, setLoading] = useState(true);
  const [wordInfo, setWordInfo] = useState<WordInfo | null>(null);
  const [kanjiItems, setKanjiItems] = useState<KanjiInfo[]>([]);
  const [mnemonicLoadingChar, setMnemonicLoadingChar] = useState<string | null>(null);
  const [mnemonicError, setMnemonicError] = useState<string | null>(null);
  const [showOtherMeanings, setShowOtherMeanings] = useState(false);
  const [savedStudy, setSavedStudy] = useState(false);
  const [savingStudy, setSavingStudy] = useState(false);

  useEffect(() => {
    setSavedStudy(false);
  }, [token.surface]);

  useEffect(() => {
    let cancelled = false;
    const queryWord = token.baseForm || token.surface;
    const kanjiChars =
      sourceLang === 'ja' || sourceLang === 'zh' ? extractUniqueKanjiChars(token.surface) : [];

    async function load() {
      setLoading(true);
      setMnemonicError(null);
      try {
        const wKey = `${sourceLang}:${targetLang}:${queryWord}`;
        let wRes = wordCache.get(wKey);
        if (wRes === undefined) {
          wRes = await lookupWord(queryWord, apiBaseUrl, sourceLang, targetLang);
          if (!wRes && queryWord !== token.surface) {
            wRes = await lookupWord(token.surface, apiBaseUrl, sourceLang, targetLang);
          }
          wordCache.set(wKey, wRes);
        }

        const kResults = await Promise.all(
          kanjiChars.map(async (ch) => {
            const kKey = `${sourceLang}:${targetLang}:${ch}`;
            let kRes = kanjiCache.get(kKey);
            if (kRes === undefined) {
              kRes = await lookupKanji(ch, apiBaseUrl, sourceLang, targetLang);
              kanjiCache.set(kKey, kRes);
            }
            return kRes;
          })
        );

        if (cancelled) return;
        setWordInfo(wRes);
        setKanjiItems(kResults.filter((k): k is KanjiInfo => Boolean(k)));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [token.surface, token.baseForm, apiBaseUrl, sourceLang, targetLang]);

  const handleGenerateMnemonic = async (k: KanjiInfo) => {
    if (!geminiApiKey.trim()) {
      setMnemonicError('Hãy nhập Gemini API Key trong Popup KaiwaTube Watch để tạo mẹo nhớ.');
      return;
    }
    setMnemonicLoadingChar(k.kanji);
    setMnemonicError(null);
    try {
      const res = await generateKanjiMnemonicWithGemini(
        geminiApiKey,
        k.kanji,
        k.hanViet,
        k.meaning,
        geminiModel,
        targetLang
      );
      const updated: KanjiInfo = {
        ...k,
        decomposition: res.decomposition || k.decomposition,
        mnemonic: res.mnemonic || k.mnemonic,
      };
      kanjiCache.set(`${sourceLang}:${targetLang}:${k.kanji}`, updated);
      setKanjiItems((prev) => prev.map((item) => (item.kanji === k.kanji ? updated : item)));
    } catch (err: any) {
      setMnemonicError(err?.message || 'Không thể tạo mẹo nhớ lúc này.');
    } finally {
      setMnemonicLoadingChar(null);
    }
  };

  const primaryMeaning = wordInfo?.meanings?.[0];
  const secondaryMeanings = wordInfo?.meanings?.slice(1, 4) || [];

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{ width: '360px', maxWidth: '92vw' }}
      className="rounded-xl bg-[#111111] border border-white/20 shadow-2xl p-3.5 text-left text-white pointer-events-auto font-sans"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-white/10">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xl font-bold text-white">{token.surface}</span>
            {(wordInfo?.pos || primaryMeaning?.kind) && (
              <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-mono uppercase text-neutral-300">
                {wordInfo?.pos || primaryMeaning?.kind}
              </span>
            )}
            {(wordInfo?.ipa || wordInfo?.reading || token.reading) && (
              <span className="px-2 py-0.5 rounded bg-[#1d1d1d] border border-white/10 text-xs text-neutral-300 font-mono">
                {wordInfo?.ipa || wordInfo?.reading || token.reading}
              </span>
            )}
            <button
              type="button"
              onClick={() => playAudioOrSpeak(wordInfo?.word || token.surface, sourceLang, wordInfo?.audioUrl)}
              className="p-1 rounded bg-[#1d1d1d] border border-white/15 text-[#f7c873] hover:text-white hover:border-white/30"
              title={
                wordInfo?.audioUrl
                  ? `${dict.btnListenPronunciation} (Audio)`
                  : `${dict.btnListenPronunciation} (TTS)`
              }
            >
              <Volume2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={savingStudy}
            onClick={async () => {
              if (savingStudy) return;
              setSavingStudy(true);
              try {
                const vid = new URLSearchParams(window.location.search).get('v') || undefined;
                await saveStudyItemToKaiwaTube(
                  {
                    itemType: 'vocab',
                    sourceLang,
                    targetLang,
                    front: wordInfo?.word || token.surface,
                    reading: wordInfo?.ipa || wordInfo?.reading || token.reading || '',
                    pos: wordInfo?.pos || primaryMeaning?.kind || '',
                    meaning:
                      primaryMeaning?.mean ||
                      token.surface,
                    note: '',
                    audioUrl: wordInfo?.audioUrl || undefined,
                    videoId: vid,
                    videoTitle: document.title?.replace(/\s*-\s*YouTube$/, '') || undefined,
                  },
                  apiBaseUrl
                );
                setSavedStudy(true);
              } finally {
                setSavingStudy(false);
              }
            }}
            className={`px-2 py-1 rounded border text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1 transition-colors ${
              savedStudy
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                : 'bg-[#1a1a1a] border-white/15 text-neutral-300 hover:text-white'
            }`}
            title={savedStudy ? 'Đã lưu' : 'Lưu ôn tập'}
          >
            {savedStudy ? <BookmarkCheck className="w-3 h-3" /> : <Bookmark className="w-3 h-3" />}
            <span>{savedStudy ? 'Đã lưu' : 'Lưu'}</span>
          </button>
          {onTogglePin && (
            <button
              type="button"
              onClick={onTogglePin}
              className={`px-2 py-1 rounded border text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1 transition-colors ${
                isPinned
                  ? 'bg-[#e50914] border-[#e50914] text-white'
                  : 'bg-[#1a1a1a] border-white/15 text-neutral-300 hover:text-white'
              }`}
              title={isPinned ? dict.btnPinned : dict.btnPin}
            >
              <Pin className="w-3 h-3" />
              <span>{isPinned ? dict.btnPinned : dict.btnPin}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-neutral-400 hover:text-white hover:bg-white/10"
            title="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-neutral-300">
          <Loader2 className="w-4 h-4 animate-spin text-[#e50914]" />
          <span>{dict.popoverLookupLoading}</span>
        </div>
      ) : (
        <div
          style={{ maxHeight: '340px', overflowY: 'auto' }}
          className="mt-2.5 space-y-2.5 kw-scrollbar pr-1"
        >
          {/* Meaning, Description & Example Card (LexiLens-style) */}
          <div className="p-2.5 rounded-lg bg-[#181818] border border-white/10 space-y-1.5">
            {primaryMeaning ? (
              <div className="text-[13px] font-semibold text-white leading-snug">
                {primaryMeaning.mean}
              </div>
            ) : (
              <div className="text-xs text-neutral-400 italic">
                {dict.popoverNoMeaning}
              </div>
            )}
            {wordInfo?.definition && wordInfo.definition !== primaryMeaning?.mean && (
              <div className="text-[11.5px] text-neutral-400 italic leading-snug">
                “{wordInfo.definition}”
              </div>
            )}
            {(() => {
              const ex = wordInfo?.examples?.[0] || primaryMeaning?.examples?.[0];
              if (!ex?.content) return null;
              return (
                <div className="pt-1.5 border-t border-white/10 text-[11.5px] space-y-0.5">
                  <div className="text-neutral-200 leading-snug">“{ex.content}”</div>
                  {ex.mean && <div className="text-neutral-400">{ex.mean}</div>}
                </div>
              );
            })()}
          </div>

          {secondaryMeanings.length > 0 && (
            <div className="rounded-lg bg-[#181818] border border-white/10 overflow-hidden text-xs">
              <button
                type="button"
                onClick={() => setShowOtherMeanings((v) => !v)}
                className="w-full flex items-center justify-between px-2.5 py-1.5 text-[11.5px] text-neutral-400 hover:text-white"
              >
                <span>Các nghĩa khác ({secondaryMeanings.length})</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${showOtherMeanings ? 'rotate-180' : ''}`}
                />
              </button>
              {showOtherMeanings && (
                <div className="px-2.5 pb-2 pt-1 border-t border-white/10 space-y-1">
                  {secondaryMeanings.map((m, i) => (
                    <div key={i} className="text-neutral-200 leading-snug">
                      {m.kind && <span className="text-neutral-400 mr-1.5">({m.kind})</span>}
                      {m.mean}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {mnemonicError && (
            <div className="p-2 rounded bg-red-950/50 border border-[#e50914]/40 text-[11px] text-red-200">
              {mnemonicError}
            </div>
          )}

          {kanjiItems.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-[11px] text-neutral-400 uppercase tracking-wider font-semibold">
                <span>Từng chữ Hán ({kanjiItems.length})</span>
                <span className="normal-case font-normal">Chiết tự & mẹo nhớ</span>
              </div>

              {kanjiItems.map((k) => {
                const decomp = k.decomposition || formatCompDetail(k.compDetail);
                return (
                  <div
                    key={k.kanji}
                    className="p-2.5 rounded-lg bg-[#161616] border border-white/15 space-y-2 text-xs"
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="w-12 py-1.5 rounded bg-[#101010] border border-white/15 text-center shrink-0">
                        <div className="text-xl font-bold text-white leading-none">{k.kanji}</div>
                        {k.strokes && (
                          <div className="text-[10px] text-neutral-400 mt-1">{k.strokes} nét</div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-white">{k.hanViet}</span>
                          {k.jlpt && (
                            <span className="px-1.5 py-0.5 rounded bg-[#101010] border border-white/15 text-[10px] font-semibold text-neutral-300">
                              {k.jlpt}
                            </span>
                          )}
                        </div>
                        {k.meaning && (
                          <div className="text-neutral-200 leading-snug">{k.meaning}</div>
                        )}
                        {(k.on || k.kun) && (
                          <div className="text-[11px] text-neutral-400">
                            {k.on && <span className="mr-2">On: {k.on}</span>}
                            {k.kun && <span>Kun: {k.kun}</span>}
                          </div>
                        )}
                      </div>
                    </div>

                    {decomp && (
                      <div className="px-2.5 py-1.5 rounded bg-[#101010] border border-white/10 text-[11px] text-neutral-200 flex items-center gap-1.5">
                        <Puzzle className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                        <span>Chiết tự: {decomp}</span>
                      </div>
                    )}

                    {k.mnemonic ? (
                      <div className="px-2.5 py-1.5 rounded bg-emerald-950/30 border border-emerald-500/25 text-[11px] text-emerald-200 italic flex items-start gap-1.5">
                        <Lightbulb className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{k.mnemonic}</span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={mnemonicLoadingChar === k.kanji}
                        onClick={() => void handleGenerateMnemonic(k)}
                        className="w-full py-1.5 rounded bg-[#101010] hover:bg-[#1e1e1e] border border-white/15 text-[11px] font-semibold uppercase tracking-wider text-neutral-200 flex items-center justify-center gap-1.5 transition-colors"
                      >
                        {mnemonicLoadingChar === k.kanji ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#e50914]" />
                        ) : (
                          <Lightbulb className="w-3.5 h-3.5 text-[#f7c873]" />
                        )}
                        <span>Tạo mẹo nhớ 1 dòng</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
