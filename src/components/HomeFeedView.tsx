import React, { useEffect, useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import { YouTubeSearchPlaylist, YouTubeSearchVideo } from '../types';
import { fetchHomeFeedApi } from '../services/api';
import { useI18n } from '../i18n/I18nContext';
import { LEARN_LANGUAGES, type LearnLang } from '../i18n/languages';
import {
  ToggleFavoritePayload,
  YouTubePlaylistCard,
  YouTubeVideoCard,
} from './YouTubeMediaCards';

export interface RecentWatchItem {
  videoId: string;
  listId?: string;
  title: string;
  author?: string;
  thumbnail: string;
  lastTime?: number;
  updatedAt: number;
}

interface HomeFeedViewProps {
  onSelectVideo: (video: YouTubeSearchVideo) => void;
  onSelectPlaylist: (playlist: YouTubeSearchPlaylist) => void;
  onOpenRecent: (item: RecentWatchItem) => void;
  recentItems: RecentWatchItem[];
  onClearRecent: () => void;
  favoriteKeys: Set<string>;
  onToggleFavorite: (payload: ToggleFavoritePayload) => void;
}

const DEFAULT_CATEGORIES = [
  { id: 'all', label: 'Tất cả' },
  { id: 'anime', label: 'Anime học tiếng Nhật' },
  { id: 'jlpt_n5_n4', label: 'JLPT N5 – N4' },
  { id: 'jlpt_n3_n1', label: 'JLPT N3 – N1' },
  { id: 'vlog', label: 'Vlog & Đời sống Nhật' },
  { id: 'news', label: 'Tin tức & Nghe hiểu' },
  { id: 'music', label: 'Âm nhạc Nhật' },
];

export const HomeFeedView: React.FC<HomeFeedViewProps> = ({
  onSelectVideo,
  onSelectPlaylist,
  onOpenRecent,
  recentItems,
  onClearRecent,
  favoriteKeys,
  onToggleFavorite,
}) => {
  const { learnLang, setLearnLang, t } = useI18n();
  const [topic, setTopic] = useState('all');
  const [categories, setCategories] = useState(DEFAULT_CATEGORIES);
  const [videos, setVideos] = useState<YouTubeSearchVideo[]>([]);
  const [playlists, setPlaylists] = useState<YouTubeSearchPlaylist[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const loadTopic = async (targetTopic: string, targetLearnLang: LearnLang) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await fetchHomeFeedApi(targetTopic, targetLearnLang);
      if (Array.isArray(data.categories) && data.categories.length > 0) {
        setCategories(data.categories);
      }
      setVideos(data.videos || []);
      setPlaylists(data.playlists || []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Chưa tải được bảng tin YouTube. Kiểm tra mạng rồi thử lại.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTopic(topic, learnLang);
  }, [topic, learnLang]);

  const handleSelectLearnLang = (nextLang: LearnLang) => {
    setLearnLang(nextLang);
    setTopic('all');
  };

  const activeCategoryLabel =
    categories.find((c) => c.id === topic)?.label || 'Tất cả';

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[var(--bg)] overflow-y-auto">
      {/* Sticky Minimal Nor Filter Tab Bar */}
      <div className="sticky top-0 z-20 bg-[var(--bg)] border-b border-[var(--border)]">
        <div className="nor-workspace flex items-center gap-3 pt-2.5 pb-1.5 overflow-x-auto no-scrollbar border-b border-[var(--border)]/60">
          <span className="osd text-[10px] shrink-0 text-[var(--muted)]">{t('learningLangLabel')}:</span>
          {(['ja', 'en', 'ko', 'zh'] as LearnLang[]).map((code) => {
            const meta = LEARN_LANGUAGES[code];
            const active = learnLang === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => handleSelectLearnLang(code)}
                data-testid={`home-lang-${code}`}
                aria-pressed={active}
                className={`px-2.5 py-1 text-xs font-medium border transition-colors shrink-0 ${
                  active
                    ? 'bg-[var(--text)] text-[var(--bg)] border-[var(--text)]'
                    : 'bg-transparent text-[var(--muted)] border-[var(--border)] hover:text-[var(--text)]'
                }`}
              >
                {meta.shortLabel} · {meta.nativeName}
              </button>
            );
          })}
        </div>
        <div
          className="nor-workspace flex items-center gap-6 overflow-x-auto no-scrollbar"
          role="group"
          aria-label={t('learningLangLabel')}
        >
          {categories.map((cat) => {
            const active = topic === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setTopic(cat.id)}
                data-testid={`home-chip-${cat.id}`}
                aria-pressed={active}
                className="nor-filter-tab shrink-0"
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="nor-workspace py-6 space-y-8">
        {/* Page Heading */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div>
            <span className="osd rec block mb-1">
              {LEARN_LANGUAGES[learnLang].nativeName} · {activeCategoryLabel}
            </span>
            <h2 className="m-0">{t('navWatch')}</h2>
          </div>
          {!loading && (
            <span className="osd tabular-nums">
              {videos.length} VIDEO · {playlists.length} PLAYLIST
            </span>
          )}
        </div>

        {/* Recent Watch History */}
        {recentItems.length > 0 && topic === 'all' && (
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <span className="osd block">TAPE GẦN ĐÂY</span>
                <h3 className="m-0">Tiếp tục xem</h3>
              </div>
              <button type="button" onClick={onClearRecent} className="btn">
                <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                Xóa lịch sử
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {recentItems.slice(0, 4).map((item) => (
                <button
                  key={`${item.listId || ''}-${item.videoId}`}
                  type="button"
                  onClick={() => onOpenRecent(item)}
                  className="flex items-center gap-3 p-3 bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-strong)] text-left transition-colors cursor-pointer min-w-0"
                >
                  <img
                    src={item.thumbnail || `https://i.ytimg.com/vi/${item.videoId}/mqdefault.jpg`}
                    alt={item.title}
                    className="w-24 aspect-video object-cover shrink-0 bg-[var(--noir)] border border-[var(--border)]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-sans text-sm font-medium text-[var(--text)] line-clamp-2 leading-snug">
                      {item.title}
                    </div>
                    <div className="text-xs text-[var(--muted)] mt-1 truncate tabular-nums">
                      {item.author || 'YouTube'}
                      {item.lastTime && item.lastTime > 5
                        ? ` · ${Math.floor(item.lastTime / 60)}:${String(
                            Math.floor(item.lastTime % 60)
                          ).padStart(2, '0')}`
                        : ''}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {errorMsg && (
          <div
            className="notice notice--danger flex flex-wrap items-center justify-between gap-3"
            role="alert"
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => loadTopic(topic, learnLang)}
              className="btn btn--danger"
            >
              <RefreshCw className="w-4 h-4" strokeWidth={1.5} />
              Thử lại
            </button>
          </div>
        )}

        {/* Loading State */}
        {loading ? (
          <div className="space-y-4">
            <p className="osd" role="status">
              Đang tải danh sách video…
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div
                  key={idx}
                  className="bg-[var(--surface)] border border-[var(--border)]"
                >
                  <div className="aspect-video w-full bg-[var(--bg)] border-b border-[var(--border)]" />
                  <div className="p-3.5 space-y-2">
                    <div className="h-4 bg-[var(--bg)] w-11/12" />
                    <div className="h-4 bg-[var(--bg)] w-7/12" />
                    <div className="h-3 bg-[var(--bg)] w-5/12 mt-3" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Main Video Grid */}
            <section className="space-y-4">
              {videos.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                  {videos.map((v) => (
                    <YouTubeVideoCard
                      key={v.videoId}
                      video={v}
                      variant="grid"
                      isFavorited={favoriteKeys.has(`video:${v.videoId}`)}
                      onSelect={onSelectVideo}
                      onToggleFavorite={onToggleFavorite}
                    />
                  ))}
                </div>
              ) : (
                <div className="empty">
                  <span className="osd">Chưa có băng nào</span>
                  <p>Chưa có video nào trong chủ đề này. Chọn chủ đề khác hoặc tìm kiếm ở thanh trên.</p>
                </div>
              )}
            </section>

            {/* Playlists Shelf */}
            {playlists.length > 0 && (
              <section className="space-y-4 pt-6 border-t border-[var(--border)]">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <span className="osd block">DANH SÁCH PHÁT</span>
                    <h3 className="m-0">Playlist YouTube ({playlists.length})</h3>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                  {playlists.map((pl) => (
                    <YouTubePlaylistCard
                      key={pl.listId}
                      playlist={pl}
                      variant="grid"
                      isFavorited={favoriteKeys.has(`playlist:${pl.listId}`)}
                      onSelect={onSelectPlaylist}
                      onToggleFavorite={onToggleFavorite}
                    />
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};
