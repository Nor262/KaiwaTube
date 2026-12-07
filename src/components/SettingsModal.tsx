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
      className="kt-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="kt-modal">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-2 min-w-0">
            <Settings className="w-4 h-4 text-[var(--muted)] shrink-0" strokeWidth={1.5} />
            <h2
              id="settings-modal-title"
              className="m-0 text-[16px] font-medium text-[var(--text)] truncate"
            >
              Cài đặt AI (Gemini)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại cài đặt"
            className="kt-icon-btn kt-icon-btn--ghost w-8 h-8 shrink-0"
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
            <div className="text-[13px] font-medium text-[var(--text)]">
              Gemini API Key
            </div>
            <div className="kt-field">
              <label htmlFor="settings-api-key" className="sr-only">
                Google Gemini API Key
              </label>
              <div className="flex gap-2">
                <input
                  id="settings-api-key"
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Nhập Google Gemini API Key (AIzaSy...)"
                  className="kt-input flex-1"
                />
                {apiKey && (
                  <button
                    type="button"
                    onClick={() => setApiKey('')}
                    className="kt-btn kt-btn--danger shrink-0"
                    title="Xóa API Key khỏi trình duyệt"
                  >
                    Xóa Key
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                <span className="text-[12px] text-[var(--muted)]">
                  Chỉ lưu cục bộ trên trình duyệt của bạn.
                </span>
                <a
                  href="https://aistudio.google.com/app/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[12px] font-medium text-[var(--text)] underline underline-offset-4 hover:text-[var(--text-secondary)] shrink-0"
                >
                  Lấy API Key miễn phí
                </a>
              </div>
            </div>
          </section>

          {/* Section 2: Model Selection */}
          <section className="space-y-3 pt-4 border-t border-[var(--border)]">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[13px] font-medium text-[var(--text)]">
                Chọn mô hình
              </span>
              <button
                type="button"
                disabled={!apiKey || isDetectingModels}
                onClick={handleScanModels}
                className="kt-btn kt-btn--sm"
              >
                {isDetectingModels ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                    Đang quét…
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
              <div className="kt-field">
                <label htmlFor="settings-model-filter" className="sr-only">
                  Lọc danh sách mô hình
                </label>
                <div className="flex gap-2">
                  <input
                    id="settings-model-filter"
                    type="text"
                    value={modelSearchQuery}
                    onChange={(e) => setModelSearchQuery(e.target.value)}
                    placeholder={`Lọc nhanh trong ${detectedModels.length} models (vd: flash, pro)`}
                    className="kt-input flex-1"
                  />
                  {modelSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setModelSearchQuery('')}
                      aria-label="Xóa bộ lọc model"
                      className="kt-icon-btn shrink-0"
                    >
                      <X className="w-4 h-4" strokeWidth={1.5} />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="max-h-[240px] overflow-y-auto space-y-2 pr-1">
              {isDetectingModels ? (
                <div className="kt-empty py-8">
                  <Loader2 className="w-5 h-5 animate-spin text-[var(--muted)]" strokeWidth={1.5} />
                  <p className="m-0 text-[12px] text-[var(--muted)]" role="status">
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
                        className={`w-full text-left p-3 rounded-[10px] border flex items-center justify-between gap-3 cursor-pointer transition-colors duration-150 ${
                          isSelected
                            ? 'bg-[var(--surface-raised)] border-[var(--border-strong)]'
                            : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-raised)]/60'
                        }`}
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[13px] font-medium text-[var(--text)] truncate">
                              {m.name}
                            </span>
                            <span className="kt-badge font-mono text-[11px]">{m.id}</span>
                          </div>
                          {m.description && (
                            <div className="text-[12px] text-[var(--muted)] line-clamp-2 leading-[1.4]">
                              {m.description}
                            </div>
                          )}
                        </div>
                        <div
                          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'border-transparent bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                              : 'border-[var(--border-strong)]'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3" strokeWidth={2} />}
                        </div>
                      </button>
                    );
                  })
              ) : (
                <div className="kt-empty py-6">
                  <p className="m-0 text-[13px] text-[var(--muted)]">
                    Chưa có danh sách model đã quét.
                  </p>
                  <button
                    type="button"
                    disabled={!apiKey}
                    onClick={handleScanModels}
                    className="kt-btn kt-btn--sm"
                  >
                    Quét model từ API Key
                  </button>
                </div>
              )}
            </div>

            <div className="kt-field pt-1">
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
                className="kt-input font-mono"
              />
              {modelError && <span className="text-[12px] text-[var(--danger)]">{modelError}</span>}
            </div>
          </section>
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap px-5 py-4 border-t border-[var(--border)] bg-[var(--bg)]">
          <span className="text-[12px] text-[var(--muted)]">
            Đang chọn: <span className="text-[var(--text)] font-mono font-medium">{geminiModel}</span>
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="kt-btn kt-btn--ghost">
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
              className="kt-btn kt-btn--primary"
            >
              Lưu cài đặt
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
