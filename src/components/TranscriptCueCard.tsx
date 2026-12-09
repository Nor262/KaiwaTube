import React from 'react';
import { BookOpen, Bookmark, BookmarkCheck, Link as LinkIcon, Trash2 } from 'lucide-react';
import { SubtitleCue } from '../types';
import type { LearnLang, UiLang } from '../i18n/languages';
import { buildStudyItemKey } from '../services/studyExerciseEngine';
import { InteractiveJapaneseText, type SaveStudyDraft } from './InteractiveJapaneseText';

interface TranscriptCueCardProps {
  cue: SubtitleCue;
  cueIdx: number;
  isActive: boolean;
  editMode: boolean;
  canMergeBelow: boolean;
  apiKey: string;
  geminiModel: string;
  sourceLang?: LearnLang;
  targetLang?: UiLang;
  videoId?: string;
  videoTitle?: string;
  savedItemKeys?: Set<string>;
  onSaveStudyItem?: (draft: SaveStudyDraft) => void;
  onWordHoverChange: (hovered: boolean) => void;
  onJumpToCue: (cue: SubtitleCue) => void;
  onAnalyzeCue: (cue: SubtitleCue) => void;
  onMergeBelow: (idx: number) => void;
  onDeleteLine: (idx: number) => void;
  onUpdateField: (idx: number, field: 'ja' | 'vi', val: string) => void;
}

export const TranscriptCueCard: React.FC<TranscriptCueCardProps> = React.memo(
  ({
    cue,
    cueIdx,
    isActive,
    editMode,
    canMergeBelow,
    apiKey,
    geminiModel,
    sourceLang = 'ja',
    targetLang = 'vi',
    videoId,
    videoTitle,
    savedItemKeys,
    onSaveStudyItem,
    onWordHoverChange,
    onJumpToCue,
    onAnalyzeCue,
    onMergeBelow,
    onDeleteLine,
    onUpdateField,
  }) => {
    const m = Math.floor(cue.start / 60);
    const s = Math.floor(cue.start % 60);
    const timeLabel = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;

    return (
      <div
        id={`cue-${cue.id}`}
        onClick={() => {
          if (!editMode) onJumpToCue(cue);
        }}
        // Instant state swap so active cue highlights cleanly on frame sync
        className={`p-3 rounded-[10px] border ${editMode ? '' : 'cursor-pointer'} ${
          isActive
            ? 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
            : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-raised)]/60'
        }`}
        title={
          editMode
            ? 'Đang bật sửa nhanh câu thoại'
            : 'Bấm vào khung này để tua video đến câu thoại'
        }
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onJumpToCue(cue);
                  }}
                  aria-label={`Tua video đến ${timeLabel}`}
                  className={`kt-timecode cursor-pointer border-0 ${
                    isActive
                      ? 'bg-[var(--accent)] text-white'
                      : 'kt-timecode--surface hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  {timeLabel}
                </button>
                {isActive && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--accent)]">
                    <span className="kt-live-dot" aria-hidden="true" />
                    Đang phát
                  </span>
                )}
              </div>

              {editMode && (
                <div className="flex items-center gap-1.5">
                  {canMergeBelow && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onMergeBelow(cueIdx);
                      }}
                      className="kt-btn kt-btn--sm"
                      title="Gộp câu này với câu tiếp theo"
                    >
                      <LinkIcon className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Gộp dưới
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteLine(cueIdx);
                    }}
                    aria-label="Xóa dòng phụ đề này"
                    className="kt-icon-btn w-8 h-8 border-[var(--danger)]/35 text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white"
                    title="Xóa dòng này"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              )}
            </div>

            {editMode ? (
              <div className="space-y-2">
                <div className="kt-field">
                  <label htmlFor={`cue-ja-${cue.id}`} className="sr-only">
                    Lời thoại tiếng Nhật
                  </label>
                  <input
                    id={`cue-ja-${cue.id}`}
                    lang="ja"
                    type="text"
                    value={cue.ja}
                    onChange={(e) => onUpdateField(cueIdx, 'ja', e.target.value)}
                    className="kt-input kt-jp text-[14px] font-medium"
                  />
                </div>
                <div className="kt-field">
                  <label htmlFor={`cue-vi-${cue.id}`} className="sr-only">
                    Nghĩa tiếng Việt
                  </label>
                  <input
                    id={`cue-vi-${cue.id}`}
                    type="text"
                    value={cue.vi || ''}
                    onChange={(e) => onUpdateField(cueIdx, 'vi', e.target.value)}
                    placeholder="Nghĩa tiếng Việt"
                    className="kt-input text-[12px]"
                  />
                </div>
              </div>
            ) : (
              <>
                <div
                  lang={sourceLang}
                  className="kt-jp text-[15px] font-medium text-[var(--text)]"
                >
                  <InteractiveJapaneseText
                    text={cue.ja}
                    apiKey={apiKey}
                    geminiModel={geminiModel}
                    sourceLang={sourceLang}
                    targetLang={targetLang}
                    contextSentence={cue.ja}
                    contextTranslation={cue.vi}
                    videoId={videoId}
                    videoTitle={videoTitle}
                    timestampSec={cue.start}
                    savedItemKeys={savedItemKeys}
                    onSaveStudyItem={onSaveStudyItem}
                    onHoverChange={onWordHoverChange}
                  />
                </div>

                {cue.vi && (
                  <div className="text-[13px] text-[var(--text-secondary)] mt-1 leading-[1.45]">
                    {cue.vi}
                  </div>
                )}
              </>
            )}
          </div>

          {!editMode && (
            <div className="flex flex-col gap-1 shrink-0">
              {onSaveStudyItem && (() => {
                const isSaved = Boolean(
                  savedItemKeys?.has(buildStudyItemKey('sentence', sourceLang, cue.ja))
                );
                return (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSaveStudyItem({
                        itemType: 'sentence',
                        sourceLang,
                        targetLang,
                        front: cue.ja,
                        meaning: cue.vi || cue.ja,
                        contextSentence: cue.ja,
                        contextTranslation: cue.vi,
                        videoId,
                        videoTitle,
                        timestampSec: cue.start,
                      });
                    }}
                    aria-label="Lưu câu vào Phòng Ôn tập"
                    title={isSaved ? 'Đã lưu câu này' : 'Lưu câu để ôn lại'}
                    className={`kt-icon-btn kt-icon-btn--ghost w-8 h-8 ${
                      isSaved ? 'text-emerald-400' : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {isSaved ? (
                      <BookmarkCheck className="w-4 h-4" strokeWidth={1.6} />
                    ) : (
                      <Bookmark className="w-4 h-4" strokeWidth={1.5} />
                    )}
                  </button>
                );
              })()}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAnalyzeCue(cue);
                }}
                aria-label="Giải thích ngữ pháp và bộ thủ câu này"
                title="Giải thích ngữ pháp & bộ thủ câu này"
                className="kt-icon-btn kt-icon-btn--ghost w-8 h-8 text-[var(--muted)] hover:text-[var(--text)]"
              >
                <BookOpen className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }
);
