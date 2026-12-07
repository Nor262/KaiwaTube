import React, { useEffect, useState } from 'react';
import { ArrowLeft, Loader2, Search } from 'lucide-react';
import { YouTubeSearchPlaylist, YouTubeSearchVideo } from '../types';
import { searchYouTubeApi } from '../services/api';
import {
  ToggleFavoritePayload,
  YouTubePlaylistCard,
  YouTubeVideoCard,
} from './YouTubeMediaCards';

interface YouTubeSearchViewProps {
  query: string;
  onQuerySelect: (q: string) => void;
  onSelectVideo: (video: YouTubeSearchVideo) => void;
  onSelectPlaylist: (playlist: YouTubeSearchPlaylist) => void;
  favoriteKeys: Set<string>;
  onToggleFavorite: (item: ToggleFavoritePayload) => void;
  onBackHome: () => void;
}

const SUGGESTIONS = [
  'Nihongo no Mori N3',
  'Japanese anime with Japanese subtitles',
  'Mushoku Tensei ep 1',
  'Vlog in Japanese subtitles',
  'NHK Easy News Japanese',
  'Doraemon Japanese',
];

export const YouTubeSearchView: React.FC<YouTubeSearchViewProps> = ({
  query,
  onQuerySelect,
  onSelectVideo,
  onSelectPlaylist,
  favoriteKeys,
  onToggleFavorite,
  onBackHome,
}) => {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [videos, setVideos] = useState<YouTubeSearchVideo[]>([]);
  const [playlists, setPlaylists] = useState<YouTubeSearchPlaylist[]>([]);
  const [tab, setTab] = useState<'all' | 'videos' | 'playlists'>('all');

  useEffect(() => {
    const clean = query.trim();
    if (!clean) {
      setVideos([]);
      setPlaylists([]);
      setErrorMsg('');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setErrorMsg('');
    searchYouTubeApi(clean)
      .then((res) => {
        if (cancelled) return;
        setVideos(res.videos || []);
        setPlaylists(res.playlists || []);
      })
      .catch((err: any) => {
        if (cancelled) return;
        setErrorMsg(err?.message || 'Chưa tìm được trên YouTube. Thử lại sau ít phút.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [query]);

  const showPlaylists =
    (tab === 'all' || tab === 'playlists') && playlists.length > 0;
  const showVideos = (tab === 'all' || tab === 'videos') && videos.length > 0;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[var(--bg)] overflow-y-auto">
      <div className="kt-workspace py-6 sm:py-8 space-y-6 pb-16">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div className="space-y-1">
            <h1 className="m-0 text-[20px] sm:text-[22px] font-medium tracking-[-0.015em] text-[var(--text)]">
              {query.trim() ? `Kết quả cho “${query}”` : 'Tìm video và danh sách phát'}
            </h1>
            <p className="m-0 text-[13px] text-[var(--muted)]">
              Tìm trực tiếp trên YouTube hoặc dán đường dẫn video để mở phòng học.
            </p>
          </div>
          <button type="button" onClick={onBackHome} className="kt-btn kt-btn--ghost">
            <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
            Trang chủ
          </button>
        </div>

        {query.trim() && (
          <div className="kt-tabs" role="tablist" aria-label="Bộ lọc kết quả tìm kiếm">
            {(
              [
                ['all', `Tất cả (${videos.length + playlists.length})`],
                ['videos', `Video (${videos.length})`],
                ['playlists', `Playlist (${playlists.length})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className="kt-tab"
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {!query.trim() && (
          <div className="kt-empty py-12">
            <Search className="w-6 h-6 text-[var(--muted)]" strokeWidth={1.5} />
            <h2 className="m-0 text-[16px] font-medium text-[var(--text)]">
              Tìm chủ đề luyện nghe
            </h2>
            <p className="m-0 text-[13px] text-[var(--muted)] max-w-md">
              Nhập từ khóa hoặc dán liên kết YouTube vào ô tìm kiếm phía trên, hoặc chọn nhanh một gợi ý bên dưới.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-3 max-w-2xl">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onQuerySelect(s)}
                  className="kt-btn kt-btn--sm"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="kt-notice kt-notice--danger" role="alert">
            {errorMsg}
          </div>
        )}

        {loading && (
          <div className="flex items-center gap-2.5 py-8 text-[13px] text-[var(--muted)]" role="status">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--text-secondary)]" strokeWidth={1.5} />
            <span>Đang tìm kiếm trên YouTube…</span>
          </div>
        )}

        {!loading && query.trim() && !showPlaylists && !showVideos && !errorMsg && (
          <div className="kt-empty">
            <p className="m-0 text-[15px] font-medium text-[var(--text)]">Không có kết quả phù hợp</p>
            <p className="m-0 text-[13px] text-[var(--muted)]">
              Chưa tìm thấy video hoặc playlist nào cho “{query}”. Hãy thử từ khóa khác.
            </p>
          </div>
        )}

        {!loading && showPlaylists && (
          <section className="space-y-3">
            <h2 className="m-0 text-[16px] font-medium text-[var(--text)]">
              Danh sách phát ({playlists.length})
            </h2>
            <div className="space-y-2">
              {playlists.map((pl) => (
                <YouTubePlaylistCard
                  key={pl.listId}
                  playlist={pl}
                  variant="row"
                  isFavorited={favoriteKeys.has(`playlist:${pl.listId}`)}
                  onSelect={onSelectPlaylist}
                  onToggleFavorite={onToggleFavorite}
                />
              ))}
            </div>
          </section>
        )}

        {!loading && showVideos && (
          <section className="space-y-3">
            <h2 className="m-0 text-[16px] font-medium text-[var(--text)]">
              Video ({videos.length})
            </h2>
            <div className="space-y-2">
              {videos.map((v) => (
                <YouTubeVideoCard
                  key={v.videoId}
                  video={v}
                  variant="row"
                  isFavorited={favoriteKeys.has(`video:${v.videoId}`)}
                  onSelect={onSelectVideo}
                  onToggleFavorite={onToggleFavorite}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
