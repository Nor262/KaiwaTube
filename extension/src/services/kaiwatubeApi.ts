import { KanjiInfo, SavedSubtitleTrack, WordInfo } from '../types';
import { toGoogleTranslateLang, type LearnLang, type UiLang } from '../i18n/languages';

interface ProxyResponse {
  ok: boolean;
  status: number;
  text?: string;
  error?: string;
}

export async function bgFetchJson<T>(
  url: string,
  options: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {}
): Promise<T> {
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    const resp = (await chrome.runtime.sendMessage({
      type: 'PROXY_FETCH',
      url,
      ...options,
    })) as ProxyResponse;

    if (!resp) {
      throw new Error('Không nhận được phản hồi từ background service.');
    }
    if (!resp.ok) {
      let msg = resp.error || `HTTP ${resp.status}`;
      if (resp.text) {
        try {
          const parsed = JSON.parse(resp.text);
          if (parsed?.error?.message) msg = parsed.error.message;
          else if (parsed?.error) msg = String(parsed.error);
        } catch {}
      }
      throw new Error(msg);
    }
    return JSON.parse(resp.text || '{}') as T;
  }

  const res = await fetch(url, {
    method: options.method || 'GET',
    headers: options.headers,
    body: options.body,
    signal: AbortSignal.timeout(options.timeoutMs || 20_000),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || data?.error || `HTTP ${res.status}`);
  }
  return data as T;
}

function normalizeApiBase(apiBaseUrl: string): string {
  const clean = (apiBaseUrl || 'https://kaiwatube.hostbynor.id.vn').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(clean) ? clean : 'https://kaiwatube.hostbynor.id.vn';
}

export async function fetchCommunitySubtitles(
  videoId: string,
  apiBaseUrl: string
): Promise<SavedSubtitleTrack[]> {
  try {
    const base = normalizeApiBase(apiBaseUrl);
    const data = await bgFetchJson<{ community?: SavedSubtitleTrack[] }>(
      `${base}/api/subtitles?v=${encodeURIComponent(videoId)}`
    );
    return Array.isArray(data?.community) ? data.community : [];
  } catch {
    return [];
  }
}

export async function lookupKanji(
  char: string,
  apiBaseUrl: string,
  lang: LearnLang = 'ja',
  tl: UiLang = 'vi'
): Promise<KanjiInfo | null> {
  try {
    const base = normalizeApiBase(apiBaseUrl);
    const data = await bgFetchJson<KanjiInfo & { notFound?: boolean }>(
      `${base}/api/lookup?q=${encodeURIComponent(char)}&lang=${encodeURIComponent(lang)}&tl=${encodeURIComponent(tl)}&type=char`
    );
    return data && !data.notFound ? data : null;
  } catch {
    return null;
  }
}

export async function lookupWord(
  word: string,
  apiBaseUrl: string,
  lang: LearnLang = 'ja',
  tl: UiLang = 'vi'
): Promise<WordInfo | null> {
  try {
    const base = normalizeApiBase(apiBaseUrl);
    const data = await bgFetchJson<WordInfo & { notFound?: boolean }>(
      `${base}/api/lookup?q=${encodeURIComponent(word)}&lang=${encodeURIComponent(lang)}&tl=${encodeURIComponent(tl)}&type=word`
    );
    return data && !data.notFound ? data : null;
  } catch {
    return null;
  }
}

export interface ExtensionStudyDraft {
  itemType: 'vocab' | 'sentence' | 'grammar';
  sourceLang: LearnLang;
  targetLang: UiLang;
  front: string;
  reading?: string;
  meaning: string;
  pos?: string;
  note?: string;
  contextSentence?: string;
  audioUrl?: string;
  videoId?: string;
  videoTitle?: string;
  timestampSec?: number;
}

const EXT_STUDY_STORAGE_KEY = 'kaiwatube_ext_saved_study_v1';

export async function saveStudyItemToKaiwaTube(
  draft: ExtensionStudyDraft,
  apiBaseUrl: string
): Promise<{ ok: boolean; synced: boolean }> {
  const base = normalizeApiBase(apiBaseUrl);
  const payload: ExtensionStudyDraft = {
    ...draft,
    meaning: draft.meaning?.trim() || draft.front,
  };
  try {
    await bgFetchJson(`${base}/api/study-items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { ok: true, synced: true };
  } catch {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const prev = await chrome.storage.local.get(EXT_STUDY_STORAGE_KEY);
      const list = Array.isArray(prev?.[EXT_STUDY_STORAGE_KEY])
        ? prev[EXT_STUDY_STORAGE_KEY]
        : [];
      const key = `${payload.itemType}:${payload.sourceLang}:${payload.front.trim().toLowerCase()}`;
      const next = [
        { ...payload, key, savedAt: Date.now() },
        ...list.filter((x: any) => x?.key !== key),
      ].slice(0, 500);
      await chrome.storage.local.set({ [EXT_STUDY_STORAGE_KEY]: next });
    }
    return { ok: true, synced: false };
  }
}

export async function translateBatch(
  texts: string[],
  sl: string = 'auto',
  tl: string = 'vi'
): Promise<string[]> {
  if (!texts.length) return [];
  const gSl = toGoogleTranslateLang(sl);
  const gTl = toGoogleTranslateLang(tl);
  if (gSl !== 'auto' && gSl === gTl) {
    return texts.map(() => '');
  }
  const chunkSize = 35;
  const output: string[] = [];

  for (let i = 0; i < texts.length; i += chunkSize) {
    const chunk = texts.slice(i, i + chunkSize).map((t) => t.replace(/[\r\n]+/g, ' ').trim());
    const combined = chunk.join('\n|||\n');
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
        gSl
      )}&tl=${encodeURIComponent(gTl)}&dt=t&q=${encodeURIComponent(combined)}`;
      const data = await bgFetchJson<any[]>(url, { timeoutMs: 12_000 });
      const fullTranslated = (data?.[0] || []).map((item: any) => item?.[0] || '').join('');
      const parts = fullTranslated.split(/\s*\|\|\|\s*/);
      for (let j = 0; j < chunk.length; j++) {
        output.push((parts[j] || '').trim());
      }
    } catch {
      output.push(...chunk.map(() => ''));
    }
  }
  return output;
}

export async function translateJaToViBatch(texts: string[]): Promise<string[]> {
  return translateBatch(texts, 'ja', 'vi');
}
