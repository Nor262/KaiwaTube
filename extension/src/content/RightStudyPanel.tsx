import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Combine,
  Loader2,
  MessageSquareText,
  Pencil,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ExtensionSettings,
  JapaneseAnalysisResult,
  resolveTargetLang,
  SubtitleCue,
  SubtitleSourceOption,
} from '../types';
import {
  LEARN_LANGUAGES,
  type LearnLang,
  type SourceLangPreference,
} from '../i18n/languages';
import { TRANSLATIONS } from '../i18n/translations';
import { saveStudyItemToKaiwaTube } from '../services/kaiwatubeApi';
import { InteractiveTokens } from './InteractiveTokens';

interface RightStudyPanelProps {
  sources: SubtitleSourceOption[];
  activeSourceId: string | null;
  cues: SubtitleCue[];
  activeCue: SubtitleCue | null;
  sourceLang: LearnLang;
  onChangeSourceLangPref: (pref: SourceLangPreference) => void;
  loadingSubtitles: boolean;
  settings: ExtensionSettings;
  activeTab: 'transcript' | 'analysis';
  onChangeTab: (tab: 'transcript' | 'analysis') => void;
  onSelectSource: (sourceId: string) => void;
  onSeekToCue: (cue: SubtitleCue) => void;
  onUploadSubtitleFile: (file: File) => void;
  onAiMergeSubtitles: () => void;
  aiMergingStatus: string | null;
  analysisTargetCue: SubtitleCue | null;
  analysisResult: JapaneseAnalysisResult | null;
  analyzing: boolean;
  analysisError: string | null;
  onAnalyzeCue: (cue: SubtitleCue) => void;
  onUpdateCue: (id: string, patch: { ja?: string; vi?: string }) => void;
  onMergeNextCue: (id: string) => void;
  onDeleteCue: (id: string) => void;
  onPauseVideoForLookup: () => void;
  onResumeVideoAfterLookup: () => void;
}

function formatClock(secFloat: number): string {
  const safe = Math.max(0, Math.floor(secFloat || 0));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

export const RightStudyPanel: React.FC<RightStudyPanelProps> = ({
  sources,
  activeSourceId,
  cues,
  activeCue,
  sourceLang,
  onChangeSourceLangPref,
  loadingSubtitles,
  settings,
  activeTab,
  onChangeTab,
  onSelectSource,
  onSeekToCue,
  onUploadSubtitleFile,
  onAiMergeSubtitles,
  aiMergingStatus,
  analysisTargetCue,
  analysisResult,
  analyzing,
  analysisError,
  onAnalyzeCue,
  onUpdateCue,
  onMergeNextCue,
  onDeleteCue,
  onPauseVideoForLookup,
  onResumeVideoAfterLookup,
}) => {
  const listRef = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [savedKeys, setSavedKeys] = useState<Set<string>>(() => new Set());
  const targetLang = resolveTargetLang(settings);
  const dict = TRANSLATIONS[settings.uiLang] || TRANSLATIONS.vi;

  useEffect(() => {
    if (activeTab !== 'transcript' || editMode || !activeCue || !listRef.current) return;
    const container = listRef.current;
    const activeEl = container.querySelector(`[data-cue-id="${activeCue.id}"]`) as HTMLElement | null;
    if (activeEl) {
      const targetTop = Math.max(0, activeEl.offsetTop - container.offsetTop - 80);
      container.scrollTo({ top: targetTop, behavior: 'smooth' });
    }
  }, [activeCue?.id, activeTab, editMode]);

  return (
    <div
      style={{ width: '100%', maxWidth: '100%', overflow: 'hidden' }}
      className="mb-4 rounded-xl bg-[#141414] border border-white/10 text-white shadow-2xl font-sans"
    >
      {/* Netflix-style Header */}
      <div className="px-3.5 py-2.5 bg-[#181818] border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded bg-[#e50914] flex items-center justify-center font-black text-xs text-white shrink-0">
            K
          </div>
          <span className="font-bold text-sm tracking-tight truncate">
            KaiwaTube <span className="text-[#e50914]">Watch</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <select
            value={settings.sourceLangPreference}
            onChange={(e) => onChangeSourceLangPref(e.target.value as SourceLangPreference)}
            className="px-1.5 py-1 rounded bg-[#242424] hover:bg-[#333333] text-[11px] font-mono text-neutral-200 border border-white/10 focus:outline-none focus:border-[#e50914] cursor-pointer"
            title={dict.extSourceLang}
          >
            <option value="auto">
              Auto ({LEARN_LANGUAGES[sourceLang].shortLabel})
            </option>
            {(['ja', 'en', 'ko', 'zh'] as LearnLang[]).map((code) => (
              <option key={code} value={code}>
                {LEARN_LANGUAGES[code].shortLabel}
              </option>
            ))}
          </select>
          <label
            className="px-2 py-1 rounded bg-[#242424] hover:bg-[#333333] text-xs font-medium text-neutral-200 flex items-center gap-1 cursor-pointer border border-white/10"
            title="Nạp file .SRT / .VTT từ máy"
          >
            <Upload className="w-3.5 h-3.5 text-[#e50914]" />
            <span>.SRT/.VTT</span>
            <input
              type="file"
              accept=".srt,.vtt"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadSubtitleFile(file);
                e.target.value = '';
              }}
            />
          </label>

          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="px-2.5 py-1 rounded bg-[#242424] hover:bg-[#333333] text-xs text-neutral-300 border border-white/10"
          >
            {collapsed ? 'Mở' : 'Thu gọn'}
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          {/* Source Selector + Edit + AI Merge */}
          <div className="px-3 py-2 bg-[#161616] border-b border-white/10 space-y-2">
            <div className="flex items-center gap-2">
              <select
                value={activeSourceId || ''}
                onChange={(e) => onSelectSource(e.target.value)}
                className="flex-1 min-w-0 bg-[#222222] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#e50914]"
              >
                {sources.length === 0 ? (
                  <option value="">Chưa có nguồn phụ đề</option>
                ) : (
                  sources.map((src) => (
                    <option key={src.id} value={src.id}>
                      {src.label}
                    </option>
                  ))
                )}
              </select>

              {cues.length > 0 && (
                <button
                  type="button"
                  disabled={Boolean(aiMergingStatus)}
                  onClick={onAiMergeSubtitles}
                  className="px-2.5 py-1.5 rounded-lg bg-[#e50914] hover:bg-[#f40612] disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-1 shrink-0"
                  title="Dùng Gemini AI gộp các mảnh phụ đề ngắt rời thành câu hoàn chỉnh"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{aiMergingStatus ? 'Đang gộp...' : 'AI Gộp câu'}</span>
                </button>
              )}
            </div>

            {cues.length > 0 && (
              <div className="flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setEditMode((v) => !v)}
                  className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 font-medium transition-colors ${
                    editMode
                      ? 'bg-[#e50914]/20 border-[#e50914] text-[#f7c873]'
                      : 'bg-[#222222] border-white/10 text-neutral-300 hover:text-white'
                  }`}
                >
                  <Pencil className="w-3 h-3" />
                  <span>{editMode ? 'Xong sửa / gộp' : 'Sửa / Gộp nhanh'}</span>
                </button>
                <span className="text-[11px] text-neutral-400">
                  Di chuột vào chữ Hán để tra nhanh
                </span>
              </div>
            )}
          </div>

          {aiMergingStatus && (
            <div className="px-3 py-2 bg-[#e50914]/15 border-b border-[#e50914]/30 text-xs text-amber-200 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#e50914]" />
              <span>{aiMergingStatus}</span>
            </div>
          )}

          {/* Tabs */}
          <div className="flex border-b border-white/10 bg-[#181818] text-xs font-semibold">
            <button
              type="button"
              onClick={() => onChangeTab('transcript')}
              className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
                activeTab === 'transcript'
                  ? 'border-[#e50914] text-white'
                  : 'border-transparent text-neutral-400 hover:text-white'
              }`}
            >
              <MessageSquareText className="w-4 h-4" />
              <span>{dict.tabTranscript} ({cues.length})</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('analysis')}
              className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
                activeTab === 'analysis'
                  ? 'border-[#e50914] text-white'
                  : 'border-transparent text-neutral-400 hover:text-white'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              <span>{dict.tabAnalysis}</span>
            </button>
          </div>

          {/* Body (fixed single-frame scroll container) */}
          <div
            ref={listRef}
            style={{ height: '580px', maxHeight: '580px', overflowY: 'auto' }}
            className="kw-scrollbar p-2.5 space-y-2"
          >
            {activeTab === 'transcript' ? (
              loadingSubtitles ? (
                <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-neutral-400">
                  <Loader2 className="w-6 h-6 animate-spin text-[#e50914]" />
                  <span>Đang lấy phụ đề YouTube & kho cộng đồng...</span>
                </div>
              ) : cues.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-2 text-xs text-neutral-400">
                  <p>Video này chưa có phụ đề CC hoặc Sub Cộng đồng.</p>
                  <p className="text-[11px] text-neutral-500">
                    Bạn có thể bấm nút <b>.SRT/.VTT</b> ở góc trên để nạp phụ đề từ máy.
                  </p>
                </div>
              ) : (
                cues.map((cue, idx) => {
                  const isActive = activeCue?.id === cue.id;
                  return (
                    <div
                      key={cue.id}
                      data-cue-id={cue.id}
                      onClick={() => {
                        if (!editMode) onSeekToCue(cue);
                      }}
                      className={`p-3 rounded-lg border transition-colors ${
                        editMode ? '' : 'cursor-pointer'
                      } ${
                        isActive
                          ? 'bg-[#251617] border-[#e50914]'
                          : 'bg-[#1c1c1c] border-transparent hover:border-white/15'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-[11px] font-mono text-neutral-400">
                          {formatClock(cue.start)}
                          {isActive && (
                            <span className="ml-2 text-[#e50914] font-sans font-semibold">
                              • Đang phát
                            </span>
                          )}
                        </span>

                        <div className="flex items-center gap-1">
                          {editMode && (
                            <>
                              {idx < cues.length - 1 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onMergeNextCue(cue.id);
                                  }}
                                  className="px-2 py-0.5 rounded bg-[#2a2a2a] hover:bg-[#383838] text-[11px] text-neutral-200 flex items-center gap-1"
                                  title="Gộp với câu tiếp theo"
                                >
                                  <Combine className="w-3 h-3 text-[#f7c873]" />
                                  <span>Gộp sau</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteCue(cue.id);
                                }}
                                className="p-1 rounded hover:bg-red-900/50 text-neutral-400 hover:text-red-300"
                                title="Xóa câu này"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const key = `sentence:${cue.ja.trim()}`;
                              const vid =
                                new URLSearchParams(window.location.search).get('v') || undefined;
                              void saveStudyItemToKaiwaTube(
                                {
                                  itemType: 'sentence',
                                  sourceLang,
                                  targetLang: resolveTargetLang(settings),
                                  front: cue.ja,
                                  meaning: cue.vi?.trim() || cue.ja,
                                  videoId: vid,
                                  videoTitle:
                                    document.title?.replace(/\s*-\s*YouTube$/, '') || undefined,
                                  timestampSec: Math.floor(cue.start || 0),
                                },
                                settings.apiBaseUrl
                              ).then(() => {
                                setSavedKeys((prev) => new Set(prev).add(key));
                              });
                            }}
                            className={`p-1 rounded hover:bg-white/10 ${
                              savedKeys.has(`sentence:${cue.ja.trim()}`)
                                ? 'text-emerald-400'
                                : 'text-neutral-400 hover:text-white'
                            }`}
                            title="Lưu câu vào Phòng Ôn tập"
                          >
                            {savedKeys.has(`sentence:${cue.ja.trim()}`) ? (
                              <BookmarkCheck className="w-3.5 h-3.5" />
                            ) : (
                              <Bookmark className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onAnalyzeCue(cue);
                            }}
                            className="p-1 rounded hover:bg-white/10 text-neutral-400 hover:text-[#f7c873]"
                            title="AI giải thích câu này"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {editMode ? (
                        <div className="space-y-1.5">
                          <textarea
                            rows={2}
                            value={cue.ja}
                            onChange={(e) => onUpdateCue(cue.id, { ja: e.target.value })}
                            className="w-full px-2 py-1 rounded bg-[#121212] border border-white/15 text-sm text-[#f7c873] focus:outline-none focus:border-[#e50914]"
                          />
                          <input
                            type="text"
                            value={cue.vi || ''}
                            onChange={(e) => onUpdateCue(cue.id, { vi: e.target.value })}
                            placeholder="Nghĩa tiếng Việt..."
                            className="w-full px-2 py-1 rounded bg-[#121212] border border-white/15 text-xs text-neutral-200 focus:outline-none focus:border-[#e50914]"
                          />
                        </div>
                      ) : (
                        <>
                          <div className="text-[15px] font-medium text-[#f7c873] leading-relaxed">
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
                          {cue.vi && (
                            <div className="text-[13px] text-neutral-300 mt-1 leading-snug">
                              {cue.vi}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })
              )
            ) : analyzing ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-neutral-400">
                <Loader2 className="w-6 h-6 animate-spin text-[#e50914]" />
                <span>Gemini AI đang phân tích ngữ pháp & Kanji...</span>
              </div>
            ) : analysisError ? (
              <div className="p-3 rounded-lg bg-red-950/40 border border-[#e50914]/40 text-xs text-red-200 space-y-2">
                <p>{analysisError}</p>
                {analysisTargetCue && (
                  <button
                    type="button"
                    onClick={() => onAnalyzeCue(analysisTargetCue)}
                    className="px-3 py-1.5 rounded bg-[#e50914] text-white font-semibold"
                  >
                    Thử lại
                  </button>
                )}
              </div>
            ) : !analysisResult ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-2 text-xs text-neutral-400">
                <Sparkles className="w-6 h-6 text-[#e50914]" />
                <p>
                  Bấm biểu tượng ✨ ở một câu hội thoại hoặc nút AI trên video để phân tích ngữ pháp chi tiết.
                </p>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-lg bg-[#1c1c1c] border border-white/10 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-[#e50914] text-white font-bold text-[11px]">
                      {analysisResult.jlptLevel || 'JLPT'}
                    </span>
                  </div>
                  <div className="text-base font-bold text-[#f7c873]">{analysisResult.text}</div>
                  <div className="text-neutral-300">{analysisResult.reading}</div>
                  <div className="text-white font-medium pt-1">{analysisResult.translation}</div>
                  {analysisResult.ellipsis && (
                    <div className="text-xs text-amber-200/90 pt-1">
                      💬 Lược bỏ khẩu ngữ: {analysisResult.ellipsis}
                    </div>
                  )}
                </div>

                {analysisResult.conjugations && analysisResult.conjugations.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-bold text-neutral-200">Chia thể động/tính từ</div>
                    {analysisResult.conjugations.map((c, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg bg-[#1c1c1c] border border-white/10 space-y-1"
                      >
                        <div className="font-semibold text-[#f7c873]">
                          {c.surface} ← {c.baseForm}
                        </div>
                        <div className="text-xs text-neutral-300">{c.chain}</div>
                        <div className="text-xs text-neutral-400">{c.reason}</div>
                      </div>
                    ))}
                  </div>
                )}

                {analysisResult.grammarPoints && analysisResult.grammarPoints.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-bold text-neutral-200">Điểm ngữ pháp</div>
                    {analysisResult.grammarPoints.map((g, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg bg-[#1c1c1c] border border-white/10 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-semibold text-[#ff6b72]">
                            {g.pattern} {g.jlpt ? `(${g.jlpt})` : ''}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const key = `grammar:${g.pattern.trim()}`;
                              const vid =
                                new URLSearchParams(window.location.search).get('v') || undefined;
                              void saveStudyItemToKaiwaTube(
                                {
                                  itemType: 'grammar',
                                  sourceLang,
                                  targetLang: resolveTargetLang(settings),
                                  front: g.pattern,
                                  reading: g.formula || '',
                                  meaning: g.meaning || g.pattern,
                                  note: g.explanation || '',
                                  videoId: vid,
                                  videoTitle:
                                    document.title?.replace(/\s*-\s*YouTube$/, '') || undefined,
                                },
                                settings.apiBaseUrl
                              ).then(() => {
                                setSavedKeys((prev) => new Set(prev).add(key));
                              });
                            }}
                            className={`px-2 py-0.5 rounded border text-[10px] font-medium flex items-center gap-1 ${
                              savedKeys.has(`grammar:${g.pattern.trim()}`)
                                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                                : 'bg-[#141414] border-white/15 text-neutral-300 hover:text-white'
                            }`}
                          >
                            {savedKeys.has(`grammar:${g.pattern.trim()}`) ? (
                              <BookmarkCheck className="w-3 h-3" />
                            ) : (
                              <Bookmark className="w-3 h-3" />
                            )}
                            <span>{savedKeys.has(`grammar:${g.pattern.trim()}`) ? 'Đã lưu' : 'Lưu'}</span>
                          </button>
                        </div>
                        {g.formula && (
                          <div className="text-xs font-mono text-neutral-300">{g.formula}</div>
                        )}
                        <div className="text-white">{g.meaning}</div>
                        <div className="text-xs text-neutral-400">{g.explanation}</div>
                      </div>
                    ))}
                  </div>
                )}

                {analysisResult.kanjiList && analysisResult.kanjiList.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-bold text-neutral-200">Chữ Hán trong câu</div>
                    {analysisResult.kanjiList.map((k, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg bg-[#1c1c1c] border border-white/10 space-y-1"
                      >
                        <div className="font-semibold text-[#f7c873]">
                          {k.kanji} ({k.hanViet}) — {k.meaning}
                        </div>
                        {k.decomposition && (
                          <div className="text-xs text-amber-200/90">{k.decomposition}</div>
                        )}
                        {k.mnemonic && (
                          <div className="text-xs text-emerald-300/90 italic">💡 {k.mnemonic}</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
