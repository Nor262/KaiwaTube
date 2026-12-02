import React, { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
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
      <div className="nor-workspace py-6 space-y-6">
        {/* Top Row: Title & Back */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div>
            <span className="osd block mb-1">TÌM KIẾM YOUTUBE</span>
            <h2 className="m-0">
              {query.trim() ? `Kết quả cho “${query}”` : 'Tìm video và danh sách phát'}
            </h2>
          </div>
          <button type="button" onClick={onBackHome} className="btn">
            <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
            Trang chủ
          </button>
        </div>

        {/* Filter Tabs */}
        {query.trim() && (
          <div className="tabs" role="tablist" aria-label="Bộ lọc kết quả tìm kiếm">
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
                className="tab"
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {!query.trim() && (
          <div className="empty">
            <span className="osd">Chưa có từ khóa</span>
            <p>
              Nhập từ khóa hoặc dán trực tiếp liên kết YouTube vào ô tìm kiếm ở thanh đầu trang, hoặc chọn gợi ý bên dưới.
            </p>
            <div className="row justify-center pt-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onQuerySelect(s)}
                  className="nor-chip"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="notice notice--danger" role="alert">
            {errorMsg}
          </div>
        )}

        {loading && (
          <p className="osd py-8" role="status">
            Đang tìm trên YouTube…
          </p>
        )}

        {!loading && query.trim() && !showPlaylists && !showVideos && !errorMsg && (
          <div className="empty">
            <span className="osd">Không có kết quả</span>
            <p>Chưa tìm thấy video hoặc playlist nào cho “{query}”. Thử từ khóa khác.</p>
          </div>
        )}

        {/* Playlists Section */}
        {!loading && showPlaylists && (
          <section className="space-y-4">
            <div>
              <span className="osd block">DANH SÁCH PHÁT</span>
              <h3 className="m-0">Playlist YouTube ({playlists.length})</h3>
            </div>
            <div className="stack">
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

        {!loading && showPlaylists && showVideos && (
          <hr className="border-0 border-t border-[var(--border)] m-0" />
        )}

        {/* Videos List */}
        {!loading && showVideos && (
          <section className="space-y-4">
            <div>
              <span className="osd block">VIDEO</span>
              <h3 className="m-0">Video học tiếng Nhật ({videos.length})</h3>
            </div>
            <div className="stack">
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
