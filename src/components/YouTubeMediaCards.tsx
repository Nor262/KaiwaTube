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

const handleThumbError = (e: React.SyntheticEvent<HTMLImageElement>) => {
  const img = e.currentTarget;
  if (img.dataset.fallbackApplied) return;
  img.dataset.fallbackApplied = '1';
  if (img.src.includes('hq720.jpg')) {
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
        className="group flex flex-col sm:flex-row gap-4 p-4 bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors"
      >
        <button
          type="button"
          onClick={() => onSelect(video)}
          aria-label={`Mở video ${video.title}`}
          className="relative w-full sm:w-[280px] md:w-[320px] shrink-0 aspect-video bg-[var(--noir)] border border-[var(--border)] overflow-hidden p-0 cursor-pointer text-left"
        >
          <img
            src={thumbUrl}
            alt={video.title}
            onError={handleThumbError}
            className="w-full h-full object-cover"
          />
          {video.duration && (
            <span className="nor-timecode absolute bottom-2 right-2">
              {video.duration}
            </span>
          )}
        </button>

        <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-3">
              <button
                type="button"
                onClick={() => onSelect(video)}
                className="text-left bg-transparent border-0 p-0 cursor-pointer min-w-0 flex-1"
              >
                <div className="font-sans text-[1rem] font-medium text-[var(--text)] line-clamp-2 leading-[1.4] group-hover:underline">
                  {video.title}
                </div>
              </button>
              <button
                type="button"
                onClick={handleHeart}
                aria-label={isFavorited ? `Bỏ yêu thích ${video.title}` : `Lưu yêu thích ${video.title}`}
                aria-pressed={isFavorited}
                title={isFavorited ? 'Bỏ yêu thích' : 'Lưu vào Yêu thích'}
                className={`nor-ghost-btn shrink-0 ${isFavorited ? 'nor-ghost-btn--favorited' : ''}`}
              >
                <Heart className="w-4 h-4" strokeWidth={1.5} fill={isFavorited ? 'currentColor' : 'none'} />
              </button>
            </div>

            <div className="text-xs text-[var(--muted)] flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-[var(--text)]">{authorName}</span>
              {metaParts.map((part, idx) => (
                <React.Fragment key={idx}>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{part}</span>
                </React.Fragment>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => onSelect(video)}
              className="btn"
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
      className="group flex flex-col bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors min-w-0"
    >
      <div className="relative aspect-video w-full bg-[var(--noir)] border-b border-[var(--border)] overflow-hidden">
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
            className="w-full h-full object-cover"
          />
        </button>
        {video.duration && (
          <span className="nor-timecode absolute bottom-2 right-2 pointer-events-none">
            {video.duration}
          </span>
        )}
      </div>

      <div className="flex-1 flex flex-col justify-between gap-3 p-3.5 min-w-0">
        <button
          type="button"
          onClick={() => onSelect(video)}
          className="text-left bg-transparent border-0 p-0 cursor-pointer min-w-0"
        >
          <div className="font-sans text-[0.9375rem] font-medium text-[var(--text)] line-clamp-2 leading-[1.42] group-hover:underline">
            {video.title}
          </div>
        </button>

        <div className="flex items-end justify-between gap-2 pt-2 border-t border-[var(--border)]">
          <div className="min-w-0 flex-1 space-y-0.5 text-xs text-[var(--muted)]">
            <div className="truncate">{authorName}</div>
            {metaParts.length > 0 && (
              <div className="truncate text-[11px] tabular-nums">{metaParts.join(' · ')}</div>
            )}
          </div>
          <button
            type="button"
            onClick={handleHeart}
            aria-label={isFavorited ? `Bỏ yêu thích ${video.title}` : `Lưu yêu thích ${video.title}`}
            aria-pressed={isFavorited}
            title={isFavorited ? 'Bỏ yêu thích' : 'Lưu vào Yêu thích'}
            className={`nor-ghost-btn min-w-[40px] min-h-[40px] -mr-1.5 -mb-1 shrink-0 ${
              isFavorited ? 'nor-ghost-btn--favorited' : ''
            }`}
          >
            <Heart className="w-4 h-4" strokeWidth={1.5} fill={isFavorited ? 'currentColor' : 'none'} />
          </button>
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
        className="group flex flex-col sm:flex-row gap-4 p-4 bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors"
      >
        <button
          type="button"
          onClick={() => onSelect(playlist)}
          aria-label={`Mở playlist ${playlist.title}`}
          className="relative w-full sm:w-[280px] md:w-[320px] shrink-0 aspect-video bg-[var(--noir)] border border-[var(--border)] overflow-hidden p-0 cursor-pointer text-left"
        >
          {thumbUrl ? (
            <img
              src={thumbUrl}
              alt={playlist.title}
              onError={handleThumbError}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[var(--bac)]">
              <ListVideo className="w-8 h-8" strokeWidth={1.5} />
            </div>
          )}
          <div className="absolute inset-y-0 right-0 w-24 bg-[var(--noir)]/90 border-l border-[var(--nga)]/20 flex flex-col items-center justify-center text-[var(--nga)] gap-1">
            <span className="osd text-[var(--nga)]">{playlist.videoCount || '∞'}</span>
            <ListVideo className="w-4 h-4" strokeWidth={1.5} />
            <span className="osd text-[0.875rem] text-[var(--bac)]">PLAYLIST</span>
          </div>
        </button>

        <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-3">
              <button
                type="button"
                onClick={() => onSelect(playlist)}
                className="text-left bg-transparent border-0 p-0 cursor-pointer min-w-0 flex-1"
              >
                <span className="osd block text-sm mb-1">DANH SÁCH PHÁT</span>
                <div className="font-sans text-[1rem] font-medium text-[var(--text)] line-clamp-2 leading-[1.4] group-hover:underline">
                  {playlist.title}
                </div>
              </button>
              <button
                type="button"
                onClick={handleHeart}
                aria-label={isFavorited ? `Bỏ lưu playlist ${playlist.title}` : `Lưu playlist ${playlist.title}`}
                aria-pressed={isFavorited}
                title={isFavorited ? 'Bỏ lưu' : 'Lưu Playlist'}
                className={`nor-ghost-btn shrink-0 ${isFavorited ? 'nor-ghost-btn--favorited' : ''}`}
              >
                <Heart className="w-4 h-4" strokeWidth={1.5} fill={isFavorited ? 'currentColor' : 'none'} />
              </button>
            </div>

            <div className="text-xs text-[var(--muted)]">
              {authorName} · {playlist.videoCount || 'Nhiều'} video
            </div>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => onSelect(playlist)}
              className="btn"
            >
              <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
              Mở toàn bộ playlist
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      data-testid={`yt-playlist-card-${playlist.listId}`}
      className="group flex flex-col bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors min-w-0"
    >
      <div className="relative aspect-video w-full bg-[var(--noir)] border-b border-[var(--border)] overflow-hidden">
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
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[var(--bac)]">
              <ListVideo className="w-8 h-8" strokeWidth={1.5} />
            </div>
          )}
        </button>

        <div className="absolute inset-y-0 right-0 w-20 bg-[var(--noir)]/90 border-l border-[var(--nga)]/20 flex flex-col items-center justify-center text-[var(--nga)] gap-1 pointer-events-none">
          <ListVideo className="w-4 h-4" strokeWidth={1.5} />
          <span className="osd text-[0.95rem] text-[var(--nga)]">
            {playlist.videoCount || '∞'} VID
          </span>
        </div>
      </div>

      <div className="flex-1 flex flex-col justify-between gap-3 p-3.5 min-w-0">
        <button
          type="button"
          onClick={() => onSelect(playlist)}
          className="text-left bg-transparent border-0 p-0 cursor-pointer min-w-0"
        >
          <span className="osd block text-sm mb-1">PLAYLIST</span>
          <div className="font-sans text-[0.9375rem] font-medium text-[var(--text)] line-clamp-2 leading-[1.42] group-hover:underline">
            {playlist.title}
          </div>
        </button>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
          <div className="text-xs text-[var(--muted)] truncate flex-1">{authorName}</div>
          <button
            type="button"
            onClick={handleHeart}
            aria-label={isFavorited ? `Bỏ lưu playlist ${playlist.title}` : `Lưu playlist ${playlist.title}`}
            aria-pressed={isFavorited}
            title={isFavorited ? 'Bỏ lưu' : 'Lưu Playlist'}
            className={`nor-ghost-btn min-w-[40px] min-h-[40px] -mr-1.5 -my-1 shrink-0 ${
              isFavorited ? 'nor-ghost-btn--favorited' : ''
            }`}
          >
            <Heart className="w-4 h-4" strokeWidth={1.5} fill={isFavorited ? 'currentColor' : 'none'} />
          </button>
        </div>
      </div>
    </article>
  );
};
