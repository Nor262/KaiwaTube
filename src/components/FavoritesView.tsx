import React, { useState } from 'react';
import { ArrowLeft, Trash2 } from 'lucide-react';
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
      <div className="nor-workspace py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div>
            <span className="osd block mb-1">TỦ LƯU TRỮ</span>
            <h2 className="m-0">Kho yêu thích & Playlist đã lưu</h2>
          </div>
          <button type="button" onClick={onBackToPlayer} className="btn">
            <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
            Trang chủ
          </button>
        </div>

        {!currentUser ? (
          <div className="empty">
            <span className="osd">Yêu cầu tài khoản</span>
            <h3>Đăng nhập để đồng bộ kho yêu thích</h3>
            <p>
              Mỗi tài khoản lưu riêng danh sách Video YouTube, Playlist học tiếng Nhật và các bản phụ đề cá nhân.
            </p>
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="btn btn--primary"
            >
              Đăng nhập / Đăng ký
            </button>
          </div>
        ) : (
          <>
            <div className="tabs" role="tablist" aria-label="Lọc mục yêu thích">
              {(['all', 'playlist', 'video'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={filter === t}
                  onClick={() => setFilter(t)}
                  className="tab"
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
              <div className="empty">
                <span className="osd">Chưa có băng nào</span>
                <p>
                  Chưa có mục nào được lưu trong danh sách này. Bấm nút lưu trên video hoặc playlist để thêm vào đây.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                {filtered.map((item) => (
                  <article
                    key={`${item.itemType}:${item.itemId}`}
                    className="group flex flex-col bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors min-w-0"
                  >
                    <div className="aspect-video bg-[var(--noir)] border-b border-[var(--border)] relative overflow-hidden">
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
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center osd text-[var(--bac)]">
                            {badgeLabel(item.itemType)}
                          </div>
                        )}
                      </button>

                      <span className="nor-timecode absolute bottom-2 right-2 pointer-events-none">
                        {badgeLabel(item.itemType)}
                      </span>
                    </div>

                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenFavorite(item)}
                        className="text-left bg-transparent border-0 p-0 cursor-pointer min-w-0"
                      >
                        <div className="font-sans text-[0.9375rem] font-medium text-[var(--text)] line-clamp-2 leading-[1.42] group-hover:underline">
                          {item.title}
                        </div>
                      </button>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
                        <div className="text-xs text-[var(--muted)] truncate flex-1">
                          {item.subtitle || badgeLabel(item.itemType)}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteFavorite(item.itemType, item.itemId);
                          }}
                          aria-label={`Xóa ${item.title} khỏi Yêu thích`}
                          title="Xóa khỏi Yêu thích"
                          className="nor-ghost-btn min-w-[40px] min-h-[40px] -mr-1.5 -my-1 shrink-0 text-[var(--danger)] hover:border-[var(--danger)]"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                        </button>
                      </div>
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
