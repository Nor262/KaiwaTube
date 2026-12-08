import { DEFAULT_EXTENSION_SETTINGS, ExtensionSettings } from '../types';
import { resolveActiveGeminiModel } from './subtitleMerger';

const STORAGE_KEY = 'kaiwatube_watch_settings_v1';

export async function loadExtensionSettings(): Promise<ExtensionSettings> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return { ...DEFAULT_EXTENSION_SETTINGS };
  }
  const result = await chrome.storage.local.get(STORAGE_KEY);
  const stored = result?.[STORAGE_KEY] || {};
  const merged = {
    ...DEFAULT_EXTENSION_SETTINGS,
    ...stored,
  };
  if (!merged.apiBaseUrl || merged.apiBaseUrl === 'https://kaiwatube.vercel.app') {
    merged.apiBaseUrl = DEFAULT_EXTENSION_SETTINGS.apiBaseUrl;
  }
  merged.geminiModel = resolveActiveGeminiModel(merged.geminiModel);
  return merged;
}

export async function saveExtensionSettings(partial: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
  const current = await loadExtensionSettings();
  const next = { ...current, ...partial };
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [STORAGE_KEY]: next });
  }
  return next;
}

export function subscribeSettingsChanges(cb: (settings: ExtensionSettings) => void): () => void {
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
    return () => {};
  }
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== 'local' || !changes[STORAGE_KEY]) return;
    cb({
      ...DEFAULT_EXTENSION_SETTINGS,
      ...(changes[STORAGE_KEY].newValue || {}),
    });
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
