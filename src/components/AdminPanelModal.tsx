import React, { useEffect, useState } from 'react';
import {
  X,
  Shield,
  Users,
  Flag,
  Trash2,
  ExternalLink,
  Search,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { CommunityReportItem, User, UserRole } from '../types';
import {
  deleteCommunitySubtitle,
  fetchAdminUsers,
  fetchCommunityReports,
  updateUserRole,
} from '../services/api';

interface AdminPanelModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User | null;
  onOpenVideoId: (videoId: string) => void;
  onCommunityChanged?: () => void;
}

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onOpenVideoId,
  onCommunityChanged,
}) => {
  const [tab, setTab] = useState<'users' | 'reports'>('users');
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<User[]>([]);
  const [reports, setReports] = useState<CommunityReportItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    if (!currentUser || currentUser.role !== 'admin') return;
    setLoading(true);
    setError(null);
    try {
      if (tab === 'users') {
        const list = await fetchAdminUsers(query);
        setUsers(list);
      } else {
        const rep = await fetchCommunityReports();
        setReports(rep);
      }
    } catch (err: any) {
      setError(err?.message || 'Không thể tải dữ liệu Admin.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void loadData();
    }
  }, [isOpen, tab]);

  if (!isOpen || !currentUser || currentUser.role !== 'admin') return null;

  const handleChangeRole = async (targetUser: User, role: UserRole) => {
    try {
      const updated = await updateUserRole(targetUser.id, role);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
    } catch (err: any) {
      setError(err?.message || 'Không thể cập nhật quyền.');
    }
  };

  const handleDeleteSub = async (communitySubId: number) => {
    try {
      await deleteCommunitySubtitle(communitySubId);
      setReports((prev) => prev.filter((r) => r.community_sub_id !== communitySubId));
      onCommunityChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Không thể xóa phụ đề cộng đồng.');
    }
  };

  return (
    <div
      className="kt-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
    >
      <div className="kt-modal kt-modal--wide">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-2 min-w-0">
            <Shield className="w-4 h-4 text-[var(--muted)] shrink-0" strokeWidth={1.5} />
            <h2
              id="admin-modal-title"
              className="m-0 text-[16px] font-medium text-[var(--text)] truncate"
            >
              Quản trị phân quyền & kiểm duyệt
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng quản trị"
            className="kt-icon-btn kt-icon-btn--ghost w-8 h-8 shrink-0"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 bg-[var(--bg)]">
          <div className="kt-tabs border-b-0" role="tablist" aria-label="Mục quản trị">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'users'}
              onClick={() => setTab('users')}
              className="kt-tab"
            >
              <Users className="w-4 h-4" strokeWidth={1.5} />
              Phân quyền ({users.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'reports'}
              onClick={() => setTab('reports')}
              className="kt-tab"
            >
              <Flag className="w-4 h-4" strokeWidth={1.5} />
              Báo cáo lỗi ({reports.length})
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 border-t border-[var(--border)]">
          {error && (
            <div className="kt-notice kt-notice--danger flex items-center gap-2" role="alert">
              <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>{error}</span>
            </div>
          )}

          {tab === 'users' && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadData();
                }}
                className="flex gap-2 items-end"
              >
                <div className="kt-field flex-1">
                  <label htmlFor="admin-user-search" className="sr-only">
                    Tìm theo tên đăng nhập
                  </label>
                  <input
                    id="admin-user-search"
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Tìm theo tên đăng nhập"
                    className="kt-input"
                  />
                </div>
                <button type="submit" className="kt-btn kt-btn--primary shrink-0">
                  <Search className="w-4 h-4" strokeWidth={1.5} />
                  Tìm
                </button>
              </form>

              {loading ? (
                <div className="kt-empty py-10">
                  <Loader2 className="w-5 h-5 animate-spin text-[var(--muted)]" strokeWidth={1.5} />
                  <p className="m-0 text-[12px] text-[var(--muted)]" role="status">
                    Đang tải…
                  </p>
                </div>
              ) : users.length === 0 ? (
                <div className="kt-empty py-10">
                  <p className="m-0 text-[13px]">Không tìm thấy tài khoản phù hợp.</p>
                </div>
              ) : (
                <div className="kt-table-wrap">
                  <table className="kt-table">
                    <thead>
                      <tr>
                        <th>Tài khoản</th>
                        <th>Mô tả quyền</th>
                        <th>Vai trò</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.map((u) => (
                        <tr key={u.id}>
                          <td>
                            <div className="font-medium text-[var(--text)]">{u.displayName}</div>
                            <div className="text-[12px] text-[var(--muted)] font-mono">
                              @{u.username}
                            </div>
                          </td>
                          <td className="text-[12px] text-[var(--muted)]">
                            {u.role === 'admin'
                              ? 'Toàn quyền hệ thống'
                              : u.role === 'contributor'
                              ? 'Được phép đăng Sub Cộng đồng'
                              : 'Chỉ lưu Sub cá nhân'}
                          </td>
                          <td>
                            <select
                              aria-label={`Phân quyền cho ${u.username}`}
                              value={u.role}
                              onChange={(e) => handleChangeRole(u, e.target.value as UserRole)}
                              className="kt-input text-[12px] min-w-[180px]"
                            >
                              <option value="user">Thành viên (User)</option>
                              <option value="contributor">Cộng tác viên (Contributor)</option>
                              <option value="admin">Admin</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {tab === 'reports' && (
            <>
              {loading ? (
                <div className="kt-empty py-10">
                  <Loader2 className="w-5 h-5 animate-spin text-[var(--muted)]" strokeWidth={1.5} />
                  <p className="m-0 text-[12px] text-[var(--muted)]" role="status">
                    Đang tải…
                  </p>
                </div>
              ) : reports.length === 0 ? (
                <div className="kt-empty py-10">
                  <p className="m-0 text-[13px]">Chưa có báo cáo phụ đề lỗi nào.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {reports.map((rep) => (
                    <div
                      key={rep.id}
                      className="p-4 rounded-[12px] bg-[var(--bg)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[14px] font-medium text-[var(--text)]">
                            {rep.sub_title}
                          </span>
                          <span className="kt-timecode kt-timecode--surface">{rep.video_id}</span>
                        </div>
                        <div className="text-[12px] text-[var(--warn)]">Lý do: {rep.reason}</div>
                        <div className="text-[12px] text-[var(--muted)]">
                          Người báo cáo: @{rep.reporter_username} · Tác giả sub: {rep.author_name}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onOpenVideoId(rep.video_id);
                            onClose();
                          }}
                          className="kt-btn kt-btn--sm"
                        >
                          <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Mở video
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSub(rep.community_sub_id)}
                          className="kt-btn kt-btn--danger kt-btn--sm"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Xóa Sub
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
