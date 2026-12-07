import React, { useState } from 'react';
import { Settings, Loader2, X, RefreshCw, Check } from 'lucide-react';
import { DiscoveredModel, fetchGeminiModels } from '../services/gemini';
import { isValidGeminiModelId } from '../utils/aiSecurity';
import { useI18n } from '../i18n/I18nContext';
import { UI_LANG_OPTIONS, type UiLang } from '../i18n/languages';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiKey: string;
  geminiModel: string;
  onSave: (apiKey: string, model: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  apiKey: initialApiKey,
  geminiModel: initialModel,
  onSave,
}) => {
  const { uiLang, setUiLang, targetLangSetting, setTargetLangSetting, t } = useI18n();
  const [apiKey, setApiKey] = useState(initialApiKey);
  const [geminiModel, setGeminiModel] = useState(initialModel);
  const [isDetectingModels, setIsDetectingModels] = useState(false);
  const [detectedModels, setDetectedModels] = useState<DiscoveredModel[]>(() => {
    try {
      const saved = localStorage.getItem('nihongo_gemini_models_cache');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed)
        ? parsed.filter((m: any) => m && isValidGeminiModelId(m.id)).slice(0, 100)
        : [];
    } catch {
      return [];
    }
  });
  const [modelSearchQuery, setModelSearchQuery] = useState('');
  const [modelError, setModelError] = useState<string | null>(null);

  React.useEffect(() => {
    if (isOpen) {
      setApiKey(initialApiKey);
      setGeminiModel(initialModel);
      setModelError(null);
    }
  }, [isOpen, initialApiKey, initialModel]);

  if (!isOpen) return null;

  const handleScanModels = async () => {
    if (!apiKey.trim()) return;
    setIsDetectingModels(true);
    const models = await fetchGeminiModels(apiKey);
    setDetectedModels(models);
    localStorage.setItem('nihongo_gemini_models_cache', JSON.stringify(models));
    setIsDetectingModels(false);
  };

  return (
    <div
      className="nor-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="nor-modal">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Settings className="w-5 h-5 text-[var(--text)] shrink-0" strokeWidth={1.5} />
            <h2
              id="settings-modal-title"
              className="m-0 text-xl font-light text-[var(--text)] truncate"
            >
              Cài đặt Trí tuệ Nhân tạo (Gemini AI)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại cài đặt"
            className="nor-icon-btn shrink-0"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-6">
          {/* Section 0: Language & Translation Preferences */}
          <section className="space-y-3 pb-4 border-b border-[var(--border)]">
            <div className="osd text-[var(--text)]">0. {t('settingsLanguageSection')}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="field">
                <label htmlFor="settings-ui-lang">{t('uiLangLabel')}</label>
                <select
                  id="settings-ui-lang"
                  value={uiLang}
                  onChange={(e) => setUiLang(e.target.value as UiLang)}
                  className="input"
                >
                  {UI_LANG_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.short} — {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="settings-target-lang">{t('targetLangLabel')}</label>
                <select
                  id="settings-target-lang"
                  value={targetLangSetting}
                  onChange={(e) => setTargetLangSetting(e.target.value as 'follow' | UiLang)}
                  className="input"
                >
                  <option value="follow">{t('targetLangFollowUi')}</option>
                  {UI_LANG_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.short} — {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* Section 1: API Key */}
          <section className="space-y-2.5">
            <div className="osd text-[var(--text)]">1. Gemini API Key</div>
            <div className="field">
              <label htmlFor="settings-api-key">Google Gemini API Key</label>
              <div className="flex gap-2">
                <input
                  id="settings-api-key"
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Nhập Google Gemini API Key (AIzaSy...)"
                  className="input flex-1"
                />
                {apiKey && (
                  <button
                    type="button"
                    onClick={() => setApiKey('')}
                    className="btn btn--danger shrink-0"
                    title="Xóa API Key khỏi trình duyệt"
                  >
                    Xóa Key
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                <span className="field__hint">
                  API Key chỉ lưu cục bộ trên trình duyệt của bạn và gửi qua header bảo mật tới Google.
                </span>
                <a
                  href="https://aistudio.google.com/app/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs underline text-[var(--text)] shrink-0"
                >
                  Lấy API Key miễn phí
                </a>
              </div>
            </div>
          </section>

          {/* Section 2: Model Selection */}
          <section className="space-y-3 pt-4 border-t border-[var(--border)]">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="osd text-[var(--text)]">2. Chọn mô hình (Model)</span>
              <button
                type="button"
                disabled={!apiKey || isDetectingModels}
                onClick={handleScanModels}
                className="btn min-h-[36px] py-1 px-3 text-sm"
              >
                {isDetectingModels ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                    Đang quét...
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Quét từ API Key
                  </>
                )}
              </button>
            </div>

            {detectedModels.length > 0 && (
              <div className="field">
                <label htmlFor="settings-model-filter" className="sr-only">
                  Lọc danh sách mô hình
                </label>
                <div className="flex gap-2">
                  <input
                    id="settings-model-filter"
                    type="text"
                    value={modelSearchQuery}
                    onChange={(e) => setModelSearchQuery(e.target.value)}
                    placeholder={`Lọc nhanh trong ${detectedModels.length} models (vd: flash, lite, pro...)`}
                    className="input flex-1 text-sm"
                  />
                  {modelSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setModelSearchQuery('')}
                      aria-label="Xóa bộ lọc model"
                      className="nor-icon-btn shrink-0"
                    >
                      <X className="w-4 h-4" strokeWidth={1.5} />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="max-h-[260px] overflow-y-auto space-y-2 pr-1">
              {isDetectingModels ? (
                <div className="empty py-8">
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--text)]" strokeWidth={1.5} />
                  <p className="osd" role="status">
                    Đang tải danh sách model…
                  </p>
                </div>
              ) : detectedModels.length > 0 ? (
                detectedModels
                  .filter((m) => {
                    if (!modelSearchQuery.trim()) return true;
                    const q = modelSearchQuery.toLowerCase();
                    return (
                      m.id.toLowerCase().includes(q) ||
                      m.name.toLowerCase().includes(q) ||
                      m.description.toLowerCase().includes(q)
                    );
                  })
                  .map((m) => {
                    const isSelected = geminiModel === m.id;
                    return (
                      <button
                        type="button"
                        key={m.id}
                        aria-pressed={isSelected}
                        onClick={() => setGeminiModel(m.id)}
                        className={`w-full text-left p-3 border flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[var(--surface)] border-[var(--rec)]'
                            : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--surface)]'
                        }`}
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium text-[var(--text)] truncate">
                              {m.name}
                            </span>
                            <span className="tag text-xs">{m.id}</span>
                          </div>
                          {m.description && (
                            <div className="text-xs text-[var(--muted)] line-clamp-2 leading-snug">
                              {m.description}
                            </div>
                          )}
                        </div>
                        <div
                          className={`w-5 h-5 border flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'border-[var(--text)] bg-[var(--text)] text-[var(--bg)]'
                              : 'border-[var(--border-strong)]'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5" strokeWidth={2} />}
                        </div>
                      </button>
                    );
                  })
              ) : (
                <div className="empty py-6">
                  <p className="text-sm">Chưa có danh sách model đã quét.</p>
                  <button
                    type="button"
                    disabled={!apiKey}
                    onClick={handleScanModels}
                    className="btn"
                  >
                    Quét model từ API Key
                  </button>
                </div>
              )}
            </div>

            <div className="field pt-1">
              <label htmlFor="settings-manual-model">Hoặc nhập Model ID thủ công</label>
              <input
                id="settings-manual-model"
                type="text"
                value={geminiModel}
                aria-invalid={Boolean(modelError)}
                onChange={(e) => {
                  setGeminiModel(e.target.value);
                  if (modelError) setModelError(null);
                }}
                placeholder="vd: gemini-2.5-flash"
                className="input font-mono text-sm"
              />
              {modelError && <span className="field__error">{modelError}</span>}
            </div>
          </section>
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap px-5 py-4 border-t border-[var(--border)] bg-[var(--surface)]">
          <span className="text-xs text-[var(--muted)]">
            Đang chọn: <strong className="text-[var(--text)] font-mono">{geminiModel}</strong>
          </span>
          <div className="row">
            <button type="button" onClick={onClose} className="btn">
              Hủy
            </button>
            <button
              type="button"
              onClick={() => {
                const candidateModel = geminiModel.trim() || 'gemini-2.5-flash';
                if (!isValidGeminiModelId(candidateModel)) {
                  setModelError('Tên model không hợp lệ (chỉ cho phép chữ, số, ., _, -).');
                  return;
                }
                onSave(apiKey.trim(), candidateModel);
                onClose();
              }}
              className="btn btn--primary"
            >
              Lưu cài đặt
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
