import React, { useEffect, useState } from 'react';
import { X, UserCheck, ShieldCheck, KeyRound, Loader2, AlertCircle } from 'lucide-react';
import { User } from '../types';
import {
  claimAdminAccess,
  fetchAuthConfig,
  fetchCurrentUser,
  loginAccount,
  registerAccount,
} from '../services/api';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User | null;
  onAuthSuccess: (user: User) => void;
  onLogout: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onAuthSuccess,
  onLogout,
}) => {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [adminSecret, setAdminSecret] = useState('');
  const [showAdminInput, setShowAdminInput] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<'loading' | 'oidc' | 'local'>('loading');

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setError(null);
    setAuthMode('loading');
    void fetchAuthConfig().then((cfg) => {
      if (active) setAuthMode(cfg.mode);
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || authMode !== 'oidc') return;
    let active = true;

    const handleSsoPayload = async (data: any) => {
      if (!active || !data || typeof data !== 'object') return;
      if (data.type === 'hostbynor-sso-error') {
        setLoading(false);
        setError(String(data.error || 'Đăng nhập SSO thất bại.'));
        return;
      }
      if (data.type !== 'hostbynor-sso-success') return;
      setLoading(true);
      const user = await fetchCurrentUser();
      if (!active) return;
      setLoading(false);
      if (user) {
        onAuthSuccess(user);
        onClose();
      } else {
        setError('Không thể tải phiên đăng nhập. Vui lòng thử lại.');
      }
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      void handleSsoPayload(event.data);
    };
    window.addEventListener('message', onMessage);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('hostbynor-sso');
        bc.onmessage = (event: MessageEvent) => {
          void handleSsoPayload(event.data);
        };
      }
    } catch {
      bc = null;
    }

    return () => {
      active = false;
      window.removeEventListener('message', onMessage);
      bc?.close();
    };
  }, [isOpen, authMode, onAuthSuccess, onClose]);

  const handleOidcPopupLogin = () => {
    setError(null);
    const returnTo = encodeURIComponent(window.location.pathname + window.location.search);
    const url = `/api/auth/oidc/login?popup=1&returnTo=${returnTo}`;
    const w = 480;
    const h = 700;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));
    const popup = window.open(
      url,
      'hostbynor-sso',
      `width=${w},height=${h},left=${left},top=${top},popup=yes`
    );
    if (!popup) {
      window.location.assign(`/api/auth/oidc/login?returnTo=${returnTo}`);
    }
  };

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (tab === 'login') {
        const res = await loginAccount({ username, password });
        onAuthSuccess(res.user);
        onClose();
      } else {
        const res = await registerAccount({
          username,
          displayName: displayName || username,
          password,
          adminSecret: showAdminInput ? adminSecret : undefined,
        });
        onAuthSuccess(res.user);
        onClose();
      }
    } catch (err: any) {
      setError(err?.message || 'Thao tác thất bại.');
    } finally {
      setLoading(false);
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminSecret.trim()) return;
    setError(null);
    setLoading(true);
    try {
      const updated = await claimAdminAccess(adminSecret.trim());
      onAuthSuccess(updated);
      setAdminSecret('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Mã kích hoạt Admin không chính xác.');
    } finally {
      setLoading(false);
    }
  };

  const roleBadge = (role: User['role']) => {
    if (role === 'admin') {
      return <span className="tag tag--warn">Admin</span>;
    }
    if (role === 'contributor') {
      return <span className="tag tag--ok">Cộng tác viên Sub</span>;
    }
    return <span className="tag">Thành viên</span>;
  };

  return (
    <div
      className="nor-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="nor-modal">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <UserCheck className="w-5 h-5 text-[var(--text)] shrink-0" strokeWidth={1.5} />
            <h2
              id="auth-modal-title"
              className="m-0 text-xl font-light text-[var(--text)] truncate"
            >
              {currentUser ? 'Tài khoản & Phân quyền' : 'Đăng nhập / Đăng ký'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại tài khoản"
            className="nor-icon-btn shrink-0"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {currentUser ? (
            <div className="space-y-4">
              <div className="p-4 bg-[var(--surface)] border border-[var(--border)] space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="text-base font-medium text-[var(--text)]">
                      {currentUser.displayName}
                    </div>
                    <div className="text-xs text-[var(--muted)] font-mono mt-0.5">
                      @{currentUser.username}
                    </div>
                  </div>
                  {roleBadge(currentUser.role)}
                </div>

                <p className="m-0 pt-3 border-t border-[var(--border)] text-sm text-[var(--muted)] leading-relaxed">
                  {currentUser.role === 'admin'
                    ? 'Bạn có toàn quyền đăng Sub Cộng đồng, xóa hoặc duyệt phụ đề lỗi và cấp quyền cho tài khoản khác.'
                    : currentUser.role === 'contributor'
                    ? 'Tài khoản của bạn được phép xuất bản phụ đề AI và tệp .SRT/.VTT lên kho Cộng đồng.'
                    : 'Bạn có thể lưu danh sách Yêu thích, lưu Playlist và giữ bản phụ đề AI/.SRT riêng trong tài khoản cá nhân.'}
                </p>
              </div>

              {currentUser.role !== 'admin' && (
                <form
                  onSubmit={handleClaimAdmin}
                  className="p-4 bg-[var(--surface)] border border-[var(--border)] space-y-3"
                >
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[var(--text)]" strokeWidth={1.5} />
                    <span className="osd text-[var(--text)]">Nâng cấp Admin bằng mã bí mật</span>
                  </div>
                  <div className="field">
                    <label htmlFor="claim-admin-secret">Mã ADMIN_SECRET</label>
                    <div className="flex gap-2">
                      <input
                        id="claim-admin-secret"
                        type="password"
                        value={adminSecret}
                        onChange={(e) => setAdminSecret(e.target.value)}
                        placeholder="Nhập ADMIN_SECRET..."
                        className="input flex-1 text-sm"
                      />
                      <button
                        type="submit"
                        disabled={loading || !adminSecret.trim()}
                        className="btn btn--primary shrink-0"
                      >
                        Kích hoạt
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {error && (
                <div className="notice notice--danger flex items-center gap-2" role="alert">
                  <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                  <span>{error}</span>
                </div>
              )}

              <div className="row justify-end pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => {
                    onLogout();
                    onClose();
                  }}
                  className="btn btn--danger"
                >
                  Đăng xuất
                </button>
                <button type="button" onClick={onClose} className="btn btn--primary">
                  Đóng
                </button>
              </div>
            </div>
          ) : authMode === 'loading' ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-[var(--muted)]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Đang kiểm tra cấu hình đăng nhập...</span>
            </div>
          ) : authMode === 'oidc' ? (
            <div className="space-y-4 py-2 text-center">
              <p className="text-sm text-[var(--muted)]">
                Đăng nhập hoặc tạo tài khoản một lần cho toàn bộ hệ sinh thái{' '}
                <span className="font-semibold text-[var(--text)]">hostbynor.id.vn</span>.
              </p>
              {error && (
                <div className="notice notice--danger flex items-start gap-2 text-left" role="alert">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
                  <span>{error}</span>
                </div>
              )}
              <button
                type="button"
                onClick={handleOidcPopupLogin}
                disabled={loading}
                className="btn btn--primary w-full justify-center"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Tiếp tục với HostByNor SSO</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="tabs" role="tablist" aria-label="Chọn hình thức xác thực">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'login'}
                  onClick={() => {
                    setTab('login');
                    setError(null);
                  }}
                  className="tab"
                >
                  Đăng nhập
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'register'}
                  onClick={() => {
                    setTab('register');
                    setError(null);
                  }}
                  className="tab"
                >
                  Đăng ký tài khoản
                </button>
              </div>

              <div className="stack">
                <div className="field">
                  <label htmlFor="auth-username">Tên đăng nhập</label>
                  <input
                    id="auth-username"
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="vd: sakurachan"
                    className="input"
                  />
                </div>

                {tab === 'register' && (
                  <div className="field">
                    <label htmlFor="auth-display-name">Tên hiển thị (tùy chọn)</label>
                    <input
                      id="auth-display-name"
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="vd: Sakura Học Tiếng Nhật"
                      className="input"
                    />
                  </div>
                )}

                <div className="field">
                  <label htmlFor="auth-password">Mật khẩu (tối thiểu 6 ký tự)</label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••"
                    className="input"
                  />
                </div>

                {tab === 'register' && (
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAdminInput((v) => !v)}
                      className="btn w-full justify-start"
                    >
                      <ShieldCheck className="w-4 h-4" strokeWidth={1.5} />
                      {showAdminInput ? 'Ẩn mã kích hoạt Admin' : 'Có mã kích hoạt Admin?'}
                    </button>
                    {showAdminInput && (
                      <div className="field">
                        <label htmlFor="register-admin-secret">Mã ADMIN_SECRET</label>
                        <input
                          id="register-admin-secret"
                          type="password"
                          value={adminSecret}
                          onChange={(e) => setAdminSecret(e.target.value)}
                          placeholder="Để trống nếu là tài khoản thường"
                          className="input"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {error && (
                <div className="notice notice--danger flex items-center gap-2" role="alert">
                  <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                  <span>{error}</span>
                </div>
              )}

              <button type="submit" disabled={loading} className="btn btn--primary w-full">
                {loading && <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />}
                {tab === 'login' ? 'Đăng nhập ngay' : 'Tạo tài khoản'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
