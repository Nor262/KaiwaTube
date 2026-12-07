import React, { useEffect, useMemo, useState } from 'react';
import { Heart, Play, RefreshCw, Trash2 } from 'lucide-react';
import { YouTubeSearchPlaylist, YouTubeSearchVideo } from '../types';
import { fetchHomeFeedApi } from '../services/api';
import { useI18n } from '../i18n/I18nContext';
import { LEARN_LANGUAGES, type LearnLang } from '../i18n/languages';
import {
  ToggleFavoritePayload,
  YouTubePlaylistCard,
  YouTubeVideoCard,
  formatViewsCompact,
  handleThumbError,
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

function getHeroThumbnail(video: YouTubeSearchVideo): string {
  if (video.thumbnail) {
    return video.thumbnail.replace('/mqdefault.jpg', '/hqdefault.jpg');
  }
  if (video.videoId) {
    return `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`;
  }
  return '';
}

function estimateProgressPercent(lastTime?: number): number {
  if (!lastTime || lastTime <= 5) return 8;
  return Math.min(92, Math.max(12, Math.round((lastTime / 900) * 100)));
}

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

  const featuredVideo = useMemo(() => (videos.length > 0 ? videos[0] : null), [videos]);
  const gridVideos = useMemo(
    () => (videos.length > 4 ? videos.slice(1) : videos),
    [videos]
  );

  const isFeaturedFavorited = featuredVideo
    ? favoriteKeys.has(`video:${featuredVideo.videoId}`)
    : false;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[var(--bg)] overflow-y-auto">
      {/* Sticky Quiet Category Bar + Learning Language Selector */}
      <div className="sticky top-0 z-20 bg-[var(--header-bg)] backdrop-blur-md border-b border-[var(--border)]">
        <div className="kt-workspace pt-2.5 pb-1.5 flex items-center gap-2 overflow-x-auto no-scrollbar border-b border-[var(--border)]/60">
          <span className="text-[11px] font-medium shrink-0 text-[var(--muted)]">{t('learningLangLabel')}:</span>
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
                className={`px-2.5 py-1 rounded-[8px] text-xs font-medium border transition-colors shrink-0 ${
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
          className="kt-workspace py-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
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
                className="kt-cat-btn shrink-0"
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="kt-workspace py-6 space-y-8">
        {/* Page Heading */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div>
            <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--muted)] block mb-1">
              {LEARN_LANGUAGES[learnLang].nativeName} · {activeCategoryLabel}
            </span>
            <h2 className="m-0">{t('navWatch')}</h2>
          </div>
          {!loading && (
            <span className="text-xs font-mono text-[var(--muted)] tabular-nums">
              {videos.length} VIDEO · {playlists.length} PLAYLIST
            </span>
          )}
        </div>

        {/* Recent Watch History */}
        {recentItems.length > 0 && topic === 'all' && (
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h3 className="m-0">{t('homeRecentTitle')}</h3>
              </div>
              <button type="button" onClick={onClearRecent} className="kt-btn kt-btn--sm">
                <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                {t('homeClearRecent')}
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
            className="kt-notice kt-notice--danger flex flex-wrap items-center justify-between gap-3"
            role="alert"
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => loadTopic(topic, learnLang)}
              className="kt-btn kt-btn--danger kt-btn--sm"
            >
              <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
              Thử lại
            </button>
          </div>
        )}

        {/* Loading Skeletons (static understated blocks) */}
        {loading ? (
          <div className="space-y-10" role="status" aria-label="Đang tải danh sách video">
            <div className="w-full h-[300px] sm:h-[340px] lg:h-[380px] rounded-[16px] kt-skeleton" />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-5 gap-y-7">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="space-y-3">
                  <div className="aspect-video w-full rounded-[12px] kt-skeleton" />
                  <div className="space-y-2">
                    <div className="h-3.5 rounded-[4px] kt-skeleton w-11/12" />
                    <div className="h-3.5 rounded-[4px] kt-skeleton w-7/12" />
                    <div className="h-3 rounded-[4px] kt-skeleton w-5/12" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Cinema Featured Screening Banner */}
            {featuredVideo && (
              <section
                data-testid="home-featured-hero"
                aria-label="Video tiêu điểm"
                className="relative w-full min-h-[300px] sm:min-h-[340px] lg:min-h-[380px] rounded-[16px] overflow-hidden bg-[#0F0F10] border border-[var(--border)] flex items-end"
              >
                <img
                  src={getHeroThumbnail(featuredVideo)}
                  alt=""
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth <= 120 && !img.dataset.heroFallback) {
                      img.dataset.heroFallback = '1';
                      img.src = `https://i.ytimg.com/vi/${featuredVideo.videoId}/hqdefault.jpg`;
                    }
                  }}
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (!img.dataset.heroFallback) {
                      img.dataset.heroFallback = '1';
                      img.src = `https://i.ytimg.com/vi/${featuredVideo.videoId}/hqdefault.jpg`;
                    }
                  }}
                  className="absolute inset-0 w-full h-full object-cover object-center"
                />
                {/* Atmospheric screening vignette blending smoothly into graphite floor */}
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(90deg, rgba(15,15,16,0.92) 0%, rgba(15,15,16,0.70) 50%, rgba(15,15,16,0.18) 100%), linear-gradient(0deg, rgba(15,15,16,0.95) 0%, rgba(15,15,16,0.32) 52%, rgba(15,15,16,0.08) 100%)',
                  }}
                />

                <div className="relative z-10 w-full p-6 sm:p-8 lg:p-10 max-w-2xl space-y-4">
                  <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#A1A1A6]">
                    <span className="text-[#EDEDED] font-medium">Tiêu điểm</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeCategoryLabel}</span>
                    {featuredVideo.duration && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-[#EDEDED]">
                          {featuredVideo.duration}
                        </span>
                      </>
                    )}
                    {formatViewsCompact(featuredVideo.views) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {formatViewsCompact(featuredVideo.views)}
                        </span>
                      </>
                    )}
                  </div>

                  <h1 className="m-0 text-[26px] sm:text-[32px] lg:text-[36px] font-medium tracking-[-0.02em] text-[#EDEDED] leading-[1.18] line-clamp-2">
                    {featuredVideo.title}
                  </h1>

                  <p className="m-0 text-[14px] text-[#A1A1A6] truncate">
                    {featuredVideo.author || 'YouTube'}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => onSelectVideo(featuredVideo)}
                      data-testid="hero-play-btn"
                      className="kt-btn kt-btn--hero bg-[#EDEDED] hover:bg-white text-[#0F0F10] border-transparent shadow-none"
                    >
                      <Play className="w-4 h-4 fill-current" strokeWidth={1.5} />
                      Mở bài học
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onToggleFavorite({
                          itemType: 'video',
                          itemId: featuredVideo.videoId,
                          title: featuredVideo.title,
                          subtitle: featuredVideo.author || 'YouTube',
                          thumbnail:
                            featuredVideo.thumbnail ||
                            `https://i.ytimg.com/vi/${featuredVideo.videoId}/mqdefault.jpg`,
                          meta: {
                            duration: featuredVideo.duration,
                            author: featuredVideo.author,
                          },
                        })
                      }
                      aria-pressed={isFeaturedFavorited}
                      className="kt-btn kt-btn--hero bg-white/10 hover:bg-white/15 border border-white/15 text-[#EDEDED] shadow-none backdrop-blur-sm"
                    >
                      <Heart
                        className={`w-4 h-4 ${isFeaturedFavorited ? 'text-[var(--accent)] fill-current' : ''}`}
                        strokeWidth={1.5}
                      />
                      {isFeaturedFavorited ? 'Đã lưu' : 'Lưu yêu thích'}
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* Continue Watching Rail */}
            {recentItems.length > 0 && topic === 'all' && (
              <section className="space-y-4" aria-label="Tiếp tục xem">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="m-0 text-[18px] font-medium tracking-[-0.01em] text-[var(--text)]">
                    Tiếp tục xem
                  </h2>
                  <button
                    type="button"
                    onClick={onClearRecent}
                    className="kt-btn kt-btn--ghost kt-btn--sm"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Xóa lịch sử
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  {recentItems.slice(0, 4).map((item) => {
                    const progress = estimateProgressPercent(item.lastTime);
                    return (
                      <button
                        key={`${item.listId || ''}-${item.videoId}`}
                        type="button"
                        onClick={() => onOpenRecent(item)}
                        className="group flex flex-col text-left bg-transparent border-0 p-0 cursor-pointer min-w-0"
                      >
                        <div className="relative aspect-video w-full rounded-[10px] bg-[#0F0F10] border border-[var(--border)] overflow-hidden">
                          <img
                            src={
                              item.thumbnail ||
                              `https://i.ytimg.com/vi/${item.videoId}/mqdefault.jpg`
                            }
                            alt={item.title}
                            onError={handleThumbError}
                            className="w-full h-full object-cover transition-opacity duration-150 group-hover:opacity-90"
                          />
                          {item.lastTime && item.lastTime > 5 && (
                            <span className="kt-timecode absolute bottom-2.5 right-2">
                              {Math.floor(item.lastTime / 60)}:
                              {String(Math.floor(item.lastTime % 60)).padStart(2, '0')}
                            </span>
                          )}
                          {/* Signature vermilion playback progress hairline */}
                          <div className="absolute inset-x-0 bottom-0 h-[2px] bg-white/20">
                            <div
                              className="h-full bg-[var(--accent)]"
                              style={{ width: `${progress}%` }}
                            />
                          </div>
                        </div>

                        <div className="pt-2.5 min-w-0 space-y-0.5">
                          <div className="text-[14px] font-medium text-[var(--text)] line-clamp-1">
                            {item.title}
                          </div>
                          <div className="text-[12px] text-[var(--muted)] truncate">
                            {item.author || 'YouTube'}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Main Video Discovery Grid */}
            <section className="space-y-5">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="m-0 text-[18px] font-medium tracking-[-0.01em] text-[var(--text)]">
                  {topic === 'all' ? 'Bài học nổi bật' : activeCategoryLabel}
                </h2>
                <span className="font-mono text-[12px] text-[var(--muted)] tabular-nums">
                  {videos.length} video
                </span>
              </div>

              {gridVideos.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-5 gap-y-7">
                  {gridVideos.map((v) => (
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
                <div className="kt-empty">
                  <p className="m-0 text-[14px] font-medium text-[var(--text)]">
                    Chưa có video nào trong chủ đề này
                  </p>
                  <p className="m-0 text-[13px] text-[var(--muted)]">
                    Chọn chủ đề khác hoặc nhập từ khóa vào thanh tìm kiếm phía trên.
                  </p>
                </div>
              )}
            </section>

            {/* Playlists Shelf */}
            {playlists.length > 0 && (
              <section className="space-y-5 pt-8 border-t border-[var(--border)]">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="m-0 text-[18px] font-medium tracking-[-0.01em] text-[var(--text)]">
                    Chuỗi bài học & Playlist
                  </h2>
                  <span className="font-mono text-[12px] text-[var(--muted)] tabular-nums">
                    {playlists.length} danh sách phát
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-5 gap-y-7">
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
