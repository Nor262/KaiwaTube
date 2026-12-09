import React, { useState } from 'react';
import {
  Settings,
  Loader2,
  X,
  RefreshCw,
  Check,
  Globe,
  Sparkles,
  KeyRound,
  Eye,
  EyeOff,
} from 'lucide-react';
import { DiscoveredModel, fetchGeminiModels } from '../services/gemini';
import {
  DEFAULT_GEMINI_MODEL,
  RECOMMENDED_GEMINI_MODELS,
  resolveActiveGeminiModel,
} from '../services/subtitleMerger';
import { isValidGeminiModelId } from '../utils/aiSecurity';
import { useI18n } from '../i18n/I18nContext';
import { UI_LANG_OPTIONS, type UiLang } from '../i18n/languages';
import { CustomSelect } from './CustomSelect';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiKey: string;
  geminiModel: string;
  aiContextTranslate: boolean;
  onSave: (apiKey: string, model: string, aiContextTranslate: boolean) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  apiKey: initialApiKey,
  geminiModel: initialModel,
  aiContextTranslate: initialContextTranslate,
  onSave,
}) => {
  const { uiLang, setUiLang, targetLangSetting, setTargetLangSetting, t } = useI18n();
  const [activeTab, setActiveTab] = useState<'general' | 'ai'>('general');
  const [apiKey, setApiKey] = useState(initialApiKey);
  const [showApiKey, setShowApiKey] = useState(false);
  const [geminiModel, setGeminiModel] = useState(initialModel);
  const [aiContextTranslate, setAiContextTranslate] = useState(initialContextTranslate);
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
      setGeminiModel(resolveActiveGeminiModel(initialModel));
      setModelError(null);
      setShowApiKey(false);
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

  const uiLangOptions = UI_LANG_OPTIONS.map((opt) => ({
    value: opt.code,
    label: `${opt.short} — ${opt.label}`,
  }));

  const targetLangOptions = [
    { value: 'follow', label: t('targetLangFollowUi') },
    ...uiLangOptions,
  ];

  return (
    <div
      className="kt-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={onClose}
    >
      <div
        className="kt-modal max-w-[600px]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-[10px] bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-center shrink-0">
              <Settings className="w-4 h-4 text-[var(--text)]" strokeWidth={1.75} />
            </div>
            <h2
              id="settings-modal-title"
              className="m-0 text-[16px] font-semibold text-[var(--text)] truncate"
            >
              {t('settingsTitle')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('settingsCancel')}
            className="kt-icon-btn kt-icon-btn--ghost w-8 h-8 shrink-0"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Clean 2-Tab Navigation */}
        <div className="px-5 py-2.5 border-b border-[var(--border)] flex items-center gap-2 bg-[var(--bg)]">
          <button
            type="button"
            onClick={() => setActiveTab('general')}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-[8px] border text-[13px] font-medium transition-colors cursor-pointer ${
              activeTab === 'general'
                ? 'bg-[var(--surface-2)] border-[var(--border-strong)] text-[var(--text)]'
                : 'bg-transparent border-transparent text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Globe className="w-4 h-4" strokeWidth={1.6} />
            <span>{t('settingsLanguageSection')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ai')}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-[8px] border text-[13px] font-medium transition-colors cursor-pointer ${
              activeTab === 'ai'
                ? 'bg-[var(--surface-2)] border-[var(--border-strong)] text-[var(--text)]'
                : 'bg-transparent border-transparent text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Sparkles className="w-4 h-4" strokeWidth={1.6} />
            <span>Gemini AI</span>
            {apiKey.trim() && (
              <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Tab Body */}
        <div className="p-5 overflow-y-auto space-y-5 min-h-[300px]">
          {activeTab === 'general' ? (
            <div className="space-y-4">
              <div className="p-4 rounded-[12px] bg-[var(--bg)] border border-[var(--border)] space-y-4">
                <div className="kt-field">
                  <label htmlFor="settings-ui-lang" className="text-[13px] font-medium text-[var(--text)]">
                    {t('uiLangLabel')}
                  </label>
                  <CustomSelect
                    id="settings-ui-lang"
                    value={uiLang}
                    options={uiLangOptions}
                    onChange={(val) => setUiLang(val as UiLang)}
                    fullWidth
                    ariaLabel={t('uiLangLabel')}
                  />
                </div>

                <div className="kt-field">
                  <label htmlFor="settings-target-lang" className="text-[13px] font-medium text-[var(--text)]">
                    {t('targetLangLabel')}
                  </label>
                  <CustomSelect
                    id="settings-target-lang"
                    value={targetLangSetting}
                    options={targetLangOptions}
                    onChange={(val) => setTargetLangSetting(val as 'follow' | UiLang)}
                    fullWidth
                    ariaLabel={t('targetLangLabel')}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* API Key Card */}
              <div className="p-4 rounded-[12px] bg-[var(--bg)] border border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text)]">
                    <KeyRound className="w-4 h-4 text-[var(--muted)]" strokeWidth={1.6} />
                    Google Gemini API Key
                  </span>
                  <a
                    href="https://aistudio.google.com/app/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[12px] font-medium text-[var(--accent)] hover:underline underline-offset-4 shrink-0"
                  >
                    Lấy API Key miễn phí
                  </a>
                </div>

                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      id="settings-api-key"
                      type={showApiKey ? 'text' : 'password'}
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder="AIzaSy..."
                      className="kt-input w-full pr-9 font-mono text-[13px]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey((v) => !v)}
                      aria-label={showApiKey ? 'Ẩn API Key' : 'Hiện API Key'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[var(--muted)] hover:text-[var(--text)]"
                    >
                      {showApiKey ? (
                        <EyeOff className="w-4 h-4" strokeWidth={1.5} />
                      ) : (
                        <Eye className="w-4 h-4" strokeWidth={1.5} />
                      )}
                    </button>
                  </div>
                  {apiKey && (
                    <button
                      type="button"
                      onClick={() => setApiKey('')}
                      className="kt-btn kt-btn--danger kt-btn--sm shrink-0"
                      title="Xóa API Key khỏi trình duyệt"
                    >
                      Xóa
                    </button>
                  )}
                </div>

                <p className="m-0 text-[12px] text-[var(--muted)]">
                  API Key chỉ lưu cục bộ trên trình duyệt của bạn.
                </p>
              </div>

              {/* Model Card */}
              <div className="p-4 rounded-[12px] bg-[var(--bg)] border border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[13px] font-medium text-[var(--text)]">
                    Model Gemini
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
                  <div className="flex gap-2">
                    <input
                      id="settings-model-filter"
                      type="text"
                      value={modelSearchQuery}
                      onChange={(e) => setModelSearchQuery(e.target.value)}
                      placeholder={`Tìm trong ${detectedModels.length} models (vd: flash, pro)`}
                      className="kt-input flex-1 text-[13px]"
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
                )}

                <div className="max-h-[200px] overflow-y-auto space-y-2 pr-1">
                  {isDetectingModels ? (
                    <div className="kt-empty py-6">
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
                            className={`w-full text-left p-2.5 rounded-[10px] border flex items-center justify-between gap-3 cursor-pointer transition-colors duration-150 ${
                              isSelected
                                ? 'bg-[var(--surface-raised)] border-[var(--border-strong)]'
                                : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-strong)]'
                            }`}
                          >
                            <div className="space-y-0.5 min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[13px] font-medium text-[var(--text)] truncate">
                                  {m.name}
                                </span>
                                <span className="kt-badge font-mono text-[11px]">{m.id}</span>
                              </div>
                              {m.description && (
                                <div className="text-[11.5px] text-[var(--muted)] line-clamp-1">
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
                    <div className="space-y-2">
                      <div className="text-[11.5px] text-[var(--muted)]">
                        Model đề xuất (bấm để chọn nhanh, hoặc bấm "Quét từ API Key"):
                      </div>
                      {RECOMMENDED_GEMINI_MODELS.map((m) => {
                        const isSelected = geminiModel === m.id;
                        return (
                          <button
                            type="button"
                            key={m.id}
                            aria-pressed={isSelected}
                            onClick={() => setGeminiModel(m.id)}
                            className={`w-full text-left p-2.5 rounded-[10px] border flex items-center justify-between gap-3 cursor-pointer transition-colors duration-150 ${
                              isSelected
                                ? 'bg-[var(--surface-raised)] border-[var(--border-strong)]'
                                : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-strong)]'
                            }`}
                          >
                            <div className="space-y-0.5 min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[13px] font-medium text-[var(--text)] truncate">
                                  {m.name}
                                </span>
                                <span className="kt-badge font-mono text-[11px]">{m.id}</span>
                              </div>
                              <div className="text-[11.5px] text-[var(--muted)] line-clamp-1">
                                {m.description}
                              </div>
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
                      })}
                    </div>
                  )}
                </div>

                <div className="kt-field pt-1">
                  <label htmlFor="settings-manual-model" className="text-[12px] text-[var(--muted)]">
                    Model ID
                  </label>
                  <input
                    id="settings-manual-model"
                    type="text"
                    value={geminiModel}
                    aria-invalid={Boolean(modelError)}
                    onChange={(e) => {
                      setGeminiModel(e.target.value);
                      if (modelError) setModelError(null);
                    }}
                    placeholder={DEFAULT_GEMINI_MODEL}
                    className="kt-input font-mono text-[13px]"
                  />
                  {modelError && (
                    <span className="text-[12px] text-[var(--danger)]">{modelError}</span>
                  )}
                </div>

                <label className="flex items-start justify-between gap-3 pt-2 border-t border-[var(--border)] cursor-pointer">
                  <div className="space-y-0.5">
                    <div className="text-[13px] font-medium text-[var(--text)]">
                      {t('aiContextTranslateLabel')}
                    </div>
                    <div className="text-[11.5px] text-[var(--muted)] leading-relaxed">
                      {t('aiContextTranslateDesc')}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={aiContextTranslate}
                    onChange={(e) => setAiContextTranslate(e.target.checked)}
                    className="mt-1 w-4 h-4 accent-[var(--rec)] shrink-0 cursor-pointer"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 flex-wrap px-5 py-4 border-t border-[var(--border)] bg-[var(--bg)]">
          <span className="text-[12px] text-[var(--muted)]">
            Model: <span className="text-[var(--text)] font-mono font-medium">{geminiModel}</span>
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="kt-btn kt-btn--ghost">
              {t('settingsCancel')}
            </button>
            <button
              type="button"
              onClick={() => {
                const candidateModel = geminiModel.trim() || DEFAULT_GEMINI_MODEL;
                if (!isValidGeminiModelId(candidateModel)) {
                  setModelError('Tên model không hợp lệ (chỉ cho phép chữ, số, ., _, -).');
                  setActiveTab('ai');
                  return;
                }
                onSave(apiKey.trim(), candidateModel, aiContextTranslate);
                onClose();
              }}
              className="kt-btn kt-btn--primary"
            >
              {t('settingsSave')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
