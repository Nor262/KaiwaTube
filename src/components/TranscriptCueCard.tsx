import React from 'react';
import { Link as LinkIcon, Sparkles, Trash2 } from 'lucide-react';
import { SubtitleCue } from '../types';
import { InteractiveJapaneseText } from './InteractiveJapaneseText';

interface TranscriptCueCardProps {
  cue: SubtitleCue;
  cueIdx: number;
  isActive: boolean;
  editMode: boolean;
  canMergeBelow: boolean;
  apiKey: string;
  geminiModel: string;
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
        // No CSS transition here so the REC border and "ĐANG PHÁT" switch atomically in the exact same frame
        className={`p-3 border ${editMode ? '' : 'cursor-pointer'} ${
          isActive
            ? 'bg-[var(--surface)] border-[var(--rec)]'
            : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--surface)]'
        }`}
        title={
          editMode
            ? 'Đang bật sửa nhanh câu thoại'
            : 'Bấm vào khung này để tua video đến câu thoại'
        }
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onJumpToCue(cue);
                  }}
                  aria-label={`Tua video đến ${timeLabel}`}
                  className="nor-timecode border border-[var(--border-strong)] cursor-pointer hover:opacity-85"
                >
                  {timeLabel}
                </button>
                {isActive && (
                  <span className="osd rec text-[var(--text)]">Đang phát</span>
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
                      className="btn min-h-[36px] py-1 px-2 text-sm"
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
                    className="nor-icon-btn min-w-[36px] min-h-[36px] border-[var(--danger)] text-[var(--danger)] hover:bg-[var(--danger)] hover:text-[var(--bg)]"
                    title="Xóa dòng này"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              )}
            </div>

            {editMode ? (
              <div className="space-y-2">
                <div className="field">
                  <label htmlFor={`cue-ja-${cue.id}`} className="sr-only">
                    Lời thoại tiếng Nhật
                  </label>
                  <input
                    id={`cue-ja-${cue.id}`}
                    type="text"
                    value={cue.ja}
                    onChange={(e) => onUpdateField(cueIdx, 'ja', e.target.value)}
                    className="input text-sm font-medium"
                  />
                </div>
                <div className="field">
                  <label htmlFor={`cue-vi-${cue.id}`} className="sr-only">
                    Nghĩa tiếng Việt
                  </label>
                  <input
                    id={`cue-vi-${cue.id}`}
                    type="text"
                    value={cue.vi || ''}
                    onChange={(e) => onUpdateField(cueIdx, 'vi', e.target.value)}
                    placeholder="Nghĩa tiếng Việt..."
                    className="input text-xs"
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="text-sm font-normal text-[var(--text)] leading-relaxed">
                  <InteractiveJapaneseText
                    text={cue.ja}
                    apiKey={apiKey}
                    geminiModel={geminiModel}
                    onHoverChange={onWordHoverChange}
                  />
                </div>

                {cue.vi && (
                  <div className="text-xs text-[var(--muted)] mt-1.5 leading-normal">
                    {cue.vi}
                  </div>
                )}
              </>
            )}
          </div>

          {!editMode && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAnalyzeCue(cue);
              }}
              aria-label="AI Giải thích ngữ pháp và bộ thủ câu này"
              title="AI Giải thích ngữ pháp & bộ thủ câu này"
              className="nor-icon-btn shrink-0"
            >
              <Sparkles className="w-4 h-4" strokeWidth={1.5} />
            </button>
          )}
        </div>
      </div>
    );
  }
);
