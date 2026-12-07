import React, { useState } from 'react';
import {
  Layers,
  Crown,
  Trash2,
  Flag,
  Loader2,
  Pencil,
  Lock,
  Check,
  Save,
} from 'lucide-react';
import {
  ActiveSubtitleSourceKind,
  SavedSubtitleTrack,
  User,
} from '../types';

interface SubtitleControlBarProps {
  currentUser: User | null;
  activeSourceKind: ActiveSubtitleSourceKind;
  activeTrackId: number | null;
  hasRawYouTubeSub: boolean;
  communityTracks: SavedSubtitleTrack[];
  personalTracks: SavedSubtitleTrack[];
  sessionTrackTitle: string | null;
  aiMergingStatus: string | null;
  editMode: boolean;
  hasUnsavedEdits: boolean;
  onSelectYouTubeCC: () => void;
  onSelectCommunityTrack: (track: SavedSubtitleTrack) => void;
  onSelectPersonalTrack: (track: SavedSubtitleTrack) => void;
  onSelectSessionTrack: () => void;
  onRunAiMerge: () => void;
  onPublishCommunity: (title: string) => Promise<void>;
  onDeleteCommunityTrack: (trackId: number) => Promise<void>;
  onDeletePersonalTrack: (trackId: number) => Promise<void>;
  onReportCommunityTrack: (trackId: number, reason: string) => Promise<void>;
  onToggleEditMode: () => void;
  onSaveEdits: () => Promise<void>;
}

export const SubtitleControlBar: React.FC<SubtitleControlBarProps> = ({
  currentUser,
  activeSourceKind,
  activeTrackId,
  hasRawYouTubeSub,
  communityTracks,
  personalTracks,
  sessionTrackTitle,
  aiMergingStatus,
  editMode,
  hasUnsavedEdits,
  onSelectYouTubeCC,
  onSelectCommunityTrack,
  onSelectPersonalTrack,
  onSelectSessionTrack,
  onRunAiMerge,
  onPublishCommunity,
  onDeleteCommunityTrack,
  onDeletePersonalTrack,
  onReportCommunityTrack,
  onToggleEditMode,
  onSaveEdits,
}) => {
  const [showPublishBox, setShowPublishBox] = useState(false);
  const [publishTitle, setPublishTitle] = useState('AI Gộp câu chuẩn ngữ pháp');
  const [publishing, setPublishing] = useState(false);

  const [showReportBox, setShowReportBox] = useState(false);
  const [reportReason, setReportReason] = useState('Lệch thời gian hoặc ghép sai câu');
  const [reportDone, setReportDone] = useState(false);

  const canPublish = Boolean(
    currentUser && (currentUser.role === 'admin' || currentUser.role === 'contributor')
  );

  const selectedValue =
    activeSourceKind === 'youtube_cc'
      ? 'youtube_cc'
      : activeSourceKind === 'community' && activeTrackId
      ? `community:${activeTrackId}`
      : activeSourceKind === 'user_saved' && activeTrackId
      ? `personal:${activeTrackId}`
      : 'session';

  const activeCommunityTrack =
    activeSourceKind === 'community'
      ? communityTracks.find((t) => t.id === activeTrackId) || null
      : null;

  const activePersonalTrack =
    activeSourceKind === 'user_saved'
      ? personalTracks.find((t) => t.id === activeTrackId) || null
      : null;

  const canDeleteActiveCommunity = Boolean(
    activeCommunityTrack &&
      currentUser &&
      (currentUser.role === 'admin' ||
        (currentUser.role === 'contributor' &&
          activeCommunityTrack.authorId === currentUser.id))
  );

  const canPublishCurrent =
    canPublish &&
    (activeSourceKind === 'session_ai' ||
      activeSourceKind === 'session_upload' ||
      activeSourceKind === 'user_saved');

  const handleSelectChange = (val: string) => {
    setShowPublishBox(false);
    setShowReportBox(false);
    setReportDone(false);

    if (val === 'youtube_cc') {
      onSelectYouTubeCC();
    } else if (val.startsWith('community:')) {
      const id = Number(val.split(':')[1]);
      const tr = communityTracks.find((t) => t.id === id);
      if (tr) onSelectCommunityTrack(tr);
    } else if (val.startsWith('personal:')) {
      const id = Number(val.split(':')[1]);
      const tr = personalTracks.find((t) => t.id === id);
      if (tr) onSelectPersonalTrack(tr);
    } else if (val === 'session') {
      onSelectSessionTrack();
    }
  };

  return (
    <div className="p-3 border-b border-[var(--border)] bg-[var(--surface)] space-y-2.5 shrink-0">
      {/* Row 1: Track Switcher Dropdown + AI Merge */}
      <div className="flex flex-wrap sm:flex-nowrap items-stretch gap-2">
        <div className="kt-field flex-1 min-w-0">
          <label htmlFor="subtitle-source-select" className="sr-only">
            Chọn nguồn phụ đề
          </label>
          <select
            id="subtitle-source-select"
            aria-label="Chọn nguồn phụ đề"
            value={selectedValue}
            onChange={(e) => handleSelectChange(e.target.value)}
            className="kt-input text-[12px] pr-8 truncate"
          >
            <option value="youtube_cc">
              Sub gốc YouTube CC (Mặc định{hasRawYouTubeSub ? '' : ' - trống'})
            </option>

            {communityTracks.length > 0 && (
              <optgroup label="Sub Cộng đồng (Admin / CTV duyệt)">
                {communityTracks.map((t) => (
                  <option key={`c-${t.id}`} value={`community:${t.id}`}>
                    [Cộng đồng] {t.title} · {t.authorName} ({t.cueCount} câu)
                  </option>
                ))}
              </optgroup>
            )}

            {personalTracks.length > 0 && (
              <optgroup label="Sub cá nhân đã lưu">
                {personalTracks.map((t) => (
                  <option key={`p-${t.id}`} value={`personal:${t.id}`}>
                    [{t.sourceType === 'ai_merged' ? 'AI' : 'Tệp'}] {t.title} ({t.cueCount} câu)
                  </option>
                ))}
              </optgroup>
            )}

            {sessionTrackTitle &&
              (activeSourceKind === 'session_ai' || activeSourceKind === 'session_upload') && (
                <option value="session">[Phiên hiện tại] {sessionTrackTitle}</option>
              )}
          </select>
        </div>

        <button
          type="button"
          onClick={onRunAiMerge}
          disabled={Boolean(aiMergingStatus)}
          className="kt-btn kt-btn--primary shrink-0"
          title="Dùng Gemini AI gộp các mảnh YouTube CC thành câu hoàn chỉnh và dịch toàn tập"
        >
          {aiMergingStatus ? (
            <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
          ) : (
            <Layers className="w-4 h-4" strokeWidth={1.5} />
          )}
          AI Gộp câu
        </button>
      </div>

      {/* Live AI Progress Status */}
      {aiMergingStatus && (
        <div
          role="status"
          className="kt-notice kt-notice--warn flex items-center gap-2 text-[12px] py-2"
        >
          <Loader2 className="w-4 h-4 animate-spin shrink-0" strokeWidth={1.5} />
          <span>{aiMergingStatus}</span>
        </div>
      )}

      {/* Row 2: Contextual Actions */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          {activeSourceKind !== 'youtube_cc' && (
            <button
              type="button"
              onClick={onToggleEditMode}
              aria-pressed={editMode}
              className={`kt-btn kt-btn--sm ${editMode ? 'kt-btn--primary' : ''}`}
              title="Bật chế độ chỉnh sửa trực tiếp câu thoại hoặc gộp 2 câu liền kề"
            >
              <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
              {editMode ? 'Đang sửa' : 'Sửa / Gộp'}
            </button>
          )}

          {hasUnsavedEdits && (
            <button
              type="button"
              onClick={() => void onSaveEdits()}
              className="kt-btn kt-btn--primary kt-btn--sm"
            >
              <Save className="w-3.5 h-3.5" strokeWidth={1.5} />
              Lưu sửa
            </button>
          )}

          {canPublishCurrent && (
            <button
              type="button"
              onClick={() => {
                setPublishTitle(
                  activeSourceKind === 'session_upload' ||
                    activePersonalTrack?.sourceType === 'uploaded'
                    ? 'Phụ đề .SRT/.VTT chuẩn'
                    : 'AI Gộp câu hoàn chỉnh'
                );
                setShowPublishBox((v) => !v);
              }}
              className="kt-btn kt-btn--sm"
            >
              <Crown className="w-3.5 h-3.5" strokeWidth={1.5} />
              Công khai
            </button>
          )}

          {!canPublish &&
            (activeSourceKind === 'user_saved' ||
              activeSourceKind === 'session_ai' ||
              activeSourceKind === 'session_upload') && (
              <span className="text-[12px] text-[var(--muted)] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                {currentUser
                  ? 'Chỉ lưu tài khoản cá nhân'
                  : 'Đăng nhập để lưu vào tài khoản cá nhân'}
              </span>
            )}
        </div>

        {/* Right: Report / Delete active track */}
        <div className="flex items-center gap-1.5">
          {activeCommunityTrack && currentUser && (
            <button
              type="button"
              onClick={() => setShowReportBox((v) => !v)}
              className="kt-btn kt-btn--ghost kt-btn--sm"
              title="Báo cáo Admin nếu bản sub cộng đồng này bị sai hoặc lệch"
            >
              {reportDone ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[var(--ok)]" strokeWidth={1.5} />
                  Đã báo lỗi
                </>
              ) : (
                <>
                  <Flag className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Báo sai
                </>
              )}
            </button>
          )}

          {canDeleteActiveCommunity && activeCommunityTrack && (
            <button
              type="button"
              onClick={() => void onDeleteCommunityTrack(activeCommunityTrack.id)}
              className="kt-btn kt-btn--danger kt-btn--sm"
              title="Xóa bản sub Cộng đồng này"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              Xóa
            </button>
          )}

          {activePersonalTrack && (
            <button
              type="button"
              onClick={() => void onDeletePersonalTrack(activePersonalTrack.id)}
              className="kt-btn kt-btn--danger kt-btn--sm"
              title="Xóa bản sub cá nhân này"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              Xóa cá nhân
            </button>
          )}
        </div>
      </div>

      {/* Inline Publish Community Form */}
      {showPublishBox && canPublishCurrent && (
        <div className="p-3 rounded-[10px] bg-[var(--bg)] border border-[var(--border-strong)] space-y-2.5">
          <div className="kt-field">
            <label htmlFor="publish-community-title">Tên bản phụ đề cộng đồng</label>
            <input
              id="publish-community-title"
              type="text"
              value={publishTitle}
              onChange={(e) => setPublishTitle(e.target.value)}
              placeholder="Nhập tên bản sub cộng đồng"
              className="kt-input"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPublishBox(false)}
              className="kt-btn kt-btn--ghost kt-btn--sm"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={publishing}
              onClick={async () => {
                setPublishing(true);
                try {
                  await onPublishCommunity(publishTitle.trim() || 'Sub Cộng đồng');
                  setShowPublishBox(false);
                } finally {
                  setPublishing(false);
                }
              }}
              className="kt-btn kt-btn--primary kt-btn--sm"
            >
              {publishing ? 'Đang đăng…' : 'Xác nhận đăng'}
            </button>
          </div>
        </div>
      )}

      {/* Inline Report Form */}
      {showReportBox && activeCommunityTrack && (
        <div className="p-3 rounded-[10px] bg-[var(--bg)] border border-[var(--border-strong)] space-y-2.5">
          <div className="kt-field">
            <label htmlFor="report-community-reason">Mô tả lỗi phụ đề</label>
            <input
              id="report-community-reason"
              type="text"
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Mô tả lỗi phụ đề"
              className="kt-input"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowReportBox(false)}
              className="kt-btn kt-btn--ghost kt-btn--sm"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={async () => {
                await onReportCommunityTrack(activeCommunityTrack.id, reportReason);
                setShowReportBox(false);
                setReportDone(true);
              }}
              className="kt-btn kt-btn--primary kt-btn--sm"
            >
              Gửi báo cáo
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
