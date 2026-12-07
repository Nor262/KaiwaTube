import React, { useState } from 'react';
import { ArrowLeft, Heart, Trash2 } from 'lucide-react';
import { FavoriteItem, FavoriteItemType, User } from '../types';

interface FavoritesViewProps {
  currentUser: User | null;
  favorites: FavoriteItem[];
  onOpenFavorite: (item: FavoriteItem) => void;
  onDeleteFavorite: (itemType: FavoriteItemType, itemId: string) => void;
  onOpenAuthModal: () => void;
  onBackToPlayer: () => void;
}

export const FavoritesView: React.FC<FavoritesViewProps> = ({
  currentUser,
  favorites,
  onOpenFavorite,
  onDeleteFavorite,
  onOpenAuthModal,
  onBackToPlayer,
}) => {
  const [filter, setFilter] = useState<'all' | FavoriteItemType>('all');

  const filtered =
    filter === 'all' ? favorites : favorites.filter((f) => f.itemType === filter);

  const badgeLabel = (type: FavoriteItemType) => {
    if (type === 'playlist') return 'Playlist';
    if (type === 'anime') return 'Anime';
    return 'Video';
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[var(--bg)] overflow-y-auto">
      <div className="kt-workspace py-6 sm:py-8 space-y-6 pb-16">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div className="space-y-1">
            <h1 className="m-0 text-[20px] sm:text-[22px] font-medium tracking-[-0.015em] text-[var(--text)]">
              Yêu thích
            </h1>
            <p className="m-0 text-[13px] text-[var(--muted)]">
              Các video, danh sách phát và anime bạn đã lưu để luyện nghe lại.
            </p>
          </div>
          <button type="button" onClick={onBackToPlayer} className="kt-btn kt-btn--ghost">
            <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
            Trang chủ
          </button>
        </div>

        {!currentUser ? (
          <div className="kt-empty py-12">
            <Heart className="w-6 h-6 text-[var(--muted)]" strokeWidth={1.5} />
            <h2 className="m-0 text-[16px] font-medium text-[var(--text)]">
              Đăng nhập để đồng bộ mục yêu thích
            </h2>
            <p className="m-0 text-[13px] text-[var(--muted)] max-w-md">
              Mỗi tài khoản lưu riêng danh sách video YouTube, playlist học tiếng Nhật và các bản phụ đề cá nhân.
            </p>
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="kt-btn kt-btn--primary mt-2"
            >
              Đăng nhập
            </button>
          </div>
        ) : (
          <>
            <div className="kt-tabs" role="tablist" aria-label="Lọc mục yêu thích">
              {(['all', 'playlist', 'video'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={filter === t}
                  onClick={() => setFilter(t)}
                  className="kt-tab"
                >
                  {t === 'all'
                    ? `Tất cả (${favorites.length})`
                    : t === 'playlist'
                    ? `Playlist (${favorites.filter((f) => f.itemType === 'playlist').length})`
                    : `Video (${favorites.filter((f) => f.itemType === 'video').length})`}
                </button>
              ))}
            </div>

            {filtered.length === 0 ? (
              <div className="kt-empty py-12">
                <p className="m-0 text-[15px] font-medium text-[var(--text)]">
                  Chưa có mục nào được lưu
                </p>
                <p className="m-0 text-[13px] text-[var(--muted)] max-w-md">
                  Bấm biểu tượng trái tim trên bất kỳ video hoặc playlist nào để thêm vào danh sách của bạn.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-5 gap-y-7">
                {filtered.map((item) => (
                  <article
                    key={`${item.itemType}:${item.itemId}`}
                    className="group flex flex-col min-w-0"
                  >
                    <div className="relative aspect-video w-full rounded-[12px] bg-[#0F0F10] border border-[var(--border)] overflow-hidden">
                      <button
                        type="button"
                        onClick={() => onOpenFavorite(item)}
                        aria-label={`Mở ${item.title}`}
                        className="block w-full h-full p-0 border-0 bg-transparent cursor-pointer"
                      >
                        {item.thumbnail ? (
                          <img
                            src={item.thumbnail}
                            alt={item.title}
                            className="w-full h-full object-cover transition-opacity duration-150 group-hover:opacity-90"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[12px] text-[#A1A1A6]">
                            {badgeLabel(item.itemType)}
                          </div>
                        )}
                      </button>

                      <span className="kt-timecode absolute bottom-2 right-2 pointer-events-none">
                        {badgeLabel(item.itemType)}
                      </span>
                    </div>

                    <div className="pt-3 flex items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <button
                          type="button"
                          onClick={() => onOpenFavorite(item)}
                          className="text-left bg-transparent border-0 p-0 cursor-pointer min-w-0 w-full"
                        >
                          <h4 className="m-0 text-[14px] font-medium text-[var(--text)] line-clamp-2 leading-[1.4]">
                            {item.title}
                          </h4>
                        </button>
                        <div className="text-[12px] text-[var(--muted)] truncate">
                          {item.subtitle || badgeLabel(item.itemType)}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteFavorite(item.itemType, item.itemId);
                        }}
                        aria-label={`Xóa ${item.title} khỏi Yêu thích`}
                        title="Xóa khỏi Yêu thích"
                        className="kt-icon-btn kt-icon-btn--ghost w-8 h-8 shrink-0 text-[var(--muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                      >
                        <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
