import React from 'react';
import { Heart, ListVideo, Play } from 'lucide-react';
import { FavoriteItemType, YouTubeSearchPlaylist, YouTubeSearchVideo } from '../types';

export interface ToggleFavoritePayload {
  itemType: FavoriteItemType;
  itemId: string;
  title: string;
  subtitle?: string;
  thumbnail?: string;
  meta?: Record<string, any>;
}

export function formatViewsCompact(views?: number): string {
  if (!views || views <= 0) return '';
  if (views >= 1_000_000) return `${(views / 1_000_000).toFixed(1).replace(/\.0$/, '')}M lượt xem`;
  if (views >= 1_000) return `${Math.round(views / 1_000)}K lượt xem`;
  return `${views} lượt xem`;
}

export const handleThumbError = (e: React.SyntheticEvent<HTMLImageElement>) => {
  const img = e.currentTarget;
  const stage = Number(img.dataset.fallbackStage || '0');
  if (stage >= 2) return;
  img.dataset.fallbackStage = String(stage + 1);
  if (img.src.includes('maxresdefault.jpg')) {
    img.src = img.src.replace('maxresdefault.jpg', 'hqdefault.jpg');
  } else if (img.src.includes('hq720.jpg')) {
    img.src = img.src.replace('hq720.jpg', 'hqdefault.jpg');
  } else if (img.src.includes('hqdefault.jpg')) {
    img.src = img.src.replace('hqdefault.jpg', 'mqdefault.jpg');
  }
};

export const YouTubeVideoCard: React.FC<{
  video: YouTubeSearchVideo;
  variant?: 'grid' | 'row';
  isFavorited: boolean;
  onSelect: (video: YouTubeSearchVideo) => void;
  onToggleFavorite: (payload: ToggleFavoritePayload) => void;
}> = ({ video, variant = 'grid', isFavorited, onSelect, onToggleFavorite }) => {
  const metaParts = [formatViewsCompact(video.views), video.ago || ''].filter(Boolean);
  const thumbUrl = video.thumbnail || `https://i.ytimg.com/vi/${video.videoId}/mqdefault.jpg`;
  const authorName = video.author || 'YouTube';

  const handleHeart = (e: React.MouseEvent) => {
    e.stopPropagation();
    onToggleFavorite({
      itemType: 'video',
      itemId: video.videoId,
      title: video.title,
      subtitle: authorName,
      thumbnail: thumbUrl,
      meta: { duration: video.duration, author: video.author },
    });
  };

  if (variant === 'row') {
    return (
      <article
        data-testid={`yt-video-card-${video.videoId}`}
        className="group flex flex-col sm:flex-row gap-4 p-3 rounded-[12px] border border-transparent hover:bg-[var(--surface)] hover:border-[var(--border)] transition-colors duration-150"
      >
        <button
          type="button"
          onClick={() => onSelect(video)}
          aria-label={`Mở video ${video.title}`}
          className="relative w-full sm:w-[280px] md:w-[320px] shrink-0 aspect-video rounded-[10px] bg-[#0F0F10] border border-[var(--border)] overflow-hidden p-0 cursor-pointer text-left"
        >
          <img
            src={thumbUrl}
            alt={video.title}
            onError={handleThumbError}
            className="w-full h-full object-cover transition-opacity duration-150 group-hover:opacity-90"
          />
          {video.duration && (
            <span className="kt-timecode absolute bottom-2 right-2">
              {video.duration}
            </span>
          )}
        </button>

        <div className="flex-1 min-w-0 flex flex-col justify-between gap-3 py-0.5">
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-3">
              <button
                type="button"
                onClick={() => onSelect(video)}
                className="text-left bg-transparent border-0 p-0 cursor-pointer min-w-0 flex-1"
              >
                <h4 className="m-0 text-[15px] font-medium text-[var(--text)] line-clamp-2 leading-[1.4]">
                  {video.title}
                </h4>
              </button>
              <button
                type="button"
                onClick={handleHeart}
                aria-label={isFavorited ? `Bỏ yêu thích ${video.title}` : `Lưu yêu thích ${video.title}`}
                aria-pressed={isFavorited}
                title={isFavorited ? 'Bỏ yêu thích' : 'Lưu vào Yêu thích'}
                className={`kt-icon-btn kt-icon-btn--ghost shrink-0 ${
                  isFavorited ? 'text-[var(--accent)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <Heart className="w-4 h-4" strokeWidth={1.5} fill={isFavorited ? 'currentColor' : 'none'} />
              </button>
            </div>

            <div className="text-[12px] text-[var(--muted)] flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-[var(--text-secondary)]">{authorName}</span>
              {metaParts.map((part, idx) => (
                <React.Fragment key={idx}>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{part}</span>
                </React.Fragment>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onSelect(video)}
              className="kt-btn kt-btn--sm"
            >
              <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
              Mở bài học
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      data-testid={`yt-video-card-${video.videoId}`}
      className="group flex flex-col min-w-0"
    >
      <div className="relative aspect-video w-full rounded-[12px] bg-[#0F0F10] border border-[var(--border)] overflow-hidden">
        <button
          type="button"
          onClick={() => onSelect(video)}
          aria-label={`Mở video ${video.title}`}
          className="block w-full h-full p-0 border-0 bg-transparent cursor-pointer"
        >
          <img
            src={thumbUrl}
            alt={video.title}
            onError={handleThumbError}
            className="w-full h-full object-cover transition-opacity duration-150 group-hover:opacity-90"
          />
        </button>

        <button
          type="button"
          onClick={handleHeart}
          aria-label={isFavorited ? `Bỏ yêu thích ${video.title}` : `Lưu yêu thích ${video.title}`}
          aria-pressed={isFavorited}
          title={isFavorited ? 'Bỏ yêu thích' : 'Lưu vào Yêu thích'}
          className={`absolute top-2 right-2 w-8 h-8 rounded-[8px] flex items-center justify-center border border-white/10 cursor-pointer transition-opacity duration-150 ${
            isFavorited
              ? 'bg-[#0F0F10]/85 text-[var(--accent)] opacity-100'
              : 'bg-[#0F0F10]/75 text-[#EDEDED]/90 hover:bg-[#0F0F10]/90 opacity-0 group-hover:opacity-100 focus:opacity-100'
          }`}
        >
          <Heart className="w-4 h-4" strokeWidth={1.5} fill={isFavorited ? 'currentColor' : 'none'} />
        </button>

        {video.duration && (
          <span className="kt-timecode absolute bottom-2 right-2 pointer-events-none">
            {video.duration}
          </span>
        )}
      </div>

      <div className="pt-3 flex flex-col gap-1 min-w-0">
        <button
          type="button"
          onClick={() => onSelect(video)}
          className="text-left bg-transparent border-0 p-0 cursor-pointer min-w-0"
        >
          <h4 className="m-0 text-[14px] font-medium text-[var(--text)] line-clamp-2 leading-[1.4]">
            {video.title}
          </h4>
        </button>

        <div className="text-[12px] text-[var(--muted)] space-y-0.5 pt-0.5">
          <div className="truncate text-[var(--text-secondary)]">{authorName}</div>
          {metaParts.length > 0 && (
            <div className="truncate tabular-nums">{metaParts.join(' · ')}</div>
          )}
        </div>
      </div>
    </article>
  );
};

export const YouTubePlaylistCard: React.FC<{
  playlist: YouTubeSearchPlaylist;
  variant?: 'grid' | 'row';
  isFavorited: boolean;
  onSelect: (playlist: YouTubeSearchPlaylist) => void;
  onToggleFavorite: (payload: ToggleFavoritePayload) => void;
}> = ({ playlist, variant = 'grid', isFavorited, onSelect, onToggleFavorite }) => {
  const thumbUrl = playlist.thumbnail || '';
  const authorName = playlist.author || 'YouTube Playlist';

  const handleHeart = (e: React.MouseEvent) => {
    e.stopPropagation();
    onToggleFavorite({
      itemType: 'playlist',
      itemId: playlist.listId,
      title: playlist.title,
      subtitle: `${playlist.videoCount || '?'} video · ${authorName}`,
      thumbnail: thumbUrl,
      meta: { videoCount: playlist.videoCount, author: playlist.author },
    });
  };

  if (variant === 'row') {
    return (
      <article
        data-testid={`yt-playlist-card-${playlist.listId}`}
        className="group flex flex-col sm:flex-row gap-4 p-3 rounded-[12px] border border-transparent hover:bg-[var(--surface)] hover:border-[var(--border)] transition-colors duration-150"
      >
        <button
          type="button"
          onClick={() => onSelect(playlist)}
          aria-label={`Mở playlist ${playlist.title}`}
          className="relative w-full sm:w-[280px] md:w-[320px] shrink-0 aspect-video rounded-[10px] bg-[#0F0F10] border border-[var(--border)] overflow-hidden p-0 cursor-pointer text-left"
        >
          {thumbUrl ? (
            <img
              src={thumbUrl}
              alt={playlist.title}
              onError={handleThumbError}
              className="w-full h-full object-cover transition-opacity duration-150 group-hover:opacity-90"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[#EDEDED]/50">
              <ListVideo className="w-6 h-6" strokeWidth={1.5} />
            </div>
          )}
          <div className="absolute inset-y-0 right-0 w-24 bg-[#0F0F10]/82 backdrop-blur-sm flex flex-col items-center justify-center text-[#EDEDED] gap-1">
            <span className="font-mono text-[13px] font-medium tabular-nums">
              {playlist.videoCount || '∞'}
            </span>
            <ListVideo className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
            <span className="text-[11px] text-[#A1A1A6]">Playlist</span>
          </div>
        </button>

        <div className="flex-1 min-w-0 flex flex-col justify-between gap-3 py-0.5">
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-3">
              <button
                type="button"
                onClick={() => onSelect(playlist)}
                className="text-left bg-transparent border-0 p-0 cursor-pointer min-w-0 flex-1"
              >
                <div className="text-[12px] text-[var(--muted)] mb-0.5">
                  Danh sách phát
                </div>
                <h4 className="m-0 text-[15px] font-medium text-[var(--text)] line-clamp-2 leading-[1.4]">
                  {playlist.title}
                </h4>
              </button>
              <button
                type="button"
                onClick={handleHeart}
                aria-label={isFavorited ? `Bỏ lưu playlist ${playlist.title}` : `Lưu playlist ${playlist.title}`}
                aria-pressed={isFavorited}
                title={isFavorited ? 'Bỏ lưu' : 'Lưu Playlist'}
                className={`kt-icon-btn kt-icon-btn--ghost shrink-0 ${
                  isFavorited ? 'text-[var(--accent)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <Heart className="w-4 h-4" strokeWidth={1.5} fill={isFavorited ? 'currentColor' : 'none'} />
              </button>
            </div>

            <div className="text-[12px] text-[var(--muted)]">
              <span className="text-[var(--text-secondary)]">{authorName}</span> ·{' '}
              <span className="tabular-nums">{playlist.videoCount || 'Nhiều'} video</span>
            </div>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => onSelect(playlist)}
              className="kt-btn kt-btn--sm"
            >
              <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
              Mở playlist
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      data-testid={`yt-playlist-card-${playlist.listId}`}
      className="group flex flex-col min-w-0"
    >
      <div className="mx-3 h-1 rounded-t-[6px] bg-[var(--border-strong)]/40" aria-hidden="true" />
      <div className="relative aspect-video w-full rounded-[12px] bg-[#0F0F10] border border-[var(--border)] overflow-hidden">
        <button
          type="button"
          onClick={() => onSelect(playlist)}
          aria-label={`Mở playlist ${playlist.title}`}
          className="block w-full h-full p-0 border-0 bg-transparent cursor-pointer"
        >
          {thumbUrl ? (
            <img
              src={thumbUrl}
              alt={playlist.title}
              onError={handleThumbError}
              className="w-full h-full object-cover transition-opacity duration-150 group-hover:opacity-90"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[#EDEDED]/50">
              <ListVideo className="w-6 h-6" strokeWidth={1.5} />
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={handleHeart}
          aria-label={isFavorited ? `Bỏ lưu playlist ${playlist.title}` : `Lưu playlist ${playlist.title}`}
          aria-pressed={isFavorited}
          title={isFavorited ? 'Bỏ lưu' : 'Lưu Playlist'}
          className={`absolute top-2 left-2 w-8 h-8 rounded-[8px] flex items-center justify-center border border-white/10 cursor-pointer transition-opacity duration-150 ${
            isFavorited
              ? 'bg-[#0F0F10]/85 text-[var(--accent)] opacity-100'
              : 'bg-[#0F0F10]/75 text-[#EDEDED]/90 hover:bg-[#0F0F10]/90 opacity-0 group-hover:opacity-100 focus:opacity-100'
          }`}
        >
          <Heart className="w-4 h-4" strokeWidth={1.5} fill={isFavorited ? 'currentColor' : 'none'} />
        </button>

        <div className="absolute inset-y-0 right-0 w-20 bg-[#0F0F10]/82 backdrop-blur-sm flex flex-col items-center justify-center text-[#EDEDED] gap-1 pointer-events-none">
          <ListVideo className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
          <span className="font-mono text-[12px] font-medium tabular-nums">
            {playlist.videoCount || '∞'} tập
          </span>
        </div>
      </div>

      <div className="pt-3 flex flex-col gap-1 min-w-0">
        <button
          type="button"
          onClick={() => onSelect(playlist)}
          className="text-left bg-transparent border-0 p-0 cursor-pointer min-w-0"
        >
          <h4 className="m-0 text-[14px] font-medium text-[var(--text)] line-clamp-2 leading-[1.4]">
            {playlist.title}
          </h4>
        </button>

        <div className="text-[12px] text-[var(--muted)] truncate">
          {authorName}
        </div>
      </div>
    </article>
  );
};
